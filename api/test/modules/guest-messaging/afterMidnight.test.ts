import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool, withUser, type Client } from "../../../src/db.ts";
import { runOnce, owedNow, type Limits } from "../../../src/modules/guest-messaging/jobs.ts";
import { keepCopy } from "../../../src/keptCopies.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 29, FOUND ON LIVE (3 December)

   1 · A BOOKING MADE AFTER MIDNIGHT, for the day the hotel is still on
       (the night audit not yet run), is owed its voucher. One arriving
       before the business date is not (no catch-up), and a stay already
       over is never owed one - a hotel entering its past stays sends them
       nothing by itself.
   2 · THE SWEEP KEEPS ITS COPY. Nobody is signed in to the sweep, and row
       security refused its insert into `attachments`; app.keep_copy writes
       it, and only for a booking or invoice of that hotel.

   Its own property (AMN), removed afterwards; a fake n8n; the kept files in
   a folder of this run's own.
   ══════════════════════════════════════════════════════════════════ */

const STORE_DIR = vi.hoisted(() => {
  const dir = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-r29-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = dir;
  return dir;
});

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = "AMN";
const SECRET = "a-secret-that-exists-only-in-this-test-run";

let hotelId = "";
let ownerId = "";
let today = "";
const ids = new Map<string, string>();
const guests: string[] = [];
let server: Server;
let received: Array<{ kind: string; data: Record<string, string> }> = [];

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  /* As the owner: provisioning asks who. */
  if (ownerId) await db.query("select set_config('app.user_id', $1, false)", [ownerId]);
  try { return await db.query(text, params); } finally { await db.end(); }
};
const day = (offset: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const businessDate = (d: string) => sql("update hotels set business_date = $2::date where id = $1", [hotelId, d]);
const owedRefs = async () => (await sql(
  `select reference from app.guest_messages_owed(null, 3, '00:00', '00:00', '00:00', $1) `,
  [hotelId])).rows.map((r) => r.reference as string).sort();
const kept = async (id: string) => (await sql(
  "select hotel_id::text, filename, uploaded_by::text from attachments where subject_table = 'reservations' and subject_id = $1",
  [id])).rows;
const asTheSweep = <T>(fn: (client: Client) => Promise<T>) => withUser("", fn);
const mine = (client: Client, limits: Limits) => owedNow(client, limits, hotelId);

async function booking(reference: string, from: string, to: string) {
  const guest = (await sql("insert into guests (full_name, phone) values ($1, '+91 98765 29000') returning id::text",
    [`AMN ${reference}`])).rows[0].id as string;
  guests.push(guest);
  ids.set(reference, (await sql(
    `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out,
                               adults, status, source, agreed_rate, whatsapp_agreed)
     select $1, $2, (select id from room_types where hotel_id = $1 limit 1), $3, $4::date, $5::date,
            1, 'confirmed', 'direct', 1000, true
     returning id::text`, [hotelId, guest, reference, from, to])).rows[0].id as string);
}

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  hotelId = (await sql(
    "select app.provision_property_unchecked($1, 'After Midnight', 'Nowhere')::text as id", [CODE])).rows[0].id;
  today = (await sql("select (now() at time zone timezone)::date::text as d from hotels where id = $1",
    [hotelId])).rows[0].d;
  /* After midnight: the calendar is on today, the hotel still on yesterday. */
  await businessDate(day(-1));
  await booking("AMN-ON-THE-DAY", day(-1), day(1));   // made after midnight for the business date
  await booking("AMN-TOMORROW", day(1), day(2));
  await booking("AMN-OLD", day(-3), day(1));          // two days before the business date

  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      if (req.headers["x-fidato-secret"] !== SECRET) { res.writeHead(401).end(); return; }
      const body = JSON.parse(raw);
      if (body.action !== "mark") received.push(body);
      res.writeHead(200).end("sent");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

afterAll(async () => {
  if (server) await new Promise<void>((done) => server.close(() => done()));
  await closePool();
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    for (const t of ["attachments", "guest_links", "messages_sent", "guest_message_settings", "reservations"]) {
      await db.query(`delete from ${t} where hotel_id = $1`, [hotelId]);
    }
    await db.query("delete from guest_messaging_began");
    await db.query("alter table guests disable trigger guests_no_delete");
    await db.query("delete from guests where id = any($1::uuid[])", [guests]);
    await db.query("alter table guests enable trigger guests_no_delete");
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("delete from hotels where id = $1", [hotelId]);
    await db.query("alter table hotels enable trigger hotels_no_delete");
  } finally { await db.end(); }
  for (const k of ["CRS_N8N_URL", "M2R_N8N_URL", "CRS_N8N_SECRET", "M2R_N8N_SECRET", "GUEST_MESSAGES_PER_MINUTE", "WHATSAPP_PHONE_NUMBER_ID"]) {
    delete process.env[k];
  }
  rmSync(STORE_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  received = [];
  process.env["CRS_N8N_URL"] = process.env["M2R_N8N_URL"] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["CRS_N8N_SECRET"] = process.env["M2R_N8N_SECRET"] = SECRET;
  process.env["GUEST_MESSAGES_PER_MINUTE"] = "10";
  await sql("delete from guest_messaging_began");
  await sql("insert into guest_messaging_began (began_at) values (now() - interval '1 day')");
});

describe("1 · a booking made after midnight (release 29)", () => {
  it("is owed its voucher on the business date; one before it is not", async () => {
    expect(await owedRefs()).toEqual(["AMN-ON-THE-DAY", "AMN-TOMORROW"]);
  });

  it("with the hotel on today, yesterday's arrival is not owed (as before)", async () => {
    await businessDate(today);
    try {
      expect(await owedRefs()).toEqual(["AMN-TOMORROW"]);
    } finally { await businessDate(day(-1)); }
  });

  /* The release review (3 December): with the business date weeks behind, the
     rule reached every arrival since then - stays already running, entered
     while a hotel catches up, would each get a voucher. It looks back one day
     at most: the booking made after midnight for the hotel's today, no older. */
  it("a stay already over, or one that began before yesterday, is never owed one, however far back the business date", async () => {
    await businessDate(day(-20));
    await booking("AMN-PAST", day(-20), day(-18));
    await booking("AMN-LEAVES-TODAY", day(-3), today);
    try {
      expect(await owedRefs()).toEqual(["AMN-ON-THE-DAY", "AMN-TOMORROW"]);
    } finally {
      await sql("delete from reservations where id = any($1::uuid[])", [[ids.get("AMN-PAST"), ids.get("AMN-LEAVES-TODAY")]]);
      await businessDate(day(-1));
    }
  });
});

describe("2 · the copy we kept, from the sweep and from the desk (release 29)", () => {
  it("the sweep sends the after-midnight voucher and keeps its copy, with nobody signed in", async () => {
    const out = await runOnce(asTheSweep, mine);
    expect(out.sent).toBe(2);
    expect(received.map((m) => m.data["reference"]).sort()).toEqual(["AMN-ON-THE-DAY", "AMN-TOMORROW"]);
    for (const ref of ["AMN-ON-THE-DAY", "AMN-TOMORROW"]) {
      expect(await kept(ids.get(ref)!), ref).toEqual([
        { hotel_id: hotelId, filename: expect.stringMatching(/\.pdf$/), uploaded_by: null }]);
    }
  });

  it("a desk send still keeps its copy, under the clerk's name", async () => {
    await sql("update reservations set check_in = $2::date, check_out = $3::date where id = $1",
      [ids.get("AMN-OLD"), day(-1), day(1)]);
    const res = await app.request(`/api/hotels/${CODE}/stays/${ids.get("AMN-OLD")}/confirmation`, {
      method: "POST", headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" }, body: "{}",
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await kept(ids.get("AMN-OLD")!)).toEqual([
      { hotel_id: hotelId, filename: expect.stringMatching(/\.pdf$/), uploaded_by: ownerId }]);
  });

  it("another hotel's booking is refused, signed in or not, and nothing is kept", async () => {
    const other = (await sql(
      "select r.id::text as id from reservations r join hotels h on h.id = r.hotel_id where h.code = '5EL' limit 1")).rows[0].id as string;
    const pdf = async () => ({ name: "Voucher-X.pdf", contentType: "application/pdf", bytes: Buffer.from("%PDF-1.7 other") });
    expect(await asTheSweep((c) => keepCopy(c, hotelId, { table: "reservations", id: other }, pdf))).toBe(false);
    await expect(asTheSweep((c) => c.query(
      `select app.keep_copy($1, 'reservations', $2, 'x.pdf', 'application/pdf', 1, repeat('a', 64), 'disk', 'k', null)`,
      [hotelId, other]))).rejects.toThrow(/No reservations .* at this hotel/);
    await expect(asTheSweep((c) => c.query(
      `select app.keep_copy($1, 'guests', $2, 'x.pdf', 'application/pdf', 1, repeat('a', 64), 'disk', 'k', null)`,
      [hotelId, guests[0]]))).rejects.toThrow(/at this hotel/);
    expect((await sql("select 1 from attachments where subject_id = $1 and hotel_id = $2", [other, hotelId])).rows).toEqual([]);
  });
});
