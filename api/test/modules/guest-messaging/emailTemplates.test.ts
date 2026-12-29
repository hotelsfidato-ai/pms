import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import { NOT_CONNECTED, NOT_IN_OUR_WORDS, RECORD_ONLY } from "../../../src/sending.ts";
import { runOnce } from "../../../src/modules/guest-messaging/jobs.ts";
import { WORDING_OFF } from "../../../src/modules/guest-messaging/emailWording.ts";
import { fieldsNotKnown, fill, FIELDS, TEMPLATES } from "../../../src/modules/guest-messaging/emailTemplates.ts";
import { voucherFacts, voucherFigures, money } from "../../../src/modules/guest-messaging/voucherDocument.ts";
import { runHolds } from "../../../src/modules/reservations/index.ts";

/* ══════════════════════════════════════════════════════════════════
   THE HOTEL'S OWN EMAIL WORDING, AND SEND EMAIL ON THE BOOKING
   (D22D-11, migration 350)

   With the switch off, every email is the one it was and the booking has no
   Send email; on, a hotel's own words go where it wrote some and nowhere else;
   nothing new ever goes by itself; and what a person sends goes to the
   booking's own email only, recorded in their name. A stand-in receiver on this
   machine: nothing leaves it.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = "EMT";
const SECRET = "email-wording-test-secret-only-in-this-run";

async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

type Seen = {
  messageId: string; kind: string; channel: string; to: { name: string; email: string | null };
  data: Record<string, string>; file?: { name: string }; wording?: { subject: string; body: string };
  sentBy: string | null;
};
let received: Seen[] = [];
let answer = JSON.stringify({ ok: true, wording: true });
let server: Server;
let hotelId = "";
let typeId = "";
let source = "";
const people: Record<string, string> = {};

const call = (path: string, method = "GET", body?: unknown, who = "dev-owner", code = CODE) =>
  app.request(`/api/hotels/${code}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async <T = Record<string, unknown>>(res: Response) => (await res.json()) as T;
const reason = async (res: Response) => (await json<{ reason: string }>(res)).reason;

const book = async (name: string, over: Record<string, unknown> = {}) => {
  const res = await call("/bookings", "POST", {
    guestName: `EMT ${name}`, phone: "9811100350", email: "emt@example.test",
    checkIn: "2029-03-10", checkOut: "2029-03-12", bookingSourceId: source,
    lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, agreedRate: 4000 }],
    ...over,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return (await json<{ bookings: { id: string; reference: string }[] }>(res)).bookings[0]!;
};
/** The booking as another day would have left it. */
const now = (id: string, status: string) => sql("update reservations set status = $2 where id = $1", [id, status]);

const turn = async (isOn: boolean) =>
  expect((await call("/email-templates", "PUT", { isOn })).status).toBe(200);
const write = (kind: string, subject: string, body: string, who = "dev-owner") =>
  call(`/email-templates/${kind}`, "PUT", { subject, body }, who);
const press = (id: string, kind: string, words = { subject: "A subject", body: "A message" }, who = "dev-owner") =>
  call(`/stays/${id}/emails/${kind}`, "POST", words, who);
const recorded = (id: string) => sql<{ kind: string; status: string; detail: string; to_email: string; by: string | null }>(
  "select kind, status, detail, to_email, sent_by::text as by from messages_sent where about_id = $1 order by sent_at", [id]);
/** What the voucher sweep sends this hotel's bookings now. */
const sweep = () => runOnce((fn) => withUser("", fn), async (client, limits) =>
  (await import("../../../src/modules/guest-messaging/jobs.ts")).owedNow(client, limits, hotelId));

const sendingOn = () => {
  process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["CRS_N8N_SECRET"] = SECRET;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["GUEST_MESSAGES_PER_MINUTE"] = "50";
};
const sendingOff = () => {
  for (const k of ["CRS_N8N_URL", "CRS_N8N_SECRET", "WHATSAPP_PHONE_NUMBER_ID", "GUEST_MESSAGES_PER_MINUTE"]) delete process.env[k];
};

