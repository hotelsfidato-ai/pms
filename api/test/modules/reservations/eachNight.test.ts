import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 42, LANE STAY · EACH NIGHT AT ITS OWN PRICE (D17-82, migration
   313) AND A GUEST ADDED MID-STAY

   A booking priced from the Rates calendar keeps each night's price; the
   night audit (and check-in's first night) charges each night its own. A
   night with no price refuses the booking, naming it. Changing the dates
   prices only the new nights. A guest added or taken off moves the nights
   still to come by the calendar's extra-person price - by the desk, no GM -
   and never a night already charged. A booking from before 313 keeps its
   one rate. The GM's Change rate still sets every night.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const CODE = "ENP";
let hotelId = "";
let typeId = "";
let source = "";
let desk = "";

const call = (path: string, method = "GET", body?: unknown, who = "dev-owner") =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: {
      "x-dev-staff-id": who,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const book = (checkIn: string, checkOut: string, adults = 2) =>
  call("/bookings", "POST", {
    guestName: "Each night guest", phone: "9811100042", checkIn, checkOut, bookingSourceId: source,
    lines: [{ roomTypeId: typeId, mealPlan: "EP", adults, children: 0, rooms: 1 }],
  });

const nights = async (id: string) =>
  ((await (await call(`/stays/${id}/nights`)).json()) as { nights: { night: string; rate: number; charged: boolean }[] })
    .nights.map((n) => [n.night, n.rate, n.charged] as const);

const roomLines = (id: string) => sql<{ date: string; amount: string }>(
  `select fp.business_date::text as date, fp.amount::text
     from folio_postings fp
    where fp.reservation_id = $1 and fp.category = 'room' and fp.reverses_id is null
      and not exists (select 1 from folio_postings r where r.reverses_id = fp.id)
    order by fp.business_date, fp.id`, [id]);

const run = async (businessDate: string) => {
  const res = await call("/night-audit/run", "POST", { businessDate });
  expect(res.status, await res.clone().text()).toBe(200);
};

beforeAll(async () => {
  const owner = (await sql<{ id: string }>(
    "select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1,'Each Night Test','Nowhere')::text as id",
      [CODE])).rows[0]!.id;
    await db.query(
      `update hotels set business_date = date '2026-08-25', check_in_time = '00:00',
                         check_out_time = '23:59'
        where id = $1`, [hotelId]);
    await db.query("select app.bulk_create_rooms($1,'STD',1::smallint,101,105)", [hotelId]);
    typeId = (await db.query<{ id: string }>(
      "select id::text from room_types where hotel_id = $1 and code = 'STD'", [hotelId])).rows[0]!.id;
    await db.query(
      `insert into tax_rules (hotel_id, kind, over_amount, rate, note)
       values ($1, 'room', 0, 5, 'Test'), ($1, 'room', 7500, 18, 'Test')`, [hotelId]);
    await db.query(
      `insert into night_audit_runs (hotel_id, business_date, status, completed_at)
       values ($1, date '2026-08-25', 'completed', now())`, [hotelId]);
    /* Wednesday and Thursday ₹2,000, Friday ₹3,000, nothing on Saturday;
       September ₹2,000 but the 2nd ₹3,000. An extra adult ₹500; no child price. */
    const rate = (from: string, to: string, price: number) => db.query(
      "select app.set_rate($1, $2, 'EP', $3::date, $4::date, $5, 'Test', $6, 500, null)",
      [hotelId, typeId, from, to, price, owner]);
    await rate("2026-08-26", "2026-08-28", 2000);
    await rate("2026-08-28", "2026-08-29", 3000);
    await rate("2026-09-01", "2026-09-02", 2000);
    await rate("2026-09-02", "2026-09-03", 3000);
    await rate("2026-09-03", "2026-09-10", 2000);
    source = (await db.query<{ id: string }>(
      "select id::text from booking_sources where is_active and kind = 'direct' order by name limit 1")).rows[0]!.id;
    desk = (await db.query<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ('enp-desk@fidato.in', 'ENP desk', 'test-uid-enp-desk')
       on conflict (email) do update set is_active = true returning id::text`)).rows[0]!.id;
    await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'front_desk')", [desk, hotelId]);
  } finally { await db.end(); }
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("alter table folio_postings disable trigger folio_postings_append_only");
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("alter table night_audit_runs disable trigger user");
    await db.query("delete from staff_hotels where staff_id = $1", [desk]);
    await db.query("delete from folio_postings where hotel_id = $1", [hotelId]);
    await db.query("delete from folios where hotel_id = $1", [hotelId]);
    await db.query("delete from hotels where id = $1", [hotelId]);
    await db.query("alter table night_audit_runs enable trigger user");
    await db.query("alter table hotels enable trigger hotels_no_delete");
    await db.query("alter table folio_postings enable trigger folio_postings_append_only");
  } finally { await db.end(); }
  await closePool();
});

let stay = "";

describe("D17-82 · a booking keeps each night's price", () => {
  it("takes the calendar's price for each night, the arrival night's as its rate", async () => {
    const res = await book("2026-08-26", "2026-08-29");
    expect(res.status, await res.clone().text()).toBe(200);
    stay = ((await res.json()) as { bookings: { id: string; rate: number }[] }).bookings[0]!.id;
    expect(await nights(stay)).toEqual([
      ["2026-08-26", 2000, false], ["2026-08-27", 2000, false], ["2026-08-28", 3000, false]]);
    const [r] = await sql<{ rate: string }>("select agreed_rate::text as rate from reservations where id = $1", [stay]);
    expect(r!.rate).toBe("2000.00");
  });

  it("refuses a night with no price, naming it - never a default", async () => {
    const res = await book("2026-08-28", "2026-08-30");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/no price for the room on 29 August 2026/);
  });
});

describe("Release 42 · a guest added mid-stay, by the desk", () => {
  it("check-in charges the first night its own price", async () => {
    const res = await call(`/stays/${stay}/check-in`, "POST", { roomNumber: "101", adults: 2, idSkipReason: "Test" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await roomLines(stay)).toEqual([{ date: "2026-08-26", amount: "2000.00" }]);
  });

  it("an adult added adds the extra-adult price to the nights to come, not the night charged", async () => {
    const res = await call(`/stays/${stay}`, "PATCH", { adults: 3 }, desk);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await nights(stay)).toEqual([
      ["2026-08-26", 2000, true], ["2026-08-27", 2500, false], ["2026-08-28", 3500, false]]);
  });

  it("a child with no price on the calendar is refused, naming the night", async () => {
    // Two adults and a child: three adults and a child would not fit the room, refused first (release 44).
    const res = await call(`/stays/${stay}`, "PATCH", { adults: 2, children: 1 }, desk);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/the extra child on 27 August 2026/);
  });

  it("the night audit charges each night its own kept price", async () => {
    await run("2026-08-26");
    await run("2026-08-27");
    expect(await roomLines(stay)).toEqual([
      { date: "2026-08-26", amount: "2000.00" }, { date: "2026-08-27", amount: "2500.00" }]);
  });

  it("taking the guest off again changes only the nights to come", async () => {
    const res = await call(`/stays/${stay}`, "PATCH", { adults: 2 }, desk);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await nights(stay)).toEqual([
      ["2026-08-26", 2000, true], ["2026-08-27", 2500, true], ["2026-08-28", 3000, false]]);
    await run("2026-08-28");
    expect((await roomLines(stay)).map((l) => l.amount)).toEqual(["2000.00", "2500.00", "3000.00"]);
  });
});

describe("D17-82 · changing the dates prices only the new nights", () => {
  it("a night added takes the calendar's price; the kept ones stay", async () => {
    const made = await book("2026-09-01", "2026-09-02");
    const id = ((await made.json()) as { bookings: { id: string }[] }).bookings[0]!.id;
    await sql("update reservation_nights set price_before_tax = 1900 where reservation_id = $1", [id]);
    const res = await call(`/stays/${id}`, "PATCH", { checkOut: "2026-09-03" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await nights(id)).toEqual([["2026-09-01", 1900, false], ["2026-09-02", 3000, false]]);
  });
});

describe("D17-82 · a booking from before keeps its one rate; Change rate sets every night", () => {
  let old = "";
  it("a booking with no kept nights is its agreed rate every night, and an adult adds to it", async () => {
    old = (await sql<{ id: string }>(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                                 adults, agreed_rate, status)
       values ($1, 'ENP-OLD', (select id from guests where full_name = 'Each night guest' limit 1),
               $2, '2026-09-04', '2026-09-06', 2, 1800, 'confirmed')
       returning id::text`, [hotelId, typeId]))[0]!.id;
    expect(await nights(old)).toEqual([["2026-09-04", 1800, false], ["2026-09-05", 1800, false]]);
    const res = await call(`/stays/${old}`, "PATCH", { adults: 3, checkOut: "2026-09-07" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await nights(old)).toEqual([
      ["2026-09-04", 2300, false], ["2026-09-05", 2300, false], ["2026-09-06", 2300, false]]);
  });

  it("the GM's Change rate puts every night at the one rate", async () => {
    const res = await call(`/stays/${old}/rate`, "POST", { rate: 2100, reason: "Agreed on the phone" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await nights(old)).map((n) => n[1])).toEqual([2100, 2100, 2100]);
  });
});
