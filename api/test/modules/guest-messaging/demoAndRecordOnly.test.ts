import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { app } from "../../../src/server.ts";
import { withSession } from "../../../src/auth.ts";
import { closePool, withUser, type Client } from "../../../src/db.ts";
import {
  send, ASK_FIRST, DEMO_LINE, DEMO_SUBJECT, DEMO_WHATSAPP, RECORD_ONLY, TRAINING_CODE_BY_EMAIL, type Message,
} from "../../../src/sending.ts";
import { NOTHING_SENT } from "../../../src/testHotels.ts";
import { owedNow, LIMITS } from "../../../src/modules/guest-messaging/jobs.ts";
import { runInvoices } from "../../../src/modules/guest-messaging/invoices.ts";

/* ══════════════════════════════════════════════════════════════════
   289 (the owner, 2 December)

   1 · THE TRAINING HOTEL SENDS, MARKED DEMO. A test hotel of itself sends a
       booking's own messages - [DEMO] and the DEMO line by email, DEMO in the
       WhatsApp template's first field, DEMO- on the PDF's name. A test copy
       of a real hotel still sends nothing; a real hotel's message carries no
       DEMO anywhere; a user ID's internal address is still never mailed.

   2 · RECORD ONLY. A booking saved to send nothing: the voucher sweep and the
       invoice sweep pass it by, a desk press asks "Send anyway?" and goes on
       the yes; the hotel's default; every room of a group follows.

   Fake receiver only: nothing leaves this machine.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const SECRET = "a-secret-that-exists-only-in-this-test-run";
const TAG = "X289";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

type Seen = {
  kind: string; channel: string; action?: string; demo?: { subject: string; line: string };
  to: Record<string, string | null>; data?: Record<string, string>;
  file?: { name: string; base64: string }; messageId: string;
};
let received: Seen[] = [];
let server: Server;
let hotelId: string;
let ownerId: string;
let deskId: string;
let typeId: string;
let source: string;
/** The training hotel (a test hotel of itself), a real hotel and its test copy. */
const H = { training: "XTRN", real: "XRL", copy: "TXRL" } as const;
const ids: Record<string, string> = {};

