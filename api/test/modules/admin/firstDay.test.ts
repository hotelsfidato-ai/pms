import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   THE OWNER'S RESET TO A CHOSEN FIRST DAY (the owner's choice "B", 3 Dec)

   Viman Nagar starts on its real opening day, in the past: its past
   bookings are entered as normal bookings, invoiced at check-out, and the
   night audit run day by day up to today.

     owner_reset.clear(code, fresh, actor, backup, first_day)   the clear,
       with the business date on that day; rooms, rates and staff kept;
       refused for a day in the future, a day more than 400 days back, and
       a test hotel - each before anything goes
     on that business date a booking is made and checked in, the night
       audit closes ONE day, and the sweep owes the past stay no voucher

   Its own real hotel (FDY), removed afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = "FDY";
let hotelId = "";
let owner = "";
let today = "";
let testCopy = "";
const day = (offset: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return await db.query(text, params); } finally { await db.end(); }
};
/** As the reset's own login (pms_owner_reset), in one transaction. */
const clear = async (code: string, firstDay: string | null) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("set local role pms_owner_reset");
    const { rows } = await db.query(
      "select owner_reset.clear($1, true, $2::uuid, 'first-day test', $3::date) as r", [code, owner, firstDay]);
    await db.query("commit");
    return rows[0].r as { businessDate: string; removed: number; rooms: number };
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  } finally { await db.end(); }
};
const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": owner, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const onDate = async () =>
  (await sql("select app.business_date($1)::text as d", [hotelId])).rows[0].d as string;
const kept = async () => (await sql(
  `select (select count(*) from rooms where hotel_id = $1)::int as rooms,
          (select count(*) from room_types where hotel_id = $1)::int as types,
          (select count(*) from rates where hotel_id = $1)::int as rates,
          (select count(*) from staff_hotels where hotel_id = $1)::int as staff,
          (select count(*) from reservations where hotel_id = $1)::int as bookings`, [hotelId])).rows[0];

beforeAll(async () => {
  owner = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query(
      "select app.provision_property_unchecked($1, 'First Day Hotel', 'Nowhere')::text as id", [CODE])).rows[0].id;
    await db.query("select app.bulk_create_rooms($1, 'STD', 1::smallint, 101, 103)", [hotelId]);
    await db.query("insert into tax_rules (hotel_id, kind, over_amount, rate, note) values ($1, 'room', 0, 5, 'Test')", [hotelId]);
    await db.query(
      `insert into rates (hotel_id, room_type_id, meal_plan, price, valid_from)
       select $1, id, 'EP', 2500, current_date - 30 from room_types where hotel_id = $1 and code = 'STD'`, [hotelId]);
    await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'owner') on conflict do nothing",
      [owner, hotelId]);
    /* Something to clear: a stay already gone. */
    const g = (await db.query("insert into guests (full_name) values ('FDY Old Guest') returning id")).rows[0].id;
    await db.query(
      `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out, adults, status, source, agreed_rate)
       select $1, $2, id, 'FDY-OLD', current_date - 5, current_date - 3, 1, 'checked_out', 'direct', 2000
         from room_types where hotel_id = $1 and code = 'STD'`, [hotelId, g]);
    await db.query("select app.create_test_hotel($1)", [hotelId]);
    testCopy = (await db.query("select code from hotels where test_of = $1", [hotelId])).rows[0].code;
  } finally { await db.end(); }
  today = (await sql("select (now() at time zone timezone)::date::text as d from hotels where id = $1",
    [hotelId])).rows[0].d;
});

afterAll(async () => {
  await closePool();
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  const guards = ["folio_postings folio_postings_append_only", "folio_postings folio_postings_closed_date",
                  "invoices invoices_immutable", "guests guests_no_delete", "hotels hotels_no_delete"];
  try {
    for (const g of guards) await db.query(`alter table ${g.split(" ")[0]} disable trigger ${g.split(" ")[1]}`);
    const both = [hotelId, (await db.query("select id from hotels where code = $1", [testCopy])).rows[0]?.id].filter(Boolean);
    for (const t of ["folio_postings", "payments", "invoices", "folios", "room_assignments", "night_audit_runs",
                     "cashier_shifts", "messages_sent", "guest_links", "reservations"]) {
      await db.query(`delete from ${t} where hotel_id = any($1::uuid[])`, [both]);
    }
    await db.query("delete from guests where full_name like 'FDY %'");
    await db.query("delete from hotels where id = any($1::uuid[]) and test_of is not null", [both]);
    await db.query("delete from hotels where id = $1", [hotelId]);
  } finally {
    for (const g of guards) await db.query(`alter table ${g.split(" ")[0]} enable trigger ${g.split(" ")[1]}`);
    await db.end();
  }
}, 120_000);

