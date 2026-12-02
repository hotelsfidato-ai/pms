import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   SEND CHECK-IN LINK (D27-105) - the guest's page, on its own

   A confirmed booking's own page goes the guest's way (email here: the
   booking is not ticked for WhatsApp), with the clerk's name on the
   record. A second press is a second message, with its own id - the
   workflow would drop a repeated id, and the clerk meant it. A booking
   waiting for the hotel sends nothing and records nothing.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";

const TAG = "CKLK";
const SECRET = "a-secret-that-exists-only-in-this-test-run";

let hotelId: string;
let ownerId: string;
let typeId: string;
let source: string;
let clerk: string;
let server: Server;
let received: Array<{ messageId: string; kind: string; channel: string; sentBy: string | null;
  to: { email: string | null }; data: { link: string; reference: string; html?: string; text?: string } }> = [];

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return await db.query(text, params); } finally { await db.end(); }
};

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const book = async (name: string, over: Record<string, unknown> = {}) => {
  const res = await call(ownerId, "POST", "/bookings", {
    guestName: `${TAG} ${name}`, phone: "9811100000", email: "cklk@example.test",
    checkIn: "2029-06-10", checkOut: "2029-06-12", bookingSourceId: source,
    lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, agreedRate: 4000 }],
    ...over,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { bookings: { id: string; reference: string }[] }).bookings[0]!;
};

const switchOn = () => sql(
  `insert into guest_message_settings (hotel_id, kind, is_on) values ($1, 'online-checkin', true)
   on conflict (hotel_id, kind) do update set is_on = true`, [hotelId]);

const recorded = async (id: string) => (await sql(
  `select status, channel, sent_by::text from messages_sent
    where about_kind = 'reservation' and about_id = $1
      and kind in ('booking-confirmation', 'booking-voucher')`,
  [id])).rows as Array<{ status: string; channel: string; sent_by: string | null }>;

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  hotelId = (await sql("select id::text from hotels where code = '5EL'")).rows[0].id;
  typeId = (await sql(
    `select id::text from room_types where hotel_id = $1 and is_active
      order by sort_order limit 1`, [hotelId])).rows[0].id;
  source = (await sql(
    "select id::text from booking_sources where is_active order by name limit 1")).rows[0].id;
  clerk = (await sql(
    `insert into staff (email, full_name, firebase_uid)
     values ('cklk-desk@fidato.in', '${TAG} Desk', 'test-uid-cklk-desk')
     on conflict (email) do update set is_active = true returning id::text`)).rows[0].id;
  await sql("delete from staff_hotels where staff_id = $1", [clerk]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'front_desk')",
    [clerk, hotelId]);
  /* Online check-in switched ON for the link tests: off unless switched on
     (the owner, 2 December; migration 281). */
  await switchOn();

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
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["CRS_N8N_URL"] = process.env["M2R_N8N_URL"] = url;
  process.env["CRS_N8N_SECRET"] = process.env["M2R_N8N_SECRET"] = SECRET;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  for (const name of ["CRS_N8N_URL", "M2R_N8N_URL", "CRS_N8N_SECRET", "M2R_N8N_SECRET",
    "WHATSAPP_PHONE_NUMBER_ID"]) delete process.env[name];
  const ids = (await sql(
    `select r.id::text from reservations r join guests g on g.id = r.guest_id
      where g.full_name like $1`, [`${TAG} %`])).rows.map((r) => r.id as string);
  await sql("delete from messages_sent where about_kind = 'reservation' and about_id = any($1::text[])", [ids]);
  await sql("delete from guest_links where reservation_id = any($1::uuid[])", [ids]);
  await sql("delete from folios where reservation_id = any($1::uuid[])", [ids]);
  await sql("delete from reservations where id = any($1::uuid[])", [ids]);
  await sql("alter table guests disable trigger guests_no_delete");
  try {
    await sql("delete from guests where full_name like $1", [`${TAG} %`]);
  } finally {
    await sql("alter table guests enable trigger guests_no_delete");
  }
  await sql("delete from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'", [hotelId]);
  await sql("delete from staff_hotels where staff_id = $1", [clerk]);
  await sql("update staff set is_active = false where id = $1", [clerk]);
  await closePool();
});