const call = (who: string, method: string, path: string, body?: unknown, code = "5EL") =>
  app.request(`/api/hotels/${code}${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const book = async (name: string, over: Record<string, unknown> = {}) => {
  const res = await call(ownerId, "POST", "/bookings", {
    guestName: `${TAG} ${name}`, phone: "9811100289", email: "x289@example.test",
    checkIn: "2029-07-10", checkOut: "2029-07-12", bookingSourceId: source,
    lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, agreedRate: 4000 }],
    ...over,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { bookings: { id: string; reference: string }[] }).bookings;
};

const off = async (id: string) =>
  (await sql("select messages_off from reservations where id = $1", [id]))[0]!.messages_off as boolean;

/** send() in a transaction that is rolled back: only the receiver keeps it. */
const attempt = <T>(fn: (client: Client) => Promise<T>) =>
  withSession("dev-owner", async (client) => {
    try { return await fn(client); } finally { await client.query("rollback"); }
  });

const pdf = { name: "Voucher-X289.pdf", contentType: "application/pdf", bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) };
const message = (code: string, over: Partial<Message> = {}): Message => ({
  channel: "email", kind: "booking-confirmation",
  hotel: { id: code === "5EL" ? hotelId : ids[code]!, code, name: `${TAG} hotel` },
  to: { name: "Asha Rao", email: "asha@example.test", phone: "9876543210" },
  data: { guestName: "Asha Rao", reference: "X289-1" },
  file: pdf,
  ...over,
});

beforeAll(async () => {
  hotelId = (await sql("select id::text from hotels where code = '5EL'"))[0]!.id;
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  deskId = (await sql(
    `insert into staff (email, full_name, firebase_uid) values ('x289-desk@fidato.in', '${TAG} Desk', 'test-uid-x289')
     on conflict (email) do update set is_active = true returning id::text`))[0]!.id;
  await sql("delete from staff_hotels where staff_id = $1", [deskId]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'front_desk')", [deskId, hotelId]);
  typeId = (await sql("select id::text from room_types where hotel_id = $1 and is_active order by sort_order limit 1",
    [hotelId]))[0]!.id;
  source = (await sql("select id::text from booking_sources where is_active order by name limit 1"))[0]!.id;

  ids[H.training] = (await sql(
    `with i as (select gen_random_uuid() as id)
     insert into hotels (id, code, name, city, test_of) select i.id, $1, 'X289 Training', 'Pune', i.id from i
     returning id::text`, [H.training]))[0]!.id;
  ids[H.real] = (await sql("insert into hotels (code, name, city) values ($1, 'X289 Real', 'Pune') returning id::text",
    [H.real]))[0]!.id;
  ids[H.copy] = (await sql(
    "insert into hotels (code, name, city, test_of) values ($1, 'X289 Real · TEST', 'Pune', $2) returning id::text",
    [H.copy, ids[H.real]]))[0]!.id;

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

beforeEach(() => {
  received = [];
  process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["CRS_N8N_SECRET"] = SECRET;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["GUEST_MESSAGES_PER_MINUTE"] = "50";
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  for (const k of ["CRS_N8N_URL", "CRS_N8N_SECRET", "WHATSAPP_PHONE_NUMBER_ID", "GUEST_MESSAGES_PER_MINUTE"]) delete process.env[k];
  await sql("delete from guest_message_settings where hotel_id = $1 and kind in ('record-only', 'invoice')", [hotelId]);
  await sql("delete from messages_sent where hotel_id = any($1::uuid[])", [Object.values(ids)]);
  await sql(`begin;
    alter table hotels disable trigger hotels_no_delete;
    delete from hotels where code = '${H.copy}';
    delete from hotels where code in ('${H.training}', '${H.real}');
    alter table hotels enable trigger hotels_no_delete;
    commit;`);
  await sql("delete from staff_hotels where staff_id = $1", [deskId]);
  await sql("update staff set is_active = false where id = $1", [deskId]);
  /* This run's database is its own and is dropped after it (with-test-db.sh):
     the bookings, and an issued invoice that may never be deleted, go with it. */
  await closePool();
});

describe("the training hotel sends, marked DEMO (288)", () => {
  it("a voucher email: [DEMO] and the DEMO line asked of the workflow, the PDF named DEMO-", async () => {
    const r = await attempt((c) => send(c, message(H.training)));
    expect(r.ok, r.ok ? "" : r.reason).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]!.demo).toEqual({ subject: DEMO_SUBJECT, line: DEMO_LINE });
    expect(DEMO_SUBJECT).toBe("[DEMO] ");
    expect(DEMO_LINE).toBe("This is a demo message from Fidato Training Hotel. It is not a real booking.");
    expect(received[0]!.file?.name).toBe("DEMO-Voucher-X289.pdf");
    expect(received[0]!.data?.["guestName"], "the email's name is as typed").toBe("Asha Rao");
  });

  it("a WhatsApp voucher: DEMO in the template's first field, the guest's name", async () => {
    const r = await attempt((c) => send(c, message(H.training, { channel: "whatsapp", kind: "booking-voucher" })));
    expect(r.ok, r.ok ? "" : r.reason).toBe(true);
    expect(received[0]!.data?.["guestName"]).toBe(`${DEMO_WHATSAPP}Asha Rao`);
    expect(received[0]!.data?.["guestName"]).toMatch(/^DEMO · not a real booking — /);
  });

  it("only a booking's own messages: a review request or a report still goes nowhere", async () => {
    for (const kind of ["review", "daily-report"]) {
      const r = await attempt((c) => send(c, message(H.training, { kind })));
      expect(r, kind).toEqual({ ok: false, reason: NOTHING_SENT });
    }
    expect(received).toEqual([]);
  });

  it("a real hotel's test copy still sends nothing", async () => {
    const r = await attempt((c) => send(c, message(H.copy)));
    expect(r).toEqual({ ok: false, reason: NOTHING_SENT });
    expect(received).toEqual([]);
  });

  it("a real hotel's message is unchanged: no DEMO anywhere", async () => {
    for (const channel of ["email", "whatsapp"] as const) {
      const r = await attempt((c) => send(c, message("5EL", { channel })));
      expect(r.ok, r.ok ? "" : r.reason).toBe(true);
    }
    expect(received).toHaveLength(2);
    for (const m of received) {
      expect(m.demo).toBeUndefined();
      expect(m.file?.name).toBe("Voucher-X289.pdf");
      expect(JSON.stringify(m)).not.toContain("DEMO");
    }
  });

  it("the sign-in code goes by email, marked; on WhatsApp it is refused in a sentence (audit 12)", async () => {
    /* WhatsApp's authentication template carries the code alone: no DEMO. */
    const code = { data: { code: "482913", guestName: "Asha Rao" } };
    const wa = await attempt((c) => send(c, message(H.training, { channel: "whatsapp", kind: "guest-link-code", ...code })));
    expect(wa).toEqual({ ok: false, reason: TRAINING_CODE_BY_EMAIL });
    expect(TRAINING_CODE_BY_EMAIL).toMatch(/by email/);
    expect(received).toEqual([]);
    const mail = await attempt((c) => send(c, message(H.training, { kind: "guest-link-code", ...code })));
    expect(mail.ok, mail.ok ? "" : mail.reason).toBe(true);
    expect(received[0]!.demo).toEqual({ subject: DEMO_SUBJECT, line: DEMO_LINE });
    /* A real hotel's code on WhatsApp is unchanged. */
    const real = await attempt((c) => send(c, message("5EL", { channel: "whatsapp", kind: "guest-link-code", ...code })));
    expect(real.ok, real.ok ? "" : real.reason).toBe(true);
  });

  it("a user ID's internal address is still never mailed, from the training hotel either", async () => {
    const r = await attempt((c) => send(c, message(H.training, {
      to: { name: "Ravi", email: "ravi.agr@users.fidatohotels.internal" } })));
    expect(r.ok).toBe(false);
    expect(received).toEqual([]);
  });

  it("the desk's send buttons reach the training hotel's route; a test copy's are refused at the door", async () => {
    const nobody = "00000000-0000-4000-8000-000000000289";
    const demo = await call(ownerId, "POST", `/stays/${nobody}/confirmation`, {}, H.training);
    expect(demo.status, "past the gate, to the route: no such booking").toBe(404);
    const copy = await call(ownerId, "POST", `/stays/${nobody}/confirmation`, {}, H.copy);
    expect(copy.status).toBe(409);
    expect(((await copy.json()) as { reason: string }).reason).toBe(NOTHING_SENT);
    const review = await call(ownerId, "POST", `/reviews/${nobody}/ask`, {}, H.training);
    expect(review.status, "a review request is not a DEMO message").toBe(409);
  });

  it("a test hotel's Reset clears what it sent with the rest of its trade", async () => {
    expect(await sql("select class from app.test_hotel_classes() where table_name = 'messages_sent'"))
      .toEqual([{ class: "trading" }]);
  });
});

describe("record only: send nothing to the guest (288)", () => {
  it("is off unless the hotel's default says on, and a booking may say either", async () => {
    const [plain] = await book("Plain");
    expect(await off(plain!.id)).toBe(false);

    await sql(`insert into guest_message_settings (hotel_id, kind, is_on) values ($1, 'record-only', true)
               on conflict (hotel_id, kind) do update set is_on = true`, [hotelId]);
    try {
      const hotels = await app.request("/api/hotels", { headers: { "x-dev-staff-id": deskId } });
      const mine = ((await hotels.json()) as { hotels: { code: string; deskRules: { recordOnly: boolean } }[] })
        .hotels.find((h) => h.code === "5EL");
      expect(mine?.deskRules.recordOnly, "New booking's switch starts on").toBe(true);
      const [byDefault] = await book("Default");
      expect(await off(byDefault!.id)).toBe(true);
      const [sending] = await book("Sending", { messagesOff: false });
      expect(await off(sending!.id), "switched back on for this one").toBe(false);
    } finally {
      await sql("delete from guest_message_settings where hotel_id = $1 and kind = 'record-only'", [hotelId]);
    }

    const gm = await call(ownerId, "GET", "/guest-message-settings");
    const kinds = ((await gm.json()) as { messages: { kind: string; isOn: boolean }[] }).messages;
    expect(kinds.find((m) => m.kind === "record-only")).toMatchObject({ isOn: false });
  });

  it("a group's every room follows the switch, at booking and on the stay", async () => {
    const rooms = await book("Group", {
      messagesOff: true,
      lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 2, agreedRate: 4000 }],
    });
    const all = await sql(
      `select r.messages_off from reservations r
        where r.group_id = (select group_id from reservations where id = $1)`, [rooms[0]!.id]);
    expect(all.length).toBe(2);
    expect(all.every((r) => r.messages_off === true)).toBe(true);

    const res = await call(deskId, "POST", `/stays/${rooms[0]!.id}/record-only`, { on: false });
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await sql(
      `select r.messages_off from reservations r
        where r.group_id = (select group_id from reservations where id = $1)`, [rooms[0]!.id]);
    expect(after.every((r) => r.messages_off === false)).toBe(true);

    const marks = await call(deskId, "GET", `/stays/${rooms[0]!.id}/guest-marks`);
    expect(((await marks.json()) as { recordOnly: boolean }).recordOnly).toBe(false);
  });

  it("the voucher sweep passes it by; the desk's Send voucher asks first, and sends on the yes", async () => {
    const [quiet] = await book("Quiet", { messagesOff: true });
    const [loud] = await book("Loud");
    const owed = await withUser("", (c) => owedNow(c, LIMITS, hotelId));
    expect(owed.some((d) => d.reservationId === loud!.id), "a normal booking is owed its voucher").toBe(true);
    expect(owed.some((d) => d.reservationId === quiet!.id), "a record-only one is not").toBe(false);

    const asked = await call(deskId, "POST", `/stays/${quiet!.id}/confirmation`, {});
    expect(asked.status).toBe(409);
    expect(await asked.json()).toEqual({ ok: false, reason: ASK_FIRST, recordOnly: true });
    expect(ASK_FIRST).toBe("This booking was saved as record only. Send anyway?");
    expect(received).toEqual([]);

    const yes = await call(deskId, "POST", `/stays/${quiet!.id}/confirmation`, { anyway: true });
    expect(yes.status, await yes.clone().text()).toBe(200);
    expect(received.map((m) => `${m.kind} ${m.channel}`)).toEqual(["booking-confirmation email"]);
  });

  it("the one door refuses any message about it without the yes - nothing attempted, nothing written", async () => {
    const [quiet] = await book("Door", { messagesOff: true });
    const about = { kind: "reservation", id: quiet!.id };
    const r = await attempt(async (c) => {
      const answer = await send(c, message("5EL", { kind: "review", about }));
      const { rows } = await c.query("select 1 from messages_sent where about_id = $1", [quiet!.id]);
      return { answer, rows: rows.length };
    });
    expect(r).toEqual({ answer: { ok: false, reason: RECORD_ONLY }, rows: 0 });
    expect(received).toEqual([]);
  });

  it("the invoice sweep passes it by; the desk's Send invoice asks first, and sends on the yes", async () => {
    const [quiet] = await book("Invoice", { messagesOff: true });
    const folio = (await sql("select id::text from folios where reservation_id = $1 limit 1", [quiet!.id]))[0]!.id;
    await sql(`insert into guest_message_settings (hotel_id, kind, is_on, switched_on_at)
               values ($1, 'invoice', true, now() - interval '1 hour')
               on conflict (hotel_id, kind) do update set is_on = true, switched_on_at = now() - interval '1 hour'`,
      [hotelId]);
    await sql(
      `insert into invoices (hotel_id, folio_id, fin_year, number, total, tax_total, taxable_value,
                             cgst_total, sgst_total, recipient_name, place_of_supply, issued_at, issued_by)
       values ($1, $2, '2026-27', 'X289-INV-1', 1050, 50, 1000, 25, 25, $3, 'Maharashtra', now(), $4)`,
      [hotelId, folio, `${TAG} Invoice`, deskId]);

    await runInvoices();
    expect(received.filter((m) => m.data?.["invoiceNumber"] === "X289-INV-1"), "never by itself").toEqual([]);

    const asked = await call(deskId, "POST", "/invoices/X289-INV-1/send", {});
    expect(asked.status).toBe(409);
    expect(((await asked.json()) as { reason: string }).reason).toBe(ASK_FIRST);

    const yes = await call(deskId, "POST", "/invoices/X289-INV-1/send", { anyway: true });
    expect(yes.status, await yes.clone().text()).toBe(200);
    expect(received.filter((m) => m.data?.["invoiceNumber"] === "X289-INV-1").map((m) => m.channel)).toEqual(["email"]);
  });
});
