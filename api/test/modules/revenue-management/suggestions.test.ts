import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   SUGGESTED RATES, AND THE ONE APPROVE (D7-4)

   A property of this file's own (RM<pid>, business date 1 June 2029), so
   nothing another file reads is touched. Deluxe is the base room type,
   priced ₹4,000 a night, floor ₹3,000 and ceiling ₹6,000; Suite follows
   it (+₹700); Family has its own rate and no floor or ceiling. Four
   rivals checked for 4 June, one of them dumping a room at ₹1,000.

   What must be SEEN: no floor and ceiling, no suggestion; a revenue
   manager sees and cannot approve; an approval outside the floor and
   ceiling, on a rate that changed since it was read, or on a type that
   follows another, changes nothing; a good one changes that night only,
   through the Rates screen's own writer, and leaves its record.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

/* A code of its own each run, so a run against a kept database starts clean. */
const CODE = `RM${process.pid % 100000}`;
const BD = "2029-06-01";
const NIGHT = "2029-06-04";
let hotel: string;
let deluxe: string, suite: string, family: string;
let gm: string, rm: string;
const people: string[] = [];

const person = async (key: string, role: string) => {
  const { rows } = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [`rmt-${key}@fidato.in`, `RMTTEST ${key}`, `test-uid-rmt-${key}`]);
  const id = rows[0].id as string;
  await sql("delete from staff_hotels where staff_id = $1", [id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [id, hotel, role]);
  people.push(id);
  return id;
};

const call = async (who: string, method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as any };
};
const approve = (who: string, b: Record<string, unknown>) =>
  call(who, "POST", "/revenue/approve", { roomTypeId: deluxe, night: NIGHT, ...b });

const priceOn = async (type: string, day: string) =>
  (await sql("select price::float8 as p from app.price_for($1::uuid, 'EP', $2::date)", [type, day])).rows[0].p as number | null;
const approvals = async () =>
  (await sql("select count(*)::int as n from rate_approvals where hotel_id = $1", [hotel])).rows[0].n as number;

beforeAll(async () => {
  const { rows } = await sql(
    `insert into hotels (code, name, city, state, gstin, business_date)
     values ($1, 'Revenue test', 'Test', 'MH', $2, $3) returning id::text`, [CODE, `27${CODE}`, BD]);
  hotel = rows[0].id;
  const type = async (code: string, name: string, order: number) =>
    (await sql(
      `insert into room_types (hotel_id, code, name, base_occupancy, max_occupancy, sort_order)
       values ($1, $2, $3, 2, 3, $4) returning id::text`, [hotel, code, name, order])).rows[0].id as string;
  deluxe = await type("DLX", "Deluxe", 1);
  suite = await type("STE", "Suite", 2);
  family = await type("FAM", "Family", 3);
  for (const t of [deluxe, suite, family]) {
    await sql("insert into rooms (hotel_id, room_type_id, number) values ($1, $2, $3), ($1, $2, $4)",
      [hotel, t, `${t.slice(0, 4)}1`, `${t.slice(0, 4)}2`]);
  }
  await sql("insert into pricing_basis (hotel_id, room_type_id, meal_plan) values ($1, $2, 'EP')", [hotel, deluxe]);
  await sql(`insert into rate_offsets (hotel_id, kind, room_type_id, amount, unit, valid_from)
             values ($1, 'room_type', $2, 700, 'rupees', '2029-01-01')`, [hotel, suite]);
  await sql("select app.set_base_price($1::uuid, $2::uuid, $3::date, '2029-12-01', 4000, null, null)", [hotel, deluxe, BD]);
  await sql("select app.set_base_price($1::uuid, $2::uuid, $3::date, '2029-12-01', 5000, null, null)", [hotel, family, BD]);
  await sql("insert into rate_bounds (hotel_id, room_type_id, floor_rate, ceiling_rate) values ($1, $2, 3000, 6000)", [hotel, deluxe]);
  await sql(`insert into market_rates (hotel_id, stay_date, competitor, lowest_price)
             values ($1, $2, 'Rival A', 3600), ($1, $2, 'Rival B', 3800),
                    ($1, $2, 'Rival C', 4200), ($1, $2, 'Rival D', 1000)`, [hotel, NIGHT]);
  gm = await person("gm", "gm");
  rm = await person("rm", "revenue_manager");
});

afterAll(async () => {
  /* Out of every list of open properties; a hotel is never deleted (hotels_no_delete). */
  await sql("update hotels set is_active = false where id = $1", [hotel]);
  await sql("delete from staff_hotels where staff_id = any($1)", [people]);
  await sql("update staff set is_active = false where id = any($1)", [people]);
  await closePool();
});

