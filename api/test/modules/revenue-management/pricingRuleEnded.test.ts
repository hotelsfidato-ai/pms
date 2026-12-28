import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   A PRICING RULE THAT ENDED (the owner's D23D-2)

   A property of this file's own (PE<pid>, business date Friday 1 June
   2029), one room type, Deluxe: ₹4,000, floor ₹3,000, ceiling ₹6,000.

   What must be SEEN: a night approved from a rule that no longer applies
   is suggested back to the rate that stood before, naming the rule; only
   a person's approval moves it; a price somebody typed since is left
   alone; no own rate on record, no suggestion; rules in turn never climb
   on each other; and with the switch off, nothing of it.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const CODE = `PE${process.pid % 100000}`;
const BD = "2029-06-01";
let hotel: string, deluxe: string, gm: string, rm: string;
const people: string[] = [];

const call = async (who: string, method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api/hotels/${CODE}/revenue${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as any };
};
const suggestions = async () => (await call(gm, "GET", "/suggestions")).body;
const on = async (date: string) => (await suggestions()).nights.find((n: any) => n.date === date);
const price = async (day: string) =>
  (await sql("select price::float8 as p from app.price_for($1::uuid, 'EP', $2::date)", [deluxe, day])).rows[0].p as number | null;
const approve = async (night: string, rate: number, seen: number, who = gm) =>
  call(who, "POST", "/approve", { roomTypeId: deluxe, night, rate, seen });
/** As the Rates screen's own dialog writes a price, over a range. */
const typed = (from: string, to: string, rate: number) =>
  sql("select app.set_base_price($1::uuid, $2::uuid, $3::date, $4::date, $5, null, $6::uuid)", [hotel, deluxe, from, to, rate, gm]);

/** Exactly these rules. */
const rules = async (...list: Record<string, unknown>[]) => {
  await sql("delete from rate_rules where hotel_id = $1", [hotel]);
  for (const r of list) {
    expect((await call(gm, "POST", "/rules", { kind: "season", unit: "percent", ...r })).body).toEqual({ ok: true });
  }
};
const season = (name: string, night: string, change: number, more = {}) =>
  ({ name, dateFrom: night, dateTo: night, change, ...more });
/** A rule for one night, its suggestion approved: the night sells at the rule's figure. */
const raised = async (name: string, night: string, change: number, from = 4000) => {
  await rules(season(name, night, change));
  const n = await on(night);
  expect(n).toMatchObject({ current: from });
  expect((await approve(night, n.suggested, from)).status).toBe(200);
  return n.suggested as number;
};
const BACK = (name: string, change: string) => `Pricing rule "${name}" no longer applies: back to your own rate ₹4,000; ${change}`;

beforeAll(async () => {
  hotel = (await sql(
    `insert into hotels (code, name, city, state, gstin, business_date)
     values ($1, 'Rule ended test', 'Test', 'MH', $2, $3) returning id::text`, [CODE, `27${CODE}`, BD])).rows[0].id;
  deluxe = (await sql(
    `insert into room_types (hotel_id, code, name, base_occupancy, max_occupancy, sort_order)
     values ($1, 'DLX', 'Deluxe', 2, 3, 1) returning id::text`, [hotel])).rows[0].id;
  await sql("insert into rooms (hotel_id, room_type_id, number) values ($1, $2, 'E1'), ($1, $2, 'E2')", [hotel, deluxe]);
  await sql("insert into rate_bounds (hotel_id, room_type_id, floor_rate, ceiling_rate) values ($1, $2, 3000, 6000)", [hotel, deluxe]);
  for (const [key, role] of [["gm", "gm"], ["rm", "revenue_manager"]] as const) {
    const { rows: s } = await sql(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`pet-${key}@fidato.in`, `PETTEST ${key}`, `test-uid-pet-${key}`]);
    await sql("delete from staff_hotels where staff_id = $1", [s[0].id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [s[0].id, hotel, role]);
    people.push(s[0].id);
  }
  [gm, rm] = people as [string, string];
  await typed(BD, "2029-12-01", 4000);
  expect((await call(gm, "PUT", "/rules/switch", { on: true })).status).toBe(200);
});

