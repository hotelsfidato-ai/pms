import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { withSession } from "../../../src/auth.ts";
import { roomNightsDue } from "../../../src/modules/night-audit/index.ts";

/* ══════════════════════════════════════════════════════════════════
   THE OWNER'S D27-223 AND D27-225 (1 October)

   D27-223: the desk's early check-in and late check-out fees are part of the
   room. They are posted with their own source ('early_checkin',
   'late_checkout'), so the bill's sections put them under Room; the Bill
   tab and the printed bill (app.stay_bill, 175) both carry it.

   D27-225: a day-use stay (out the day it comes) is charged its day rate with
   GST at check-in, through the night audit's own code, like a first night;
   the run never charges it. Complimentary: nothing. No GST rule: checked in,
   nothing posted.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const CODE = "FFD";
const TODAY = "2026-08-26";
let hotelId = "";

const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: {
      "x-dev-staff-id": "dev-owner",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function booking(reference: string, to: string, rate = 2000, comp = false) {
  return (await sql<{ id: string }>(
    `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                               agreed_rate, status, is_complimentary)
     values ($1, $2, (select id from guests where full_name = 'Fees guest' limit 1),
             (select id from room_types where hotel_id = $1 and code = 'STD'),
             $3::date, $4::date, $5, 'confirmed', $6)
     returning id::text`, [hotelId, reference, TODAY, to, rate, comp]))[0]!.id;
}

const checkIn = (id: string, roomNumber: string, more: object = {}) =>
  call(`/stays/${id}/check-in`, "POST", { roomNumber, adults: 1, idSkipReason: "Test", ...more });

const lines = (id: string) => sql<{
  category: string; description: string; amount: string; tax: string; source: string | null;
}>(
  `select fp.category, fp.description, fp.amount::text, fp.tax_amount::text as tax,
          fp.source_type as source
     from folio_postings fp
    where fp.reservation_id = $1 and fp.reverses_id is null
    order by fp.id`, [id]);

const RULE = `insert into tax_rules (hotel_id, kind, over_amount, rate, note)
              values ($1, 'room', 0, 5, 'Test')`;

beforeAll(async () => {
  const owner = (await sql<{ id: string }>(
    "select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1,'Fees Test','Nowhere')::text as id",
      [CODE])).rows[0]!.id;
    await db.query(
      `update hotels set business_date = date '2026-08-25', check_in_time = '00:00',
                         check_out_time = '23:59', early_checkin_charge = 500,
                         late_checkout_charge = 400
        where id = $1`, [hotelId]);
    await db.query("select app.bulk_create_rooms($1,'STD',1::smallint,101,108)", [hotelId]);
    await db.query(RULE, [hotelId]);
    await db.query("insert into guests (full_name) values ('Fees guest')");
    await db.query(
      `insert into night_audit_runs (hotel_id, business_date, status, completed_at)
       values ($1, date '2026-08-25', 'completed', now())`, [hotelId]);
  } finally { await db.end(); }
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("alter table folio_postings disable trigger folio_postings_append_only");
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("alter table night_audit_runs disable trigger user");
    await db.query("delete from folio_postings where hotel_id = $1", [hotelId]);
    await db.query("delete from folios where hotel_id = $1", [hotelId]);
    await db.query("delete from hotels where id = $1", [hotelId]);
    await db.query("alter table night_audit_runs enable trigger user");
    await db.query("alter table hotels enable trigger hotels_no_delete");
    await db.query("alter table folio_postings enable trigger folio_postings_append_only");
  } finally { await db.end(); }
  await closePool();
});

describe("D27-223 · the room's own fees are the room's on the bill", () => {
  let stay = "";

  it("posts an early check-in fee with its own source, and both bills carry it", async () => {
    stay = await booking(`${CODE}-EARLY`, "2026-08-28");
    /* Rooms from 23:59: any hour of the test is early. */
    await sql("update hotels set check_in_time = '23:59' where id = $1", [hotelId]);
    try {
      const res = await checkIn(stay, "101", { earlyReason: "Off the night train" });
      expect(res.status, await res.clone().text()).toBe(200);
    } finally {
      await sql("update hotels set check_in_time = '00:00' where id = $1", [hotelId]);
    }
    expect((await lines(stay)).filter((l) => l.category === "misc")).toEqual([
      expect.objectContaining({ description: "Early check-in", amount: "500.00", source: "early_checkin" }),
    ]);
    const tab = (await (await call(`/stays/${stay}/postings`)).json()) as
      Array<{ description: string; source?: string | null }>;
    expect(tab.find((l) => l.description === "Early check-in")?.source).toBe("early_checkin");
    const bill = (await (await call(`/stays/${stay}/bill`)).json()) as
      { lines: Array<{ description: string; source?: string | null }> };
    expect(bill.lines.find((l) => l.description === "Early check-in")?.source).toBe("early_checkin");
  });

  /* The late check-out fee's own source ('late_checkout') is proved where
     a departure can be late: a stay checked in on the business date leaves
     early (D27-314 (2)) - lateDeparture.test.ts. */
});