describe("the suggestions", () => {
  it("ninety nights per room type, a suggestion only where a floor and ceiling are set", async () => {
    const { status, body } = await call(gm, "GET", "/revenue/suggestions");
    expect(status).toBe(200);
    expect(body.from).toBe(BD);
    expect(body.mayApprove).toBe(true);
    expect(body.nights).toHaveLength(90 * 3);
    const on = (t: string) => body.nights.find((n: any) => n.roomTypeId === t && n.date === NIGHT);
    /* The rivals' middle after the ₹1,000 room is dropped: 3,600 / 3,800 / 4,200. */
    expect(on(deluxe)).toMatchObject({ current: 4000, why: null });
    expect(on(deluxe).suggested).toBeGreaterThanOrEqual(3400);
    expect(on(deluxe).line).toContain("nearby middle ₹3,800");
    expect(on(suite)).toMatchObject({ current: 4700, suggested: null, why: "Follows Deluxe: its rate moves when Deluxe's does." });
    expect(on(family)).toMatchObject({ current: 5000, suggested: null, why: "Set a floor and ceiling first." });
    expect(body.rivals).toEqual(["Rival A", "Rival B", "Rival C", "Rival D"]);
  });

  it("the comp set narrows the rivals that count", async () => {
    expect((await call(gm, "PUT", "/revenue/comp-set", { names: ["Rival A"] })).status).toBe(200);
    const { body } = await call(gm, "GET", "/revenue/suggestions");
    expect(body.compSet).toEqual(["Rival A"]);
    expect(body.nights.find((n: any) => n.roomTypeId === deluxe && n.date === NIGHT).line).toContain("nearby middle ₹3,600");
    expect((await call(gm, "PUT", "/revenue/comp-set", { names: [] })).status).toBe(200);
  });

  it("⚠ prices a holiday's uplift in on its day, and only where the GM typed one (D14-30 RM-1)", async () => {
    await sql(`insert into hotel_holidays (hotel_id, day, name, uplift_pct)
               values ($1, '2029-06-10', 'Test Diwali', 50), ($1, '2029-06-12', 'Test Fair', null)`, [hotel]);
    try {
      const { body } = await call(gm, "GET", "/revenue/suggestions");
      const on = (d: string) => body.nights.find((n: any) => n.roomTypeId === deluxe && n.date === d);
      /* Empty, no rivals: 3,400 (the 15% step) without; 4,900 x 0.780625 = 3,825 with 50%. */
      expect(on("2029-06-11").suggested).toBe(3400);
      expect(on("2029-06-10").suggested).toBe(3825);
      expect(on("2029-06-10").line).toContain("Test Diwali that day, 50% holiday uplift priced in");
      expect(on("2029-06-12").suggested).toBe(3400);
      expect(on("2029-06-12").line).toContain("Test Fair that day, not priced in");
    } finally {
      await sql("delete from hotel_holidays where hotel_id = $1", [hotel]);
    }
  });

  it("a revenue manager reads them and is told Approve is not theirs", async () => {
    const { status, body } = await call(rm, "GET", "/revenue/suggestions");
    expect(status).toBe(200);
    expect(body.mayApprove).toBe(false);
  });
});

describe("the floor and ceiling", () => {
  it("are the owner's, an Admin's or the GM's", async () => {
    const r = await call(rm, "PUT", "/revenue/bounds", { roomTypeId: family, floor: 4000, ceiling: 7000 });
    expect(r.status).toBe(403);
    expect((await sql("select count(*)::int as n from rate_bounds where room_type_id = $1", [family])).rows[0].n).toBe(0);
  });
  it("refuse a ceiling below the floor", async () => {
    expect((await call(gm, "PUT", "/revenue/bounds", { roomTypeId: family, floor: 7000, ceiling: 4000 })).status).toBe(409);
  });
});