beforeAll(async () => {
  const owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1,'Wording Test','Nowhere')::text as id", [CODE])).rows[0]!.id;
    await db.query("select app.bulk_create_rooms($1,'STD',1::smallint,101,130)", [hotelId]);
    await db.query("insert into tax_rules (hotel_id, kind, over_amount, rate, note) values ($1, 'room', 0, 5, 'Test')", [hotelId]);
  } finally { await db.end(); }
  typeId = (await sql<{ id: string }>("select id::text from room_types where hotel_id = $1 and code = 'STD'", [hotelId]))[0]!.id;
  source = (await sql<{ id: string }>(
    "select id::text from booking_sources where is_active and kind not in ('walk_in', 'ota') order by name limit 1"))[0]!.id;
  for (const role of ["gm", "front_desk", "housekeeping"]) {
    people[role] = (await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1::citext, $2, $1::text)
       on conflict (email) do update set is_active = true returning id::text`, [`emt-${role}@fidato.in`, `EMT ${role}`]))[0]!.id;
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [people[role], hotelId, role]);
  }
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      if (req.headers["x-fidato-secret"] !== SECRET) { res.writeHead(401).end(); return; }
      received.push(JSON.parse(raw));
      res.writeHead(200).end(answer);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

beforeEach(async () => {
  received = [];
  answer = JSON.stringify({ ok: true, wording: true });
  sendingOn();
  await sql("update hotels set own_email_wording = false where id = $1", [hotelId]);
  await sql("delete from email_templates where hotel_id = $1", [hotelId]);
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  sendingOff();
  await sql("alter table hotels disable trigger hotels_no_delete");
  try {
    await sql("delete from messages_sent where hotel_id = $1", [hotelId]);
    await sql("delete from kept_copies where hotel_id = $1", [hotelId]).catch(() => undefined);
    await sql("delete from folios where hotel_id = $1", [hotelId]);
    await sql("delete from reservations where hotel_id = $1", [hotelId]);
    await sql("delete from reservation_groups where lead_hotel_id = $1", [hotelId]);
    await sql("delete from hotels where id = $1", [hotelId]);
  } finally { await sql("alter table hotels enable trigger hotels_no_delete"); }
  await sql("update staff set is_active = false where email like 'emt-%'");
  await sql("alter table guests disable trigger guests_no_delete");
  try { await sql("delete from guests where full_name like 'EMT %'"); }
  finally { await sql("alter table guests enable trigger guests_no_delete"); }
  await closePool();
});

describe("switched off, as every hotel starts", () => {
  it("is off at every hotel, a new one too", async () => {
    expect((await sql<{ d: string }>(
      "select column_default as d from information_schema.columns where table_name = 'hotels' and column_name = 'own_email_wording'"))[0]!.d)
      .toBe("false");
    expect((await json<{ isOn: boolean }>(await call("/email-templates"))).isOn).toBe(false);
  });

  it("sends the voucher email and the hold reminder exactly as before, whatever words are saved", async () => {
    /* Words left from a time it was on: they must not be read. */
    for (const kind of ["booking-confirmation", "hold-reminder"]) {
      await sql("insert into email_templates (hotel_id, kind, subject, body) values ($1, $2, 'OURS', 'OURS')", [hotelId, kind]);
    }
    /* The first sweep records when sending was switched on. A booking made before it
       is a catch-up, sent only from 09:00 to 21:00 (D22-42; MEMORY 531). */
    await sweep();
    const b = await book("Unchanged");
    await sweep();
    const mail = received.find((m) => m.kind === "booking-confirmation" && m.data["reference"] === b.reference)!;
    expect(Object.keys(mail).sort()).toEqual(
      ["action", "channel", "data", "document", "file", "hotel", "kind", "messageId", "sentBy", "to"]);
    expect(Object.keys(mail.data).sort()).toEqual(
      ["checkIn", "checkInText", "checkOut", "checkOutText", "guestName", "hotelName", "html", "nights", "reference", "text"]);
    expect(JSON.stringify(mail)).not.toContain("OURS");

    const w = await book("Held", { tentative: true });
    await sql("update hotels set holds_release_on = true, holds_guest_reminder = true where id = $1", [hotelId]);
    await sql("update reservations set hold_release_at = now() + interval '1 day', hold_remind_days = 2 where id = $1", [w.id]);
    received = [];
    await runHolds();
    const reminder = received.find((m) => m.data["reference"] === w.reference)!;
    expect(Object.keys(reminder).sort()).toEqual(
      ["action", "channel", "data", "document", "hotel", "kind", "messageId", "sentBy", "to"]);
  });

  it("has no Send email, and refuses to change the words", async () => {
    const b = await book("Off");
    const read = await call(`/stays/${b.id}/emails`);
    expect(read.status).toBe(409);
    expect(await reason(read)).toBe(WORDING_OFF);
    expect(await reason(await press(b.id, "booking-confirmation"))).toBe(WORDING_OFF);
    expect(await reason(await write("thank-you", "S", "B"))).toBe(WORDING_OFF);
    expect(await reason(await call("/email-templates/thank-you/preview", "POST", { subject: "S", body: "B" }))).toBe(WORDING_OFF);
    expect((await call("/email-templates/thank-you", "DELETE")).status).toBe(409);
    expect(received).toEqual([]);
    expect(await recorded(b.id)).toEqual([]);
  });
});

describe("the hotel's own words", () => {
  it("are used only for an email the hotel wrote, beside today's facts", async () => {
    await turn(true);
    const first = await book("Standard");
    await sweep();
    expect(received.find((m) => m.data["reference"] === first.reference && m.channel === "email")).not.toHaveProperty("wording");

    expect((await write("booking-confirmation", "{Booking number} at {hotel name}",
      "Dear {Guest name},\r\n\r\n{Room type}, {Arrival} to {Departure}.\nTotal {Total}, paid {Paid}, balance {Balance}.\nPhone {Hotel phone}")).status).toBe(200);
    received = [];
    const b = await book("Ours");
    await sweep();
    const mail = received.find((m) => m.data["reference"] === b.reference && m.channel === "email")!;
    /* The same arithmetic as the voucher that goes with it; a phone nobody typed is a dash. */
    const total = await withUser("", async (client) => {
      const f = (await voucherFacts(client, b.id))!;
      return voucherFigures(f.rooms, f.extras ?? []).total;
    });
    expect(total).toBe(8400);
    expect(mail.wording).toEqual({
      subject: `${b.reference} at Wording Test`,
      body: `Dear EMT Ours,\n\n${await typeName()}, 10/03/2029 to 12/03/2029.\n`
        + `Total ${money(total)}, paid INR 0.00, balance ${money(total)}.\nPhone -`,
    });
    expect(mail.data["html"]).toContain(b.reference);
    expect(mail.file?.name).toContain(b.reference);
    expect(mail.sentBy).toBeNull();
  });

  it("go in the hold reminder too, with the release", async () => {
    await turn(true);
    await write("hold-reminder", "Until {Held until}", "Hello {Guest name}");
    await sql("update hotels set holds_release_on = true, holds_guest_reminder = true where id = $1", [hotelId]);
    const w = await book("Reminded", { tentative: true });
    await sql("update reservations set hold_release_at = now() + interval '1 day', hold_remind_days = 2 where id = $1", [w.id]);
    const at = (await sql<{ at: string }>(
      `select to_char(r.hold_release_at at time zone h.timezone, 'DD/MM/YYYY HH24:MI') as at
         from reservations r join hotels h on h.id = r.hotel_id where r.id = $1`, [w.id]))[0]!.at;
    await runHolds();
    expect(received.find((m) => m.data["reference"] === w.reference)!.wording)
      .toEqual({ subject: `Until ${at}`, body: "Hello EMT Reminded" });
  });

  it("print a dash where there is no figure: a room with no GST rule has no total", async () => {
    await turn(true);
    const b = await book("No GST");
    await sql("delete from tax_rules where hotel_id = $1", [hotelId]);
    try {
      const out = await json<{ body: string }>(await call("/email-templates/booking-confirmation/preview", "POST",
        { subject: "S", body: "{Total} {Balance} {Held until}", reference: b.reference }));
      expect(out.body).toBe("- - -");
    } finally {
      await sql("insert into tax_rules (hotel_id, kind, over_amount, rate, note) values ($1, 'room', 0, 5, 'Test')", [hotelId]);
    }
  });

  it("are refused with an unknown field, by its name; and a subject is one line", async () => {
    await turn(true);
    const res = await write("thank-you", "Thank you", "Hello {Guest name}, room {Room number} and {Wi-Fi code}");
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe("There is no field called {Room number} or {Wi-Fi code}. Pick the field from the list.");
    expect((await write("thank-you", "Hello\r\nBcc: someone@example.test", "B")).status).toBe(409);
    expect((await write("thank-you", " ", "B")).status).toBe(409);
    expect((await write("thank-you", "S", "x".repeat(5001))).status).toBe(409);
    expect((await write("no-such", "S", "B")).status).toBe(404);
    expect(await sql("select 1 from email_templates where hotel_id = $1", [hotelId])).toEqual([]);
  });

  it("are the owner's, an Admin's or the GM's to change, checked by the server", async () => {
    await turn(true);
    expect((await write("thank-you", "S", "GM's words", "emt-gm@fidato.in")).status).toBe(200);
    for (const who of ["emt-front_desk@fidato.in", "emt-housekeeping@fidato.in"]) {
      expect([403, 404]).toContain((await call("/email-templates", "GET", undefined, who)).status);
      expect((await call("/email-templates", "PUT", { isOn: false }, who)).status).toBe(403);
      expect((await write("thank-you", "S", "B", who)).status).toBe(403);
      expect((await call("/email-templates/thank-you", "DELETE", undefined, who)).status).toBe(403);
    }
    /* And by the database, whatever the server does. */
    await expect(withUser(people["front_desk"]!, (client) => client.query(
      "update email_templates set body = 'x' where hotel_id = $1 returning 1", [hotelId]))).resolves.toMatchObject({ rowCount: 0 });
    await expect(withUser(people["front_desk"]!, (client) => client.query(
      "delete from email_templates where hotel_id = $1 returning 1", [hotelId]))).resolves.toMatchObject({ rowCount: 0 });
  });

  it("go back to the standard wording, and every change is in the activity log", async () => {
    const before = Number((await sql<{ n: string }>(
      "select count(*) as n from audit_log where hotel_id = $1 and table_name = 'email_templates'", [hotelId]))[0]!.n);
    await turn(true);
    await write("thank-you", "One", "One");
    await write("thank-you", "Two", "Two");
    const read = async () => (await json<{ templates: { kind: string; subject: string; isOurs: boolean; changedBy: string | null }[] }>(
      await call("/email-templates"))).templates.find((t) => t.kind === "thank-you")!;
    expect(await read()).toMatchObject({ subject: "Two", isOurs: true, changedBy: "Group Owner" });
    expect((await call("/email-templates/thank-you", "DELETE")).status).toBe(200);
    expect(await read()).toMatchObject({ subject: TEMPLATES["thank-you"].subject, isOurs: false, changedBy: null });
    const log = await sql<{ action: string }>(
      "select action from audit_log where hotel_id = $1 and table_name = 'email_templates' order by at, id", [hotelId]);
    expect(log.slice(before).map((l) => l.action)).toEqual(["INSERT", "UPDATE", "DELETE"]);
    expect((await sql<{ n: number }>(
      `select count(*)::int as n from audit_log where table_name = 'hotels' and row_id = $1
          and before->>'own_email_wording' = 'false' and after->>'own_email_wording' = 'true'`, [hotelId]))[0]!.n).toBeGreaterThan(0);
  });

  it("are previewed on a real booking of this hotel, saving and sending nothing", async () => {
    await turn(true);
    const b = await book("Preview");
    const res = await call("/email-templates/booking-confirmation/preview", "POST",
      { subject: "For {Guest name}", body: "{Booking number}", reference: b.reference.toLowerCase() });
    expect(await json(res)).toEqual({ ok: true, reference: b.reference, subject: "For EMT Preview", body: b.reference });
    const other = (await sql<{ reference: string }>("select reference from reservations where hotel_id <> $1 limit 1", [hotelId]))[0]!;
    expect((await call("/email-templates/booking-confirmation/preview", "POST",
      { subject: "S", body: "B", reference: other.reference })).status).toBe(409);
    expect(received).toEqual([]);
    expect(await sql("select 1 from email_templates where hotel_id = $1", [hotelId])).toEqual([]);
  });
});

describe("Send email on the booking", () => {
  it("shows the finished words, and sends the changed ones to the booking's own email, in the clerk's name", async () => {
    await turn(true);
    await write("thank-you", "Thank you, {Guest name}", "Paid {Paid}");
    const b = await book("Leaves");
    await now(b.id, "checked_out");
    const shown = await json<{ email: string; whyNot: null; emails: { kind: string; subject: string }[] }>(
      await call(`/stays/${b.id}/emails`, "GET", undefined, "emt-front_desk@fidato.in"));
    expect(shown).toMatchObject({ email: "emt@example.test", whyNot: null });
    expect(shown.emails.map((e) => [e.kind, e.subject])).toEqual([["thank-you", "Thank you, EMT Leaves"]]);

    const res = await press(b.id, "thank-you",
      { subject: "Changed\u2028here", body: "Only this once" }, "emt-front_desk@fidato.in");
    expect(res.status).toBe(409);
    /* A posted address is not read: it goes to the booking's own. */
    const sent = await press(b.id, "thank-you",
      { subject: "Changed", body: "Only <b>this</b> once", to: "thief@example.test", email: "thief@example.test" } as never,
      "emt-front_desk@fidato.in");
    expect(await json(sent)).toEqual({ ok: true, note: null });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      kind: "thank-you", channel: "email", to: { email: "emt@example.test" }, sentBy: "EMT front_desk",
      wording: { subject: "Changed", body: "Only <b>this</b> once" },
    });
    expect(JSON.stringify(received[0])).not.toContain("thief");
    expect(await recorded(b.id)).toMatchObject([
      { kind: "thank-you", status: "sent", to_email: "emt@example.test", by: people["front_desk"] }]);
    expect((await sql<{ body: string }>("select body from email_templates where hotel_id = $1", [hotelId]))[0]!.body).toBe("Paid {Paid}");
  });

  it("sends the confirmation with its voucher, once: the sweep does not send it again", async () => {
    await turn(true);
    const b = await book("Confirmed");
    expect((await press(b.id, "booking-confirmation")).status).toBe(200);
    expect(received[0]).toMatchObject({ kind: "booking-confirmation", wording: { subject: "A subject", body: "A message" } });
    expect(received[0]!.file?.name).toContain(b.reference);
    received = [];
    await sweep();
    expect(received.filter((m) => m.channel === "email" && m.data["reference"] === b.reference)).toEqual([]);
  });

  it("sends a group's confirmation about its first room, with every room in it", async () => {
    await turn(true);
    const res = await call("/bookings", "POST", { guestName: "EMT Group", phone: "9811100351", email: "group@example.test",
      checkIn: "2029-03-10", checkOut: "2029-03-12", bookingSourceId: source,
      lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 2, agreedRate: 4000 }] });
    const [first, second] = (await json<{ bookings: { id: string; reference: string }[] }>(res)).bookings;
    await write("booking-confirmation", "{Booking number}", "{Room type}, {Total}");
    const shown = await json<{ emails: { subject: string; body: string }[] }>(await call(`/stays/${second!.id}/emails`));
    expect(shown.emails[0]).toMatchObject({ subject: first!.reference, body: `2 x ${await typeName()}, INR 16,800.00` });
    expect((await press(second!.id, "booking-confirmation")).status).toBe(200);
    expect(await recorded(first!.id)).toHaveLength(1);
  });

  it("offers only the emails that fit the booking as it stands", async () => {
    await turn(true);
    const b = await book("Fits");
    const kinds = async () => (await json<{ emails: { kind: string }[]; whyNot: string | null }>(await call(`/stays/${b.id}/emails`)));
    expect((await kinds()).emails.map((e) => e.kind)).toEqual(["booking-confirmation"]);
    expect((await press(b.id, "booking-cancelled")).status).toBe(409);
    await now(b.id, "tentative");
    expect((await kinds()).emails.map((e) => e.kind)).toEqual(["booking-held"]);
    await sql("update reservations set hold_release_at = now() + interval '1 day' where id = $1", [b.id]);
    expect((await kinds()).emails.map((e) => e.kind)).toEqual(["booking-held", "hold-reminder"]);
    await sql("update reservations set hold_release_at = null, hold_remind_days = null where id = $1", [b.id]);
    await now(b.id, "cancelled");
    expect((await kinds()).emails.map((e) => e.kind)).toEqual(["booking-cancelled"]);
    await now(b.id, "no_show");
    expect(await kinds()).toMatchObject({ emails: [], whyNot: "No email fits a booking that is no show." });
    expect(received).toEqual([]);
  });

  it("refuses, in a sentence: no email, record only, sending not set up, a field left in", async () => {
    await turn(true);
    const none = await book("No email", { email: null });
    expect(await reason(await press(none.id, "booking-confirmation")))
      .toBe("This booking has no email address, so there is nowhere to send it.");
    expect(await json(await call(`/stays/${none.id}/emails`))).toMatchObject(
      { email: null, whyNot: "This booking has no email address, so there is nowhere to send it." });
    const quiet = await book("Quiet", { messagesOff: true });
    expect(await reason(await press(quiet.id, "booking-confirmation"))).toBe(RECORD_ONLY);
    expect((await json<{ whyNot: string }>(await call(`/stays/${quiet.id}/emails`))).whyNot).toBe(RECORD_ONLY);
    const b = await book("Ready");
    expect(await reason(await press(b.id, "booking-confirmation", { subject: "S", body: "Pay {Balance}" })))
      .toBe("Write out {Balance} first: a field is filled in only in the template.");
    sendingOff();
    expect(await reason(await press(b.id, "booking-confirmation"))).toBe(NOT_CONNECTED);
    expect(received).toEqual([]);
    for (const x of [none, quiet, b]) expect(await recorded(x.id)).toEqual([]);
  });

  it("is refused to a role that makes no bookings, and for another hotel's booking", async () => {
    await turn(true);
    const b = await book("Roles");
    for (const res of [await call(`/stays/${b.id}/emails`, "GET", undefined, "emt-housekeeping@fidato.in"),
      await press(b.id, "booking-confirmation", undefined, "emt-housekeeping@fidato.in")]) expect(res.status).toBe(403);
    const other = (await sql<{ id: string }>("select id::text from reservations where hotel_id <> $1 limit 1", [hotelId]))[0]!;
    expect((await press(other.id, "booking-confirmation")).status).toBe(404);
    expect((await press("not-an-id", "booking-confirmation")).status).toBe(404);
    expect(received).toEqual([]);
  });

  it("says so where the workflow is the older one, which wrote its own words", async () => {
    await turn(true);
    const b = await book("Older");
    answer = JSON.stringify({ ok: true, mail: "250 OK" });
    expect(await json(await press(b.id, "booking-confirmation"))).toEqual({ ok: true, note: NOT_IN_OUR_WORDS });
    expect((await recorded(b.id))[0]!.detail).toContain(NOT_IN_OUR_WORDS);
  });
});

it("nothing new goes by itself: a cancelled, a held and a departed booking are sent nothing", async () => {
  await turn(true);
  for (const kind of Object.keys(TEMPLATES)) await write(kind, "S", "B");
  await sql("update hotels set holds_release_on = false, holds_guest_reminder = false where id = $1", [hotelId]);
  const made: string[] = [];
  for (const status of ["cancelled", "tentative", "checked_out"]) {
    const b = await book(`Quiet ${status}`);
    await now(b.id, status);
    made.push(b.reference);
  }
  await sweep();
  await runHolds();
  expect(received.filter((m) => made.includes(m.data["reference"]!))).toEqual([]);
  expect(received.map((m) => m.kind).filter((k) => !["booking-confirmation", "booking-voucher"].includes(k))).toEqual([]);
});

describe("the filling in", () => {
  it("fills once: a guest called {Total} stays so, and a name never brings a line break", () => {
    expect(fill("Dear {guest name}, {Total} {x}", { "Guest name": "{Total}\r\nBcc: a", "Total": "INR 5.00" }))
      .toBe("Dear {Total} Bcc: a, INR 5.00 {x}");
    expect(fieldsNotKnown("{Guest name} { arrival } {} {Bad} {Bad}")).toEqual(["", "Bad"]);
  });

  it("has standard words that use only fields on the list, one-line subjects, and the workflow's own reminder", () => {
    for (const t of Object.values(TEMPLATES)) {
      expect(fieldsNotKnown(t.subject + t.body)).toEqual([]);
      expect(t.subject).not.toContain("\n");
    }
    const wf = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../deploy/n8n/pms-send-crs.json", import.meta.url)), "utf8")) as
      { nodes: { name: string; parameters: { jsCode?: string } }[] };
    const code = wf.nodes.find((n) => n.name === "Read the message")!.parameters.jsCode!;
    const values = Object.fromEntries(FIELDS.map((f) => [f, `<${f}>`]));
    const [out] = new Function("$input", "$getWorkflowStaticData", code)(
      { first: () => ({ json: { body: {
        messageId: "3f2c9a1e-0b7d-4c55-9e21-6a7d8e9f0a1b", channel: "email", kind: "hold-reminder",
        to: { email: "a@example.test" }, hotel: { name: "<Hotel name>" },
        data: { guestName: "<Guest name>", hotelName: "<Hotel name>", reference: "<Booking number>",
          checkInText: "<Arrival>", checkOutText: "<Departure>", releaseText: "<Held until>" },
      } } }) }, () => ({})) as { json: { subject: string; text: string } }[];
    expect(out!.json.subject).toBe(fill(TEMPLATES["hold-reminder"].subject, values));
    expect(out!.json.text).toBe(fill(TEMPLATES["hold-reminder"].body, values));
  });
});

const typeName = async () =>
  (await sql<{ name: string }>("select name from room_types where id = $1", [typeId]))[0]!.name;