describe("D27-225 · a day-use stay is charged its day at check-in", () => {
  it("posts the day rate with its GST, in the room's words", async () => {
    const id = await booking(`${CODE}-DAY`, TODAY, 1800);
    const res = await checkIn(id, "102");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await lines(id)).toEqual([expect.objectContaining({
      category: "room", description: "Room 102 · day use", amount: "1800.00", tax: "90.00",
      source: "check_in",
    })]);
  });

  it("posts nothing for a complimentary day use", async () => {
    const id = await booking(`${CODE}-DAYCOMP`, TODAY, 0, true);
    expect((await checkIn(id, "103")).status).toBe(200);
    expect(await lines(id)).toEqual([]);
  });

  let noRule = "";
  it("with no GST rule for rooms, checks the guest in and posts nothing", async () => {
    noRule = await booking(`${CODE}-DAYNORULE`, TODAY);
    await sql("delete from tax_rules where hotel_id = $1 and kind = 'room'", [hotelId]);
    try {
      const res = await checkIn(noRule, "104");
      expect(res.status, await res.clone().text()).toBe(200);
    } finally { await sql(RULE, [hotelId]); }
    expect(await lines(noRule)).toEqual([]);
  });

  it("is never the night audit's: the run's read leaves a day use out", async () => {
    const due = await withSession("dev-owner", (client) => roomNightsDue(client, hotelId, TODAY));
    expect(due.map((d) => d.reservation_id)).not.toContain(noRule);
  });
});

/* THE OWNER'S D27-227, D27-229 (1 October): New booking makes a day use; its
   price is typed on every booking - never the night's tariff, never a zero -
   and a day use can be amended, keeping its price. */
const book = async (lines: object[], hours: object = { expectedArrival: "11:00", expectedDeparture: "17:00" }) => {
  const [d] = await sql<{ source: string; type: string }>(
    `select app.walk_in_source()::text as source,
            (select id::text from room_types where hotel_id = $1 and code = 'STD') as type`,
    [hotelId]);
  return call("/bookings", "POST", {
    guestName: "Day use guest", checkIn: "2026-08-27", checkOut: "2026-08-27",
    bookingSourceId: d!.source, ...hours,
    lines: lines.map((l) => ({ roomTypeId: d!.type, mealPlan: "EP", adults: 1, rooms: 1, ...l })),
  });
};
const reasonOf = async (res: Response) => ((await res.json()) as { reason: string }).reason;
const dayUseOn = (on: boolean) => sql("update hotels set day_use_on = $2 where id = $1", [hotelId, on]);

/* THE OWNER'S D7-1 (7 December, 301): day use is the hotel's option, off
   unless switched on, and booked from an hour to an hour. Refused by the
   server, not only hidden on the screen. */