describe("Approve", () => {
  it("is refused to a revenue manager, and nothing moves", async () => {
    const r = await approve(rm, { rate: 4400, seen: 4000 });
    expect(r.status).toBe(403);
    expect(await priceOn(deluxe, NIGHT)).toBe(4000);
    expect(await approvals()).toBe(0);
  });

  it("is refused outside the floor and ceiling, and nothing moves", async () => {
    for (const rate of [2999, 6001]) {
      const r = await approve(gm, { rate, seen: 4000 });
      expect(r.status).toBe(409);
      expect(r.body.reason).toContain("outside Deluxe's floor and ceiling");
    }
    expect(await priceOn(deluxe, NIGHT)).toBe(4000);
    expect(await approvals()).toBe(0);
  });

  it("is refused when the rate changed since the page was read, and nothing moves", async () => {
    const r = await approve(gm, { rate: 4400, seen: 3900 });
    expect(r.status).toBe(409);
    expect(r.body.reason).toContain("changed since you looked");
    expect(await priceOn(deluxe, NIGHT)).toBe(4000);
    expect(await approvals()).toBe(0);
  });

  it("is refused on a room type that follows the base type", async () => {
    const r = await call(gm, "POST", "/revenue/approve", { roomTypeId: suite, night: NIGHT, rate: 5000, seen: 4700 });
    expect(r.status).toBe(409);
    expect(await priceOn(suite, NIGHT)).toBe(4700);
    expect(await approvals()).toBe(0);
  });

  it("changes that night only, through the Rates screen's writer, and records who, when, from, to and the suggestion", async () => {
    const before = (await call(gm, "GET", "/revenue/suggestions")).body.nights
      .find((n: any) => n.roomTypeId === deluxe && n.date === NIGHT).suggested as number;
    const r = await approve(gm, { rate: 4400, seen: 4000 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, from: 4000, to: 4400 });
    expect(await priceOn(deluxe, NIGHT)).toBe(4400);
    expect(await priceOn(deluxe, "2029-06-03")).toBe(4000);
    expect(await priceOn(deluxe, "2029-06-05")).toBe(4000);
    /* The Suite follows Deluxe, as it does when a price is typed on Rates. */
    expect(await priceOn(suite, NIGHT)).toBe(5100);
    const { rows } = await sql(
      `select night::text, from_rate::float8 as f, to_rate::float8 as t, suggested::float8 as s,
              approved_by::text as by, approved_at > now() - interval '1 minute' as recent
         from rate_approvals where hotel_id = $1`, [hotel]);
    expect(rows).toEqual([{ night: NIGHT, f: 4000, t: 4400, s: before, by: gm, recent: true }]);
    /* Recorded on the rate too, as a tapped price is. */
    const { rows: rate } = await sql(
      "select created_by::text as by, label from rates where room_type_id = $1 and valid_from = $2", [deluxe, NIGHT]);
    expect(rate[0]).toEqual({ by: gm, label: "Suggested rate, approved" });

    const h = (await call(gm, "GET", "/revenue/suggestions")).body.history;
    expect(h[0]).toMatchObject({ night: NIGHT, roomType: "Deluxe", from: 4000, to: 4400, by: "RMTTEST gm" });
  });

  it("a second approval with the old rate is refused as stale", async () => {
    const r = await approve(gm, { rate: 4500, seen: 4000 });
    expect(r.status).toBe(409);
    expect(await priceOn(deluxe, NIGHT)).toBe(4400);
    expect(await approvals()).toBe(1);
  });
});

/* A RUN OF NIGHTS (the Rates calendar's "Approve these N" and "Set one price",
   lane RD, 11 December): the same route, the same who, the same checks for
   every night first - and all or nothing. */
describe("Approve a run of nights", () => {
  const RUN = ["2029-06-10", "2029-06-11", "2029-06-12"];
  const runOf = (who: string, rates: number[], seen = [4000, 4000, 4000]) =>
    call(who, "POST", "/revenue/approve", {
      roomTypeId: deluxe, nights: RUN.map((night, i) => ({ night, rate: rates[i], seen: seen[i] })) });
  const prices = async () => Promise.all(RUN.map((d) => priceOn(deluxe, d)));

  it("is refused to a revenue manager, and nothing moves", async () => {
    const r = await runOf(rm, [4100, 4200, 4300]);
    expect(r.status).toBe(403);
    expect(await prices()).toEqual([4000, 4000, 4000]);
    expect(await approvals()).toBe(1);
  });

  it("is refused whole, in words, when one night is outside the floor and ceiling", async () => {
    const r = await runOf(gm, [4100, 6500, 4300]);
    expect(r.status).toBe(409);
    expect(r.body.reason).toContain("outside Deluxe's floor and ceiling");
    expect(r.body.reason).toContain("Nothing was changed");
    expect(await prices()).toEqual([4000, 4000, 4000]);
    expect(await approvals()).toBe(1);
  });

  it("is refused whole when one night's rate changed since it was read", async () => {
    const r = await runOf(gm, [4100, 4200, 4300], [4000, 3900, 4000]);
    expect(r.status).toBe(409);
    expect(r.body.reason).toContain("changed since you looked");
    expect(await prices()).toEqual([4000, 4000, 4000]);
    expect(await approvals()).toBe(1);
  });

  it("changes every night to its own rate, in one go, each recorded", async () => {
    const r = await runOf(gm, [4100, 4200, 4300]);
    expect(r.status).toBe(200);
    expect(r.body.approved).toEqual([
      { night: "2029-06-10", from: 4000, to: 4100 },
      { night: "2029-06-11", from: 4000, to: 4200 },
      { night: "2029-06-12", from: 4000, to: 4300 },
    ]);
    expect(await prices()).toEqual([4100, 4200, 4300]);
    expect(await priceOn(deluxe, "2029-06-13")).toBe(4000);
    expect(await approvals()).toBe(4);
  });
});