describe("Send check-in link (D27-105)", () => {
  /* D27-264: the button resends the VOUCHER, which carries the check-in link
     and its QR code in its PDF - no checkin_link template any more. */
  it("resends the voucher, with the booking's own page, the guest's way, with the clerk's name", async () => {
    const b = await book("Sent");
    const res = await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {});
    expect(res.status, await res.clone().text()).toBe(200);

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: "booking-confirmation", channel: "email", sentBy: `${TAG} Desk` });
    const file = (received[0] as unknown as { file?: { base64: string } }).file;
    expect(Buffer.from(file!.base64, "base64").subarray(0, 5).toString("latin1"), "the voucher PDF").toBe("%PDF-");
    expect(received[0]!.data.link).toMatch(/\/g\/[A-Za-z0-9_-]{40,}$/);
    expect(received[0]!.data.reference).toBe(b.reference);
    expect(await recorded(b.id)).toEqual([{ status: "sent", channel: "email", sent_by: clerk }]);
  });

  it("sends it again when pressed again, as a new message with its own id", async () => {
    const b = await book("Twice");
    expect((await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {})).status).toBe(200);
    expect((await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {})).status).toBe(200);
    expect(received).toHaveLength(2);
    expect(received[0]!.messageId).not.toBe(received[1]!.messageId);
    expect(received[0]!.data.link, "a fresh page each time").not.toBe(received[1]!.data.link);
    expect(await recorded(b.id)).toHaveLength(2);
  });

  it("sends nothing for a booking waiting for the hotel, and records nothing", async () => {
    const b = await book("Waiting", { tentative: true });
    const res = await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/waiting for the hotel/);
    expect(received).toHaveLength(0);
    expect(await recorded(b.id)).toHaveLength(0);
  });

  /* D27-171, D27-172: the voucher email carries the voucher, a PDF in the
     CRS's design, made from this booking's own figures. */
  it("sends the booking's voucher PDF with the voucher's email", async () => {
    const b = await book("Voucher PDF");
    const res = await call(clerk, "POST", `/stays/${b.id}/confirmation`, {});
    expect(res.status, await res.clone().text()).toBe(200);
    const sent = received[0] as unknown as { kind: string; channel: string;
      file?: { name: string; contentType: string; base64: string } };
    expect(sent).toMatchObject({ kind: "booking-confirmation", channel: "email" });
    expect(sent.file?.name).toBe(`Voucher-${b.reference.replace(/[^A-Za-z0-9-]/g, "")}.pdf`);
    expect(sent.file?.contentType).toBe("application/pdf");
    expect(Buffer.from(sent.file!.base64, "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
    /* The owner, 2 December: the email's own body, the whole booking laid out. */
    const data = received[0]!.data;
    expect(data.html).toContain("CONFIRMED BOOKING");
    expect(data.html).toContain(b.reference);
    expect(data.text).toContain(`Booking reference: ${b.reference}`);
  });

  /* D27-235 (2.1) and D27-241 (Q1): a guest who agreed to WhatsApp and has an
     email gets the confirmation BOTH ways, then the CRS's voucher with the
     PDF on WhatsApp - from one press, each recorded once, none of it twice. */
  it("sends the confirmation both ways and then the WhatsApp voucher, and none of it twice", async () => {
    const b = await book("Both ways", { whatsappAgreed: true });
    const res = await call(clerk, "POST", `/stays/${b.id}/confirmation`, {});
    expect(res.status, await res.clone().text()).toBe(200);
    const sent = () => received.filter((m) => (m as { action?: string }).action !== "mark");
    /* D27-264: the voucher both ways, and no separate confirmation. */
    expect(sent().map((m) => `${m.kind} ${m.channel}`).sort()).toEqual([
      "booking-confirmation email", "booking-voucher whatsapp",
    ]);
    expect(sent().every((m) => m.sentBy === `${TAG} Desk`), "the clerk's name on each").toBe(true);
    expect((await sql(
      `select kind, channel, status, sent_by::text from messages_sent
        where about_kind = 'reservation' and about_id = $1 order by 1, 2`, [b.id])).rows).toEqual([
      { kind: "booking-confirmation", channel: "email", status: "sent", sent_by: clerk },
      { kind: "booking-voucher", channel: "whatsapp", status: "sent", sent_by: clerk },
    ]);

    received = [];
    const again = await call(clerk, "POST", `/stays/${b.id}/confirmation`, {});
    expect(again.status).toBe(409);
    expect(sent(), "nothing goes twice").toEqual([]);
  });

  /* The owner, 2 December (migration 281): with NO switch saved, online
     check-in is off - the voucher goes with no link, no guest page is minted
     for it, and Send check-in link is refused in words, sending nothing. */
  it("is off with no switch saved: no link in the voucher, and Send check-in link refused", async () => {
    await sql("delete from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'", [hotelId]);
    try {
      expect((await sql("select app.online_checkin_on($1::uuid) as on", [hotelId])).rows[0].on).toBe(false);
      const b = await book("No link");
      expect((await call(clerk, "POST", `/stays/${b.id}/confirmation`, {})).status).toBe(200);
      expect(received).toHaveLength(1);
      expect("link" in received[0]!.data, "no link").toBe(false);
      expect((await sql("select 1 from guest_links where reservation_id = $1", [b.id])).rows).toHaveLength(0);

      received = [];
      const link = await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {});
      expect(link.status).toBe(409);
      expect(((await link.json()) as { reason: string }).reason).toMatch(/^Online check-in is off at this hotel/);
      expect(received).toHaveLength(0);
    } finally {
      await switchOn();
    }
  });

  it("says so, and records nothing, when sending is switched off", async () => {
    const b = await book("Off");
    delete process.env["CRS_N8N_URL"];
    const res = await call(clerk, "POST", `/stays/${b.id}/checkin-link`, {});
    expect(res.status).toBe(503);
    expect(await recorded(b.id)).toHaveLength(0);
  });
});