describe("D7-1 · day use is the hotel's option, booked with its hours", () => {
  it("is refused while the hotel has not switched it on", async () => {
    await dayUseOn(false);
    const res = await book([{ agreedRate: 1500 }]);
    expect(res.status).toBe(409);
    expect(await reasonOf(res)).toBe("Day use is off at this hotel. Settings > Front desk switches it on.");
  });

  it("is refused without both hours, or with the second not after the first", async () => {
    await dayUseOn(true);
    for (const [hours, reason] of [
      [{}, "A day use is booked from an hour to an hour: give both."],
      [{ expectedArrival: "11:00" }, "A day use is booked from an hour to an hour: give both."],
      [{ expectedArrival: "17:00", expectedDeparture: "11:00" }, "A day use ends after it starts: 11:00 is not after 17:00."],
      [{ expectedArrival: "11:00", expectedDeparture: "11:00" }, "A day use ends after it starts: 11:00 is not after 11:00."],
      [{ expectedArrival: "9:00", expectedDeparture: "17:00" }, "An hour is written 24-hour, like 11:00 or 17:30."],
    ] as const) {
      const res = await book([{ agreedRate: 1500 }], hours);
      expect(res.status, JSON.stringify(hours)).toBe(409);
      expect(await reasonOf(res)).toBe(reason);
    }
  });

  it("keeps its hours, and the database holds the order too", async () => {
    const res = await book([{ agreedRate: 1500 }], { expectedArrival: "10:30", expectedDeparture: "16:00" });
    expect(res.status, await res.clone().text()).toBe(200);
    const id = ((await res.json()) as { bookings: Array<{ id: string }> }).bookings[0]!.id;
    const [r] = await sql<{ f: string; t: string }>(
      "select expected_arrival::text as f, expected_departure::text as t from reservations where id = $1", [id]);
    expect(r).toEqual({ f: "10:30:00", t: "16:00:00" });
    await expect(sql("update reservations set expected_departure = '09:00' where id = $1", [id]))
      .rejects.toThrow(/reservations_day_use_hours/);
  });

  it("the switch is saved on Settings > Front desk and read with the hotel", async () => {
    expect((await call("/desk-settings", "PATCH", { dayUseOn: false })).status).toBe(200);
    expect((await sql<{ on: boolean }>("select day_use_on as on from hotels where id = $1", [hotelId]))[0]!.on).toBe(false);
    expect((await call("/desk-settings", "PATCH", { dayUseOn: "yes" })).status).toBe(409);
    expect((await call("/desk-settings", "PATCH", { dayUseOn: true })).status).toBe(200);
    const hotels = (await (await app.request("/api/hotels", { headers: { "x-dev-staff-id": "dev-owner" } })).json()) as
      { hotels: Array<{ code: string; deskRules: { dayUseOn: boolean } }> };
    expect(hotels.hotels.find((h) => h.code === CODE)?.deskRules.dayUseOn).toBe(true);
  });
});

describe("D7-1 · a day use's hours on the stay, and the Day use report", () => {
  let id = "";
  it("shows the booked hours, then the real in and out", async () => {
    await dayUseOn(true);
    const res = await book([{ agreedRate: 1200 }], { expectedArrival: "11:00", expectedDeparture: "17:00" });
    expect(res.status, await res.clone().text()).toBe(200);
    id = ((await res.json()) as { bookings: Array<{ id: string }> }).bookings[0]!.id;
    const before = (await (await call(`/stays/${id}`)).json()) as { dayUse: unknown };
    expect(before.dayUse).toEqual({ from: "11:00", to: "17:00", inAt: null, outAt: null });
    /* The trail's check-in at 11:05 and check-out at 16:45 (UTC), as the
       desk's routes write them. */
    await sql(
      `insert into audit_log (hotel_id, table_name, row_id, action, before, after, at)
       values ($1, 'reservations', $2, 'update', '{"status":"confirmed"}', '{"status":"checked_in"}', '2026-08-27T11:05:00Z'),
              ($1, 'reservations', $2, 'update', '{"status":"checked_in"}', '{"status":"checked_out"}', '2026-08-27T16:45:00Z')`,
      [hotelId, id]);
    const after = (await (await call(`/stays/${id}`)).json()) as { dayUse: unknown };
    expect(after.dayUse).toEqual({
      from: "11:00", to: "17:00", inAt: "2026-08-27T11:05:00Z", outAt: "2026-08-27T16:45:00Z" });
  });

  it("an ordinary stay carries no hours", async () => {
    const night = await booking(`${CODE}-NIGHT`, "2026-08-28");
    expect(((await (await call(`/stays/${night}`)).json()) as { dayUse?: unknown }).dayUse).toBeUndefined();
  });

  it("the report: every day use, its hours stayed and its price, with the totals", async () => {
    const res = await call("/reports/day-use?from=2026-08-27&asOn=2026-08-27");
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = (await res.json()) as { sections: Array<{ rows: Array<{ kind: string; cells: Record<string, unknown> }> }> };
    const rows = doc.sections[0]!.rows;
    const mine = rows.find((r) => r.kind === "row" && r.cells["in"] === "2026-08-27T11:05:00Z")!;
    expect(mine.cells).toMatchObject({
      day: "2026-08-27", guest: "Day use guest", booked: "11:00–17:00",
      out: "2026-08-27T16:45:00Z", hours: 5.67, amount: 1200 });
    /* The totals add what is on the rows; a day use not yet in has no hours. */
    const plain = rows.filter((r) => r.kind === "row");
    const total = rows.find((r) => r.kind === "total")!;
    expect(total.cells["guest"]).toBe(`${plain.length} day ${plain.length === 1 ? "use" : "uses"}`);
    expect(total.cells["hours"]).toBe(5.67);
    expect(total.cells["amount"]).toBe(plain.reduce((s, r) => s + Number(r.cells["amount"] ?? 0), 0));
  });
});