afterAll(async () => {
  /* Nothing left switched on for the files after this one (MEMORY 524). */
  await sql("delete from rate_rule_settings where hotel_id = $1", [hotel]);
  await sql("delete from rate_rules where hotel_id = $1", [hotel]);
  await sql("update hotels set is_active = false where id = $1", [hotel]);
  await sql("delete from staff_hotels where staff_id = any($1)", [people]);
  await sql("update staff set is_active = false where id = any($1)", [people]);
  await closePool();
});

describe("a rule that no longer applies", () => {
  it("⚠ removed: back to the hotel's own rate, naming it, and only a person's approval moves the price", async () => {
    const night = "2029-06-11";
    expect(await raised("Fair", night, 10)).toBe(4400);
    await rules();   // removed, and it was the last one
    expect(await on(night)).toEqual({
      date: night, roomTypeId: deluxe, current: 4400, suggested: 4000, line: BACK("Fair", "-9%"), offer: null, why: null,
    });
    expect(await price(night)).toBe(4400);

    /* The server's own check: a revenue manager reads it and cannot approve it. */
    expect((await approve(night, 4000, 4400, rm)).status).toBe(403);
    expect(await price(night)).toBe(4400);

    expect((await approve(night, 4000, 4400)).status).toBe(200);
    expect(await price(night)).toBe(4000);
    expect((await suggestions()).history[0]).toMatchObject({ night, from: 4400, to: 4000, suggested: 4000, rule: "Fair", back: true });
    /* Back at its own rate, the night is any other night. */
    expect(await on(night)).toMatchObject({ current: 4000, suggested: 3400, line: expect.not.stringContaining("Pricing rule") });
  });

  it("changed so that it no longer fits the night", async () => {
    const night = "2029-06-12";
    await raised("Moved", night, 10);
    const [r] = (await call(gm, "GET", "/rules")).body.rules;
    expect((await call(gm, "PUT", `/rules/${r.id}`, { ...r, dateFrom: "2029-07-20", dateTo: "2029-07-20" })).status).toBe(200);
    expect(await on(night)).toMatchObject({ suggested: 4000, line: BACK("Moved", "-9%") });
  });

  it("its days before arrival have passed", async () => {
    const night = "2029-07-31";   // 60 days ahead
    await rules({ name: "Early", kind: "lead_time", daysFrom: 60, daysTo: null, change: -10 });
    expect((await approve(night, 3600, 4000)).status).toBe(200);
    await sql("update hotels set business_date = '2029-06-02' where id = $1", [hotel]);
    expect(await on(night)).toMatchObject({ current: 3600, suggested: 4000, line: BACK("Early", "+11%") });
    await sql("update hotels set business_date = $2 where id = $1", [hotel, BD]);
  });

  it("the room type is no longer that full; a booking already made keeps its price", async () => {
    const night = "2029-06-14";
    const guest = (await sql("insert into guests (full_name) values ('PETTEST guest') returning id::text")).rows[0].id;
    const book = async (n: number, rate: number) => (await sql(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       values ($1, $4, $2, $3, '2029-06-14', '2029-06-15', $5, 'confirmed') returning id::text`,
      [hotel, guest, deluxe, `${CODE}-${n}`, rate])).rows[0].id as string;
    const first = await book(1, 4000);
    const second = await book(2, 4000);
    await rules({ name: "Full", kind: "occupancy", occFrom: 100, occTo: 100, change: 10 });
    expect((await approve(night, 4400, 4000)).status).toBe(200);
    await sql("update reservations set agreed_rate = 4400 where id = $1", [second]);   // sold at the raised rate
    await sql("update reservations set status = 'cancelled' where id = $1", [first]);
    expect(await on(night)).toMatchObject({ suggested: 4000, line: BACK("Full", "-9%") });
    expect((await approve(night, 4000, 4400)).status).toBe(200);
    expect((await sql("select agreed_rate::float8 as r from reservations where id = $1", [second])).rows[0].r).toBe(4400);
  });

  it("several nights in one approval, each back to its own rate", async () => {
    await typed("2029-06-19", "2029-06-20", 4500);
    await rules({ name: "Week", dateFrom: "2029-06-18", dateTo: "2029-06-19", change: 10 });
    const run = (list: [string, number, number][]) => call(gm, "POST", "/approve",
      { roomTypeId: deluxe, nights: list.map(([night, rate, seen]) => ({ night, rate, seen })) });
    expect((await run([["2029-06-18", 4400, 4000], ["2029-06-19", 4950, 4500]])).status).toBe(200);
    await rules();
    expect((await on("2029-06-18")).suggested).toBe(4000);
    expect((await on("2029-06-19")).suggested).toBe(4500);
    expect((await run([["2029-06-18", 4000, 4400], ["2029-06-19", 4500, 4950]])).status).toBe(200);
    expect([await price("2029-06-18"), await price("2029-06-19")]).toEqual([4000, 4500]);
  });
});

describe("a price somebody changed by hand is left alone", () => {
  it("typed on Rates since", async () => {
    const night = "2029-06-21";
    await raised("Hand", night, 10);
    await typed(night, "2029-06-22", 5000);
    await rules();
    expect((await on(night)).line).not.toContain("Pricing rule");
  });
  it("⚠ typed on Rates since, at the very figure that was approved", async () => {
    const night = "2029-06-22";
    await raised("Same", night, 10);
    await typed("2029-06-22", "2029-06-24", 4400);
    await rules();
    expect(await on(night)).toMatchObject({ current: 4400, line: expect.not.stringContaining("Pricing rule") });
  });
  it("⚠ typed over the rule's figure as it was approved", async () => {
    const night = "2029-06-25";
    await rules(season("Over", night, 10));
    expect((await approve(night, 4700, 4000)).status).toBe(200);
    await rules();
    expect(await on(night)).toMatchObject({ current: 4700, line: expect.not.stringContaining("Pricing rule") });
  });
  it("the own rate typed back while the rule still applies is not recorded as the rule's end", async () => {
    const night = "2029-06-29";
    await raised("Still", night, 10);
    expect((await approve(night, 4000, 4400)).status).toBe(200);
    const [last] = (await suggestions()).history;
    expect(last).toMatchObject({ night, to: 4000, suggested: 4400, rule: "Still" });
    expect(last).not.toHaveProperty("back");
    /* It still fits, and still works from the own rate. */
    expect(await on(night)).toMatchObject({ current: 4000, suggested: 4400 });
  });
  it("typed over the suggestion to go back", async () => {
    const night = "2029-06-26";
    await raised("Back", night, 10);
    await rules();
    expect((await approve(night, 4200, 4400)).status).toBe(200);
    expect((await on(night)).line).not.toContain("Pricing rule");
    /* 4,200 is the hotel's own now: a rule goes on from it. */
    await rules(season("Next", night, 10));
    expect((await on(night)).suggested).toBe(4620);
  });
});

describe("a price typed over a rule's figure while the rule still fits (P-3)", () => {
  it("⚠ is the hotel's own rate: the rule goes on from it, and goes back to it when it ends", async () => {
    const night = "2029-07-11";
    await rules(season("Typed", night, 10));
    expect((await approve(night, 4500, 4000)).status).toBe(200);
    expect(await on(night)).toMatchObject({ current: 4500, suggested: 4950,
      line: 'Pricing rule "Typed": +10% on your own rate ₹4,500; +10%' });
    const [last] = (await suggestions()).history;
    expect(last).toMatchObject({ night, to: 4500, suggested: 4400, rule: "Typed" });
    expect(last).not.toHaveProperty("back");
    expect((await approve(night, 4950, 4500)).status).toBe(200);
    expect((await on(night)).suggested).toBe(4950);   // never on top of itself
    await rules();
    expect(await on(night)).toMatchObject({ current: 4950, suggested: 4500,
      line: 'Pricing rule "Typed" no longer applies: back to your own rate ₹4,500; -9%' });
  });
  it("⚠ over a price a rule had already made, and for a run of nights at one price", async () => {
    await rules({ name: "Run", dateFrom: "2029-07-13", dateTo: "2029-07-14", change: 10 });
    const run = (rate: number, seen: number) => call(gm, "POST", "/approve", { roomTypeId: deluxe,
      nights: ["2029-07-13", "2029-07-14"].map((night) => ({ night, rate, seen })) });
    expect((await run(4400, 4000)).status).toBe(200);
    expect((await run(5000, 4400)).status).toBe(200);
    for (const night of ["2029-07-13", "2029-07-14"]) {
      expect(await on(night)).toMatchObject({ current: 5000, suggested: 5500 });
    }
  });
  it("a night typed over before this change is not altered: the rule goes on from the rate it kept", async () => {
    const night = "2029-07-16";
    await rules(season("Before", night, 10));
    expect((await approve(night, 4500, 4000)).status).toBe(200);
    /* As release 46 recorded it. */
    await sql("update rate_approvals set own_rate = 4000 where hotel_id = $1 and night = $2", [hotel, night]);
    expect(await on(night)).toMatchObject({ current: 4500, suggested: 4400,
      line: 'Pricing rule "Before": +10% on your own rate ₹4,000; -2%' });
  });
});

describe("no guess", () => {
  it("⚠ the own rate not on record: no suggestion, whether another rule fits or not", async () => {
    const night = "2029-06-27";
    await raised("Lost", night, 10);
    await sql("update rate_approvals set own_rate = null where hotel_id = $1 and night = $2", [hotel, night]);
    const none = { current: 4400, suggested: null, line: null, why: 'Pricing rule "Lost" set this rate, and your own rate from before it is not on record. Type your price on Rates.' };
    await rules();
    expect(await on(night)).toMatchObject(none);
    await rules(season("Other", night, 20));
    expect(await on(night)).toMatchObject(none);
  });
  it("the own rate outside the floor and ceiling set since: no suggestion, and it says so", async () => {
    const night = "2029-06-28";
    await raised("Low", night, 10);
    await rules();
    await sql("update rate_bounds set floor_rate = 4100 where hotel_id = $1", [hotel]);
    const n = await on(night);
    await sql("update rate_bounds set floor_rate = 3000 where hotel_id = $1", [hotel]);
    expect(n).toMatchObject({ suggested: null, line: null,
      why: 'Pricing rule "Low" no longer applies. Your own rate from before it, ₹4,000, is outside Deluxe\'s floor and ceiling.' });
  });
});

describe("several rules in turn never climb on each other", () => {
  it("⚠ two: the second starts from the own rate, and when it ends too, back to the own rate", async () => {
    const night = "2029-07-02";
    expect(await raised("First", night, 10)).toBe(4400);
    expect(await raised("Second", night, 20, 4400)).toBe(4800);   // not 5,280
    await rules();
    expect(await on(night)).toMatchObject({ current: 4800, suggested: 4000, line: BACK("Second", "-17%") });
  });
  it("⚠ three, one of them after going back", async () => {
    const night = "2029-07-03";
    expect(await raised("One", night, 10)).toBe(4400);
    expect(await raised("Two", night, -10, 4400)).toBe(3600);
    expect(await raised("Three", night, 25, 3600)).toBe(5000);
    await rules();
    expect(await on(night)).toMatchObject({ suggested: 4000, line: BACK("Three", "-20%") });
    expect((await approve(night, 4000, 5000)).status).toBe(200);
    expect(await raised("Four", night, 10)).toBe(4400);
  });
});

describe("the switch, off", () => {
  it("⚠ a raised night is suggested as it always was, and nothing goes back", async () => {
    const night = "2029-07-09";
    await raised("Off", night, 10);
    await rules();
    expect((await on(night)).suggested).toBe(4000);
    await call(gm, "PUT", "/rules/switch", { on: false });
    /* The guide's own figure from the rate now: 15% down at most. */
    expect(await on(night)).toEqual({
      date: night, roomTypeId: deluxe, current: 4400, suggested: 3740,
      line: "18% expected (now 0%, no bookings this far out last year); no nearby prices, left out; -15%",
      offer: expect.anything(), why: null,
    });
    for (const n of (await suggestions()).nights) expect(n.line).not.toContain("Pricing rule");
    await call(gm, "PUT", "/rules/switch", { on: true });
  });
});
