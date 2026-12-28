import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { runHolds } from "../../../src/modules/reservations/index.ts";
import { HOLDS_OFF } from "../../../src/modules/reservations/holds.ts";

/* ══════════════════════════════════════════════════════════════════
   HOLDS WITH A RELEASE DATE (D22D-6) AND REQUIRED FIELDS PER HOTEL
   (D22D-7), migration 347

   The owner, 22 December: "Add all the options, but don't make it default
   right now. Don't break the current system." So each part is proved twice:
   with its switch off, exactly as before; and on, doing what it says.
   Everything is counted in the database, not only read off the answer.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = "HLD";
const SECRET = "holds-test-secret-only-in-this-run";

async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

let hotelId = "";
let typeId = "";
let phoneSource = "";
let walkInSource = "";
let noGstin = "";
let server: Server;
let received: Array<{ kind: string; channel: string; data: Record<string, string> }> = [];

const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": "dev-owner", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;
const settings = (change: object) => call("/desk-settings", "PATCH", change);

const booking = (name: string, over: Record<string, unknown> = {}) => ({
  guestName: `HLD ${name}`, phone: "9811100001", email: "hld@example.test",
  checkIn: "2027-03-10", checkOut: "2027-03-12", bookingSourceId: phoneSource,
  lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, agreedRate: 4000 }],
  ...over,
});
type Made = { ok: true; bookings: Array<{ id: string; reference: string }> };
const book = async (name: string, over: Record<string, unknown> = {}) => {
  const res = await call("/bookings", "POST", booking(name, over));
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as Made).bookings[0]!;
};
const onFile = async (name: string) => (await sql<{ n: number }>(
  `select count(*)::int as n from reservations r join guests g on g.id = r.guest_id
    where r.hotel_id = $1 and g.full_name = $2`, [hotelId, `HLD ${name}`]))[0]!.n;
const stay = async (id: string) =>
  (await (await call(`/stays/${id}`)).json()) as Record<string, unknown> & { hold?: Record<string, unknown> };
const status = async (id: string) => (await sql<{ status: string; cancel_reason: string | null; by: string | null }>(
  "select status, cancel_reason, cancelled_by::text as by from reservations where id = $1", [id]))[0]!;
const bell = async () =>
  (await (await call("/notifications")).json()) as Array<{ id: string; title: string; at: string }>;

beforeAll(async () => {
  const owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1,'Holds Test','Nowhere')::text as id", [CODE])).rows[0]!.id;
    await db.query("select app.bulk_create_rooms($1,'STD',1::smallint,101,104)", [hotelId]);
    await db.query(
      "insert into tax_rules (hotel_id, kind, over_amount, rate, note) values ($1, 'room', 0, 5, 'Test')", [hotelId]);
  } finally { await db.end(); }
  typeId = (await sql<{ id: string }>(
    "select id::text from room_types where hotel_id = $1 and code = 'STD'", [hotelId]))[0]!.id;
  walkInSource = (await sql<{ id: string }>("select app.walk_in_source()::text as id"))[0]!.id;
  phoneSource = (await sql<{ id: string }>(
    "select id::text from booking_sources where is_active and kind <> 'walk_in' and kind <> 'ota' order by name limit 1"))[0]!.id;
  noGstin = (await sql<{ id: string }>(
    "insert into companies (name) values ('HLD No GSTIN Co') returning id::text"))[0]!.id;

  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      if (req.headers["x-fidato-secret"] !== SECRET) { res.writeHead(401).end(); return; }
      received.push(JSON.parse(raw));
      res.writeHead(200).end("sent");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

beforeEach(() => { received = []; });

const sendingOn = () => {
  process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["CRS_N8N_SECRET"] = SECRET;
};

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  delete process.env["CRS_N8N_URL"];
  delete process.env["CRS_N8N_SECRET"];
  delete process.env["WHATSAPP_PHONE_NUMBER_ID"];
  await sql("alter table hotels disable trigger hotels_no_delete");
  await sql("alter table folio_postings disable trigger folio_postings_append_only");
  try {
    await sql("delete from messages_sent where hotel_id = $1", [hotelId]);
    await sql("delete from folio_postings where hotel_id = $1", [hotelId]);
    await sql("delete from folios where hotel_id = $1", [hotelId]);
    await sql("delete from hotels where id = $1", [hotelId]);
  } finally {
    await sql("alter table folio_postings enable trigger folio_postings_append_only");
    await sql("alter table hotels enable trigger hotels_no_delete");
  }
  await sql("delete from companies where id = $1 or name = 'HLD Guest Co'", [noGstin]);
  await sql("alter table guests disable trigger guests_no_delete");
  try { await sql("delete from guests where full_name like 'HLD %'"); }
  finally { await sql("alter table guests enable trigger guests_no_delete"); }
  await closePool();
});

describe("holds, with release dates switched off (as every hotel starts)", () => {
  it("a Waiting booking is made exactly as before, and carries no hold", async () => {
    const b = await book("Off plain", { tentative: true });
    const s = await stay(b.id);
    expect(s["status"]).toBe("tentative");
    expect("hold" in s).toBe(false);
    const [r] = await sql<{ at: string | null; d: number | null }>(
      "select hold_release_at::text as at, hold_remind_days as d from reservations where id = $1", [b.id]);
    expect(r).toEqual({ at: null, d: null });
  });

  it("a release date is refused in a sentence, and nothing is written", async () => {
    const res = await call("/bookings", "POST",
      booking("Off asked", { tentative: true, holdReleaseAt: "2027-03-01T12:00", holdRemindDays: 2 }));
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe(HOLDS_OFF);
    expect(await onFile("Off asked")).toBe(0);
  });

  it("nothing is released on its own, and no hold shows, even one set by hand", async () => {
    const b = await book("Off past", { tentative: true });
    await sql("update reservations set hold_release_at = now() - interval '1 hour' where id = $1", [b.id]);
    await runHolds();
    expect((await status(b.id)).status).toBe("tentative");
    expect("hold" in (await stay(b.id))).toBe(false);
    expect((await bell()).some((n) => n.id.startsWith("holds-"))).toBe(false);
    const put = await call(`/stays/${b.id}/hold`, "PUT", { holdReleaseAt: "2027-03-01T12:00" });
    expect(put.status).toBe(409);
    expect(await reason(put)).toBe(HOLDS_OFF);
  });
});

describe("holds, with release dates switched on", () => {
  beforeAll(async () => {
    expect((await settings({ holdsReleaseOn: true })).status).toBe(200);
  });

  it("refuses a release on a confirmed booking, a time gone, after arrival, or a reminder of 0 days", async () => {
    const asks: Array<[Record<string, unknown>, string]> = [
      [{ holdReleaseAt: "2027-03-01T12:00" }, "A release date is for a Waiting booking only."],
      [{ tentative: true, holdReleaseAt: "2020-03-01T12:00" }, "The release time has already passed."],
      [{ tentative: true, holdReleaseAt: "2027-03-11T12:00" }, "A hold is released on or before its arrival day."],
      [{ tentative: true, holdReleaseAt: "2027-03-01T12:00", holdRemindDays: 0 },
        "Remind the guest 1 to 90 days before the release, or leave it blank."],
      [{ tentative: true, holdReleaseAt: "1 March" }, "Say when the hold is released: a date and a time."],
    ];
    for (const [over, words] of asks) {
      const res = await call("/bookings", "POST", booking("On refused", over));
      expect(res.status).toBe(409);
      expect(await reason(res)).toBe(words);
    }
    expect(await onFile("On refused")).toBe(0);
  });

  it("keeps the release on the hotel's clock, shows it on the stay, and changes and clears it", async () => {
    const b = await book("On kept", { tentative: true, holdReleaseAt: "2027-03-01T12:00", holdRemindDays: 2 });
    expect((await stay(b.id)).hold).toEqual({ releaseAt: "2027-03-01T12:00", remindDays: 2, past: false, soon: false });
    const [r] = await sql<{ utc: string }>(
      "select to_char(hold_release_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as utc from reservations where id = $1", [b.id]);
    expect(r!.utc).toBe("2027-03-01 06:30");

    expect((await call(`/stays/${b.id}/hold`, "PUT", { holdReleaseAt: "2027-03-05T18:00" })).status).toBe(200);
    expect((await stay(b.id)).hold).toMatchObject({ releaseAt: "2027-03-05T18:00", remindDays: null });
    expect((await call(`/stays/${b.id}/hold`, "PUT", {})).status).toBe(200);
    expect("hold" in (await stay(b.id))).toBe(false);
  });

  it("automatic release off: a hold past its release is only marked, and the bell says so", async () => {
    const b = await book("On past", { tentative: true });
    await sql("update reservations set hold_release_at = now() - interval '1 hour' where id = $1", [b.id]);
    await runHolds();
    expect((await status(b.id)).status).toBe("tentative");
    expect((await stay(b.id)).hold).toMatchObject({ past: true });
    expect((await bell()).find((n) => n.id === "holds-release")?.title).toMatch(/past its release|past their release/);
  });

  it("automatic release on: cancelled, Hold released, by nobody; a confirmed booking is never touched", async () => {
    const b = await book("On auto", { tentative: true });
    const firm = await book("On firm");
    await sql("update reservations set hold_release_at = now() - interval '1 hour' where id = any($1::uuid[])",
      [[b.id, firm.id]]);
    expect((await settings({ holdsAutoRelease: true })).status).toBe(200);
    try {
      await runHolds();
      expect(await status(b.id)).toEqual({ status: "cancelled", cancel_reason: "Hold released", by: null });
      expect((await status(firm.id)).status).toBe("confirmed");
      const note = (await bell()).find((n) => n.id.startsWith("holds-released-"));
      expect(note?.title).toContain(b.reference);
      /* V-2: when the newest was released, not 09:00 of the hotel's day. */
      const [gone] = await sql<{ at: Date }>("select cancelled_at as at from reservations where id = $1", [b.id]);
      expect(note?.at).toBe(gone!.at.toISOString());
    } finally {
      expect((await settings({ holdsAutoRelease: false })).status).toBe(200);
    }
  });

  it("the guest reminder: nothing with its switch off; on, one email, once", async () => {
    sendingOn();
    const b = await book("On remind", { tentative: true });
    await sql("update reservations set hold_release_at = now() + interval '1 day', hold_remind_days = 2 where id = $1", [b.id]);
    await runHolds();
    expect(received.filter((m) => m.kind === "hold-reminder")).toHaveLength(0);

    expect((await settings({ holdsGuestReminder: true })).status).toBe(200);
    await runHolds();
    await runHolds();
    const sent = received.filter((m) => m.kind === "hold-reminder");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: "email", data: { reference: b.reference } });
    expect((await sql<{ n: number }>(
      `select count(*)::int as n from messages_sent where kind = 'hold-reminder' and about_id = $1 and status = 'sent'`,
      [b.id]))[0]!.n).toBe(1);
    expect((await settings({ holdsGuestReminder: false })).status).toBe(200);
  });
});

