import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   PRICING RULES, THROUGH THE API (the owner's D22D-4)

   A property of this file's own (PR<pid>, business date Friday 1 June
   2029). Deluxe at ₹4,000, floor ₹3,000, ceiling ₹6,000; Family at ₹5,000,
   ₹3,000 to ₹9,000; Loft has a floor and ceiling and no rate at all.

   What must be SEEN: with the switch off the answer is the same, byte for
   byte, whatever rules are kept; on, each kind of rule makes the suggestion
   on its nights only and names itself; no rate, no suggestion; nothing
   changes until a person approves; and an approved rule is not suggested
   again on top of itself.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const CODE = `PR${process.pid % 100000}`;
const BD = "2029-06-01";
let hotel: string, deluxe: string, family: string, loft: string, gm: string, rm: string;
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
const on = (body: any, type: string, date: string) =>
  body.nights.find((n: any) => n.roomTypeId === type && n.date === date);
const rules = async () => (await call(gm, "GET", "/rules")).body.rules as any[];
const priceOn = async (type: string, day: string) =>
  (await sql("select price::float8 as p from app.price_for($1::uuid, 'EP', $2::date)", [type, day])).rows[0].p as number | null;

/** Only this rule, switched on, and what Suggested rates then says. */
const only = async (...list: Record<string, unknown>[]) => {
  await sql("delete from rate_rules where hotel_id = $1", [hotel]);
  for (const r of list) {
    const made = await call(gm, "POST", "/rules", { name: "Test rule", change: 10, unit: "percent", ...r });
    expect(made.body).toEqual({ ok: true });
  }
  expect((await call(gm, "PUT", "/rules/switch", { on: true })).status).toBe(200);
  return suggestions();
};

beforeAll(async () => {
  const { rows } = await sql(
    `insert into hotels (code, name, city, state, gstin, business_date)
     values ($1, 'Pricing rules test', 'Test', 'MH', $2, $3) returning id::text`, [CODE, `27${CODE}`, BD]);
  hotel = rows[0].id;
  const type = async (code: string, name: string, order: number) => {
    const id = (await sql(
      `insert into room_types (hotel_id, code, name, base_occupancy, max_occupancy, sort_order)
       values ($1, $2, $3, 2, 3, $4) returning id::text`, [hotel, code, name, order])).rows[0].id as string;
    await sql("insert into rooms (hotel_id, room_type_id, number) values ($1, $2, $3), ($1, $2, $4)",
      [hotel, id, `${code}1`, `${code}2`]);
    return id;
  };
  deluxe = await type("DLX", "Deluxe", 1);
  family = await type("FAM", "Family", 2);
  loft = await type("LFT", "Loft", 3);
  for (const [t, rate] of [[deluxe, 4000], [family, 5000]] as const) {
    await sql("select app.set_base_price($1::uuid, $2::uuid, $3::date, '2029-12-01', $4, null, null)", [hotel, t, BD, rate]);
  }
  await sql(`insert into rate_bounds (hotel_id, room_type_id, floor_rate, ceiling_rate)
             values ($1, $2, 3000, 6000), ($1, $3, 3000, 9000), ($1, $4, 1000, 9000)`, [hotel, deluxe, family, loft]);
  for (const [key, role] of [["gm", "gm"], ["rm", "revenue_manager"]] as const) {
    const { rows: s } = await sql(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`prt-${key}@fidato.in`, `PRTTEST ${key}`, `test-uid-prt-${key}`]);
    await sql("delete from staff_hotels where staff_id = $1", [s[0].id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [s[0].id, hotel, role]);
    people.push(s[0].id);
  }
  [gm, rm] = people as [string, string];
});

afterAll(async () => {
  await sql("update hotels set is_active = false where id = $1", [hotel]);
  await sql("delete from staff_hotels where staff_id = any($1)", [people]);
  await sql("update staff set is_active = false where id = any($1)", [people]);
  await closePool();
});

describe("the switch, off", () => {
  it("is off at every hotel nobody switched on", async () => {
    expect((await sql("select count(*)::int as n from rate_rule_settings where is_on")).rows[0].n).toBe(0);
    expect((await call(gm, "GET", "/rules")).body).toMatchObject({ on: false, mayChange: true, rules: [] });
  });

  it("⚠ Suggested rates answers exactly as before, whatever rules are kept", async () => {
    const before = await suggestions();
    /* The guide's own figure for an empty night with no rivals (suggestions.test.ts). */
    expect(on(before, deluxe, "2029-06-11")).toEqual({
      date: "2029-06-11", roomTypeId: deluxe, current: 4000, suggested: 3400,
      line: "18% expected (now 0%, no bookings this far out last year); no nearby prices, left out; -15%",
      offer: null, why: null,
    });
    await call(gm, "POST", "/rules", { name: "Every day", kind: "weekday", weekdays: [0, 1, 2, 3, 4, 5, 6], change: 25, unit: "percent" });
    expect(await rules()).toHaveLength(1);
    expect(await suggestions()).toEqual(before);
    /* On, the same rule does change them; off again, back to before. */
    await call(gm, "PUT", "/rules/switch", { on: true });
    expect(on(await suggestions(), deluxe, "2029-06-11").suggested).toBe(5000);
    await call(gm, "PUT", "/rules/switch", { on: false });
    expect(await suggestions()).toEqual(before);
  }, 90_000);   // ninety nights read four times, on a busy PC
});