describe("the refusals, each before anything goes", () => {
  it("a first day in the future", async () => {
    await expect(clear(CODE, day(1))).rejects.toThrow(/is after today/);
    expect((await kept()).bookings).toBe(1);
  });

  it("a first day more than 400 days back", async () => {
    await expect(clear(CODE, day(-401))).rejects.toThrow(/more than 400 days/);
    expect((await kept()).bookings).toBe(1);
  });

  it("a test hotel, which keeps its own Reset", async () => {
    await expect(clear(testCopy, day(-10))).rejects.toThrow(/is a test hotel/);
  });

  it("the old four-argument clear is still there, for release 27's step file", async () => {
    const { rows } = await sql(
      `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'owner_reset' and p.proname = 'clear' and p.pronargs in (4, 5)`);
    expect(rows[0].n).toBe(2);
  });
});

describe("a hotel started on a past day", () => {
  let stay = "";

  it("is cleared with its business date on that day, its rooms, rates and staff kept", async () => {
    const before = await kept();
    const out = await clear(CODE, day(-10));
    expect(out.businessDate).toBe(day(-10));
    expect(await onDate()).toBe(day(-10));
    expect(await kept()).toEqual({ ...before, bookings: 0 });
    expect((await sql("select count(*)::int as n from rooms where hotel_id = $1 and housekeeping_status = 'clean'",
      [hotelId])).rows[0].n).toBe(before.rooms);
  });

  it("takes a booking arriving on that day, and owes its guest no voucher: the stay is over", async () => {
    const source = (await sql("select id::text from booking_sources where is_active order by name limit 1")).rows[0].id;
    const type = (await sql("select id::text from room_types where hotel_id = $1 and code = 'STD'", [hotelId])).rows[0].id;
    const res = await call("/bookings", "POST", {
      guestName: "FDY Past Guest", phone: "9811129000", email: "fdy@example.test",
      checkIn: day(-10), checkOut: day(-8), bookingSourceId: source,
      lines: [{ roomTypeId: type, mealPlan: "EP", adults: 1, children: 0, rooms: 1, agreedRate: 2000 }],
    });
    const made = (await res.json()) as { ok: boolean; bookings: { id: string }[]; reason?: string };
    expect(made.ok, made.reason).toBe(true);
    stay = made.bookings[0]!.id;
    const owed = (await sql(
      "select reference from app.guest_messages_owed(null, 3, '00:00', '00:00', '00:00', $1)", [hotelId])).rows;
    expect(owed).toEqual([]);
  });

  it("checks it in on that business date", async () => {
    const res = await call(`/stays/${stay}/check-in`, "POST",
      { roomNumber: "101", adults: 1, idSkipReason: "Test", earlyReason: "Entered afterwards" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await sql("select status from reservations where id = $1", [stay])).rows[0].status).toBe("checked_in");
  });

  it("closes one day at a time with the night audit", async () => {
    const res = await call("/night-audit/run", "POST", { businessDate: day(-10) });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await onDate()).toBe(day(-9));
  });
});

/* Every release replays every file (MEMORY 491): this one, twice over the
   state it leaves, in one transaction rolled back. */
it("release 29's migration runs twice over itself", async () => {
  const file = readFileSync(new URL("../../../../db/migrations/289_after_midnight_kept_copies_first_day.sql",
    import.meta.url), "utf8");
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("begin");
    await db.query(file);
    await db.query(file);
    const { rows } = await db.query(
      `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where (n.nspname, p.proname) in (('app', 'keep_copy'), ('app', 'guest_messages_owed'))`);
    expect(rows[0].n).toBe(2);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
});