describe("required fields per hotel", () => {
  it("nothing ticked: a booking and a walk-in with only a name and a source are made, as before", async () => {
    await book("Req none", { phone: undefined, email: undefined });
    await book("Req none walk", { phone: undefined, email: undefined, bookingSourceId: walkInSource,
      checkIn: "2027-04-01", checkOut: "2027-04-02" });
  });

  it("the walk-in list is its own: a booking needs the email, a walk-in the phone", async () => {
    expect((await settings({ requiredBookingFields: ["email"], requiredWalkInFields: ["phone"] })).status).toBe(200);
    try {
      let res = await call("/bookings", "POST", booking("Req email", { email: "" }));
      expect(await reason(res)).toBe("The email is needed for a booking at this hotel.");
      await book("Req walk no email", { email: "", bookingSourceId: walkInSource });
      res = await call("/bookings", "POST", booking("Req walk", { phone: "", bookingSourceId: walkInSource }));
      expect(await reason(res)).toBe("The phone number is needed for a booking at this hotel.");
      expect(await onFile("Req email") + await onFile("Req walk")).toBe(0);
    } finally {
      expect((await settings({ requiredBookingFields: [], requiredWalkInFields: [] })).status).toBe(200);
    }
  });

  it("the company, and the company's GSTIN for a company bill", async () => {
    expect((await settings({ requiredBookingFields: ["company", "companyGstin"] })).status).toBe(200);
    try {
      let res = await call("/bookings", "POST", booking("Req co"));
      expect(await reason(res)).toBe("The company is needed for a booking at this hotel.");
      res = await call("/bookings", "POST", booking("Req co", { companyId: noGstin, btcType: "room" }));
      expect(await reason(res)).toBe("The company's GSTIN is needed for a booking at this hotel.");
      expect(await onFile("Req co")).toBe(0);
      await book("Req co ok", { guestCompany: { name: "HLD Guest Co", gstin: "27AAPFU0939F1ZV" } });
    } finally {
      expect((await settings({ requiredBookingFields: [] })).status).toBe(200);
    }
  });

  it("refuses a field New booking does not have, on either list", async () => {
    for (const change of [{ requiredWalkInFields: ["shoeSize"] }, { requiredBookingFields: ["shoeSize"] }]) {
      const res = await settings(change);
      expect(res.status).toBe(409);
      expect(await reason(res)).toBe("That is not a field New booking can ask for.");
    }
  });
});
