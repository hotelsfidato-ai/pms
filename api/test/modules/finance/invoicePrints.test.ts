import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   EACH PRINT, RECORDED (the owner, 6 December 2026, release 38; 299)

   POST .../invoices/:number/printed records a print and says whether it is
   the first ever of that invoice: the first has no copy line, every later
   one "Duplicate". A credit note is counted on its own. Whoever may read the
   invoice; nobody from another hotel, nobody without bills.

   On this file's OWN hotel (MEMORY 493), cleared and removed afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const CODE = "IPR";
let ownerId = "";
let deskId = "";
let viewerId = "";
let roomsId = "";
let strangerId = "";
let hotelId = "";
let number = "";

const call = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const printed = (who: string, n: string) => call(who, `/invoices/${encodeURIComponent(n)}/printed`, "POST");
const prints = async () => Number((await sql(
  "select count(*)::int as n from invoice_prints where hotel_id = $1", [hotelId]))[0]!.n);

const person = async (key: string, role: string, at: string) => {
  const [row] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [`ipr-${key}@fidato.in`, `IPR ${key}`, `test-uid-ipr-${key}`]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [row!.id, at, role]);
  return row!.id as string;
};

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  await sql(`begin;
    select set_config('app.user_id', '${ownerId}', true);
    select app.provision_property_unchecked('${CODE}', 'Print Record Test Resort', 'Pune', 'Maharashtra', '27AABCR1234M1Z5');
    commit;`);
  hotelId = (await sql("select id::text from hotels where code = $1", [CODE]))[0]!.id;
  const stayId = (await sql(`
    with rt as (select id from room_types where hotel_id = $1 order by code limit 1),
         g as (insert into guests (full_name, phone) values ('IPR Guest', '9822200381') returning id)
    insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    select $1, app.next_reference($1), g.id, rt.id, app.business_date($1) - 1, app.business_date($1), 3000, 'checked_out'
      from rt, g returning id::text`, [hotelId]))[0]!.id;
  await sql(`
    with f as (insert into folios (hotel_id, reservation_id) values ($1, $2) returning id)
    insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
    select $1, f.id, app.business_date($1) - 1, 'room', 'Room · 1 night', 3000, 12, 360 from f`, [hotelId, stayId]);
  number = ((await (await call(ownerId, `/stays/${stayId}/invoice`, "POST")).json()) as { number: string }).number;
  expect(number).toBeTruthy();
  deskId = await person("desk", "front_desk", hotelId);
  viewerId = await person("viewer", "read_only", hotelId);
  roomsId = await person("rooms", "housekeeping", hotelId);
  const other = (await sql("select id::text from hotels where id <> $1 and is_active order by code limit 1", [hotelId]))[0]!.id;
  strangerId = await person("stranger", "gm", other);
});

afterAll(async () => {
  await sql(`begin;
    select owner_reset.clear('${CODE}', true, null, null, null);
    delete from staff_hotels where hotel_id = '${hotelId}';
    alter table hotels disable trigger hotels_no_delete;
    delete from hotels where id = '${hotelId}';
    alter table hotels enable trigger hotels_no_delete;
    commit;`).catch((e: Error) => console.error("invoice prints cleanup:", e.message));
  await sql("delete from staff_hotels where staff_id in (select id from staff where email like 'ipr-%@fidato.in')").catch(() => undefined);
  await sql("delete from staff where email like 'ipr-%@fidato.in'").catch(() => undefined);
  await closePool();
});

describe("each print of a tax invoice, recorded (299)", () => {
  it("nobody from another hotel, and nobody without bills, records one", async () => {
    expect((await printed(strangerId, number)).status).toBe(404);
    expect((await printed(roomsId, number)).status).toBe(403);
    expect(await prints()).toBe(0);
  });

  it("the first print is first; every later one is not, whoever prints it", async () => {
    const one = await printed(deskId, number);
    expect(one.status).toBe(200);
    expect(await one.json()).toEqual({ first: true });
    expect(await (await printed(deskId, number)).json()).toEqual({ first: false });
    expect(await (await printed(viewerId, number)).json()).toEqual({ first: false });
    const rows = await sql(
      "select first, printed_by::text as by from invoice_prints where hotel_id = $1 order by printed_at, first desc", [hotelId]);
    expect(rows).toEqual([{ first: true, by: deskId }, { first: false, by: deskId }, { first: false, by: viewerId }]);
  });

  it("a credit note is counted on its own", async () => {
    const res = await call(ownerId, `/invoices/${encodeURIComponent(number)}/credit-note`, "POST", { reason: "Wrong name" });
    const note = ((await res.json()) as { number: string }).number;
    expect(note).toBeTruthy();
    expect(await (await printed(deskId, note)).json()).toEqual({ first: true });
    expect(await (await printed(deskId, note)).json()).toEqual({ first: false });
  });

  it("no such invoice: 404, nothing recorded", async () => {
    const before = await prints();
    expect((await printed(deskId, `${CODE}/2026-27/99999`)).status).toBe(404);
    expect(await prints()).toBe(before);
  });

  it("the app may not change or delete a print", async () => {
    const tryAs = async (statement: string) => sql(`begin; set local role pms_app; ${statement}; commit;`)
      .then(() => "allowed", (e: Error) => e.message);
    expect(await tryAs(`update invoice_prints set first = false where hotel_id = '${hotelId}'`)).toMatch(/permission denied/);
    expect(await tryAs(`delete from invoice_prints where hotel_id = '${hotelId}'`)).toMatch(/permission denied/);
  });
});