describe("D27-227 · a day use from New booking", () => {
  beforeAll(() => dayUseOn(true));

  it("is refused with no typed price - never the night's tariff - and with a zero", async () => {
    for (const line of [{}, { agreedRate: 0 }]) {
      const res = await book([line]);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { reason: string }).reason).toBe("Type the day-use price.");
    }
  });

  let dayUse = "";
  it("is saved as a day use at the typed price", async () => {
    const res = await book([{ agreedRate: 1500 }]);
    expect(res.status, await res.clone().text()).toBe(200);
    dayUse = ((await res.json()) as { bookings: Array<{ id: string }> }).bookings[0]!.id;
    const [r] = await sql<{ day_use: boolean; rate: string }>(
      "select is_day_use as day_use, agreed_rate::text as rate from reservations where id = $1", [dayUse]);
    expect(r).toEqual({ day_use: true, rate: "1500.00" });
  });

  /* RES-14 (the owner's D27-239): who made each booking. created_by was
     never written. */
  it("records who made it", async () => {
    const [r] = await sql<{ by: string | null; owner: string }>(
      `select created_by::text as by,
              (select id::text from staff where email = 'owner@fidato.in') as owner
         from reservations where id = $1`, [dayUse]);
    expect(r!.by).toBe(r!.owner);
  });

  it("can be amended, and keeps its price; it does not turn into nights", async () => {
    const res = await call(`/stays/${dayUse}`, "PATCH", { adults: 2 });
    expect(res.status, await res.clone().text()).toBe(200);
    const [r] = await sql<{ adults: number; ci: string; co: string; rate: string }>(
      `select adults, check_in::text as ci, check_out::text as co, agreed_rate::text as rate
         from reservations where id = $1`, [dayUse]);
    expect(r).toEqual({ adults: 2, ci: "2026-08-27", co: "2026-08-27", rate: "1500.00" });
    const nights = await call(`/stays/${dayUse}`, "PATCH", { checkOut: "2026-08-28" });
    expect(nights.status).toBe(409);
    expect(((await nights.json()) as { reason: string }).reason)
      .toBe("A day use stays a day use: its price is the day's. To stay the night, book the nights.");
  });
});

/* DU-1 (the owner's D14-30): a day use checked in at or after its booked From
   is never an early check-in - no reason asked, no fee - whatever hour the
   hotel's rooms are ready. Before its From, or with no From, the hotel's rule. */
describe("DU-1 · a day use at or after its booked From is not early", () => {
  it("checks in without a reason and posts no early fee; the screen's read says the same", async () => {
    /* Rooms from 23:59: any hour of the test is early by the hotel's clock. */
    await sql("update hotels set check_in_time = '23:59' where id = $1", [hotelId]);
    try {
      const noFrom = await booking(`${CODE}-DU1-NOFROM`, TODAY, 1800);
      const refused = await checkIn(noFrom, "105");
      expect(refused.status).toBe(409);
      expect(await reasonOf(refused)).toMatch(/^Rooms are ready from 23:59/);

      const id = await booking(`${CODE}-DU1`, TODAY, 1800);
      /* Booked from 00:00 on its day, which has begun. */
      await sql("update reservations set expected_arrival = '00:00' where id = $1", [id]);
      const res = await checkIn(id, "106");
      expect(res.status, await res.clone().text()).toBe(200);
      expect((await lines(id)).filter((l) => l.source === "early_checkin")).toEqual([]);
      const [r] = await sql<{ at: string | null }>("select early_checkin_at::text as at from reservations where id = $1", [id]);
      expect(r!.at).toBeNull();

      const asked = async (q: string) =>
        ((await (await call(`/early-arrival${q}`)).json()) as { isEarly: boolean }).isEarly;
      expect(await asked("")).toBe(true);
      expect(await asked("?from=00:00")).toBe(false);
      expect(await asked("?from=99:99")).toBe(true);
    } finally {
      await sql("update hotels set check_in_time = '00:00' where id = $1", [hotelId]);
    }
  });
});