describe("each kind of rule, on its own nights only", () => {
  const RULED = 'Pricing rule "Test rule": +10% on your own rate ₹4,000; +10%';

  it("by month", async () => {
    const b = await only({ kind: "month", months: [7] });
    expect(on(b, deluxe, "2029-07-01")).toMatchObject({ current: 4000, suggested: 4400, line: RULED, offer: null, why: null });
    expect(on(b, deluxe, "2029-06-30").line).not.toContain("Pricing rule");
  });
  it("by weekday", async () => {
    const b = await only({ kind: "weekday", weekdays: [5, 6] });
    expect(on(b, deluxe, "2029-06-08").line).toBe(RULED);   // a Friday
    expect(on(b, deluxe, "2029-06-09").line).toBe(RULED);
    expect(on(b, deluxe, "2029-06-10").line).not.toContain("Pricing rule");
  });
  it("by a season", async () => {
    const b = await only({ kind: "season", dateFrom: "2029-06-20", dateTo: "2029-06-22" });
    expect(b.nights.filter((n: any) => n.roomTypeId === deluxe && n.line === RULED).map((n: any) => n.date))
      .toEqual(["2029-06-20", "2029-06-21", "2029-06-22"]);
  });
  it("by an occupancy band, of the room type itself", async () => {
    /* One of Deluxe's two rooms booked: 50%. */
    const guest = (await sql("insert into guests (full_name) values ('PRTTEST guest') returning id::text")).rows[0].id;
    await sql(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       values ($1, $4, $2, $3, '2029-06-14', '2029-06-15', 4000, 'confirmed')`, [hotel, guest, deluxe, `${CODE}-1`]);
    const b = await only({ kind: "occupancy", occFrom: 50, occTo: 100 });
    expect(on(b, deluxe, "2029-06-14").line).toBe(RULED);
    expect(on(b, deluxe, "2029-06-15").line).not.toContain("Pricing rule");
    expect(on(b, family, "2029-06-14").line).not.toContain("Pricing rule");
  });
  it("by days before arrival", async () => {
    const b = await only({ kind: "lead_time", daysFrom: 60, daysTo: null, change: -5 });
    expect(on(b, deluxe, "2029-07-31")).toMatchObject({ suggested: 3800 });
    expect(on(b, deluxe, "2029-07-30").line).not.toContain("Pricing rule");
  });
  it("last minute", async () => {
    const b = await only({ kind: "last_minute", daysTo: 1, change: -400, unit: "rupees" });
    expect(on(b, deluxe, BD)).toMatchObject({ suggested: 3600, line: 'Pricing rule "Test rule": -₹400 on your own rate ₹4,000; -10%', offer: null });
    expect(on(b, deluxe, "2029-06-02").suggested).toBe(3600);
    expect(on(b, deluxe, "2029-06-03").line).not.toContain("Pricing rule");
  });
  it("only the room types it names, inside its own floor and ceiling and the room type's", async () => {
    const b = await only({ kind: "month", months: [6, 7, 8], roomTypeIds: [family], change: 100, ceiling: 8000 });
    expect(on(b, family, "2029-06-20")).toMatchObject({ suggested: 8000 });
    expect(on(b, family, "2029-06-20").line).toContain("held at the rule's ceiling ₹8,000");
    expect(on(b, deluxe, "2029-06-20").line).not.toContain("Pricing rule");
    const all = await only({ kind: "month", months: [6], change: 100 });
    expect(on(all, deluxe, "2029-06-20")).toMatchObject({ suggested: 6000 });
  });
  it("⚠ never where the night has no rate", async () => {
    const b = await only({ kind: "weekday", weekdays: [0, 1, 2, 3, 4, 5, 6] });
    expect(b.nights.filter((n: any) => n.roomTypeId === loft)).toHaveLength(90);
    for (const n of b.nights.filter((x: any) => x.roomTypeId === loft)) {
      expect(n).toMatchObject({ current: null, suggested: null, line: null, why: "No rate on Rates for this night yet." });
    }
  });
});

describe("the order, when rules overlap", () => {
  it("the first that fits is used, and moving one changes which", async () => {
    const b = await only(
      { name: "June", kind: "month", months: [6], change: 10 },
      { name: "Friday", kind: "weekday", weekdays: [5], change: 30 });
    expect(on(b, deluxe, "2029-06-08")).toMatchObject({ suggested: 4400 });
    expect(on(b, deluxe, "2029-07-06")).toMatchObject({ suggested: 5200 });
    const [june, friday] = await rules();
    expect((await call(gm, "PUT", "/rules/order", { ids: [friday.id, june.id] })).status).toBe(200);
    expect(on(await suggestions(), deluxe, "2029-06-08").line).toContain('Pricing rule "Friday": +30%');
    /* A list that is not the whole of them moves nothing. */
    expect((await call(gm, "PUT", "/rules/order", { ids: [june.id] })).status).toBe(409);
    expect((await rules()).map((r) => r.name)).toEqual(["Friday", "June"]);
  });
  it("a rule changed or removed changes what it suggests", async () => {
    const [friday] = await rules();
    expect((await call(gm, "PUT", `/rules/${friday.id}`, { ...friday, change: 20 })).status).toBe(200);
    expect(on(await suggestions(), deluxe, "2029-06-08").suggested).toBe(4800);
    expect((await call(gm, "DELETE", `/rules/${friday.id}`)).status).toBe(200);
    expect(on(await suggestions(), deluxe, "2029-06-08").suggested).toBe(4400);
    expect((await call(gm, "PUT", `/rules/${friday.id}`, friday)).status).toBe(409);
  });
});

describe("a person approves, as before", () => {
  const NIGHT = "2029-06-08";
  it("⚠ a rule by itself changes no rate", async () => {
    await only({ kind: "weekday", weekdays: [5], change: 10, name: "Friday" });
    expect(on(await suggestions(), deluxe, NIGHT).suggested).toBe(4400);
    expect(await priceOn(deluxe, NIGHT)).toBe(4000);
    expect((await sql("select count(*)::int as n from rate_approvals where hotel_id = $1", [hotel])).rows[0].n).toBe(0);
  });
  it("⚠ approved, the record names the rule and it is not suggested again on top of itself", async () => {
    const r = await call(gm, "POST", "/approve", { roomTypeId: deluxe, night: NIGHT, rate: 4400, seen: 4000 });
    expect(r.status).toBe(200);
    expect(await priceOn(deluxe, NIGHT)).toBe(4400);
    const { rows } = await sql(
      "select rule_name, own_rate::float8 as own, suggested::float8 as s from rate_approvals where hotel_id = $1", [hotel]);
    expect(rows).toEqual([{ rule_name: "Friday", own: 4000, s: 4400 }]);
    const b = await suggestions();
    expect(on(b, deluxe, NIGHT)).toMatchObject({
      current: 4400, suggested: 4400, line: 'Pricing rule "Friday": +10% on your own rate ₹4,000; no change' });
    expect(b.history[0]).toMatchObject({ night: NIGHT, to: 4400, rule: "Friday" });
  });
  it("a rate typed on Rates since is the hotel's own again", async () => {
    await sql("select app.set_base_price($1::uuid, $2::uuid, $3::date, '2029-06-09', 5000, null, null)", [hotel, deluxe, NIGHT]);
    expect(on(await suggestions(), deluxe, NIGHT)).toMatchObject({ current: 5000, suggested: 5500 });
  });
  it("an approval no rule made is recorded as before, with neither", async () => {
    await call(gm, "PUT", "/rules/switch", { on: false });
    expect((await call(gm, "POST", "/approve", { roomTypeId: deluxe, night: "2029-06-11", rate: 3400, seen: 4000 })).status).toBe(200);
    const { rows } = await sql("select rule_name, own_rate from rate_approvals where hotel_id = $1 and night = '2029-06-11'", [hotel]);
    expect(rows).toEqual([{ rule_name: null, own_rate: null }]);
    expect((await suggestions()).history[0]).not.toHaveProperty("rule");
  });
});

describe("who", () => {
  it("⚠ a revenue manager changes none of it, and nothing moves", async () => {
    const [kept] = await rules();
    const good = { name: "Theirs", kind: "weekday", weekdays: [1], change: 5, unit: "percent" };
    for (const [method, path, body] of [
      ["PUT", "/rules/switch", { on: true }], ["POST", "/rules", good], ["PUT", `/rules/${kept.id}`, good],
      ["PUT", "/rules/order", { ids: [kept.id] }], ["DELETE", `/rules/${kept.id}`, undefined],
    ] as const) expect((await call(rm, method, path, body)).status, `${method} ${path}`).toBe(403);
    /* They read them, as they read the suggestions, and are told the change is not theirs. */
    expect((await call(rm, "GET", "/rules")).body).toMatchObject({ on: false, mayChange: false, rules: [kept] });
  });
  it("the database refuses them too, without the route", async () => {
    const pg = (await import("pg")).default;
    const db = new pg.Client({ connectionString: process.env["DATABASE_URL"]! });
    await db.connect();
    try {
      await db.query("begin");
      await db.query("select set_config('app.user_id', $1, true)", [rm]);
      await expect(db.query("insert into rate_rule_settings (hotel_id, is_on) values ($1, true)", [hotel]))
        .rejects.toThrow(/row-level security/);
    } finally { await db.end(); }
  });
  it("a rule that makes no sense is refused in words", async () => {
    const r = await call(gm, "POST", "/rules", { name: "Bad", kind: "season", dateFrom: "2029-06-10", dateTo: "2029-06-01", change: 5, unit: "percent" });
    expect(r).toMatchObject({ status: 409, body: { ok: false, reason: "The season's last night is before its first." } });
  });
});
