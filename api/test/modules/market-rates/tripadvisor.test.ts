import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { NIGHTS_AHEAD, runTripAdvisor, type Rates } from "../../../src/modules/market-rates/tripadvisor.ts";
import {
  GAP_MS, USER_AGENT, areaFrom, areaHotels, filterByName, kmBetween, pace, proposeFive, ratesIn, resetXotelo,
  rivalRates, type AreaHotel,
} from "../../../src/modules/market-rates/xotelo.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVAL PRICES FROM TRIPADVISOR, FREE (release 40, migration 311)

   NOTHING HERE REACHES XOTELO: `fetch` is stubbed for the whole file, and
   the answers are Xotelo's documented shape with made-up hotels.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "MKTA";
const NO_NET = () => { throw new Error("this test reached for the network"); };

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

/* Monday 5 October 2026, 06:30 in Akkalkot. */
const MONDAY_0630 = new Date("2026-10-05T01:00:00Z");

const LIST = [
  { name: "Hotel Home", key: "g999-d1", accommodation_type: "Hotel", review_summary: { rating: 4, count: 80 },
    geo: { latitude: 17.5, longitude: 76.2 } },
  { name: "Near Hotel", key: "g999-d2", accommodation_type: "Hotel", review_summary: { rating: 4.5, count: 10 },
    geo: { latitude: 17.51, longitude: 76.2 } },
  { name: "Far Hotel", key: "g999-d3", accommodation_type: "Hotel", review_summary: { rating: 3.5, count: 5 },
    geo: { latitude: 17.7, longitude: 76.2 } },
  { name: "Near Lodge", key: "g999-d4", accommodation_type: "Lodge", review_summary: { rating: 4, count: 3 },
    geo: { latitude: 17.5, longitude: 76.201 } },
  { name: "Low Rated Hotel", key: "g999-d5", accommodation_type: "Hotel", review_summary: { rating: 2.5, count: 3 },
    geo: { latitude: 17.5, longitude: 76.21 } },
  { name: "Gurudeva Dham", key: "g999-d6", accommodation_type: "Hotel", review_summary: { rating: 4.2, count: 9 },
    geo: { latitude: 17.52, longitude: 76.2 } },
  { name: "no key", accommodation_type: "Hotel" },
];
const listAnswer = (list: unknown[], total = list.length) =>
  new Response(JSON.stringify({ error: null, timestamp: 1, result: { total_count: total, limit: 100, offset: 0, list } }));

let hotelId: string;
let gmId: string;
let deskId: string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = async (r: Response | Promise<Response>): Promise<any> => (await r).json();

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function person(email: string, role: string): Promise<string> {
  const [row] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text as id`,
    [email, `${TAG} ${email.split("@")[0]}`, `test-uid-${email}`]);
  await sql("delete from staff_hotels where staff_id = $1", [row!.id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [row!.id, hotelId, role]);
  return row!.id as string;
}

const rival = async (name: string, key: string | null) =>
  (await sql("insert into market_rivals (hotel_id, name, tripadvisor_key) values ($1, $2, $3) returning id::text",
    [hotelId, name, key]))[0]!["id"] as string;

const switchOn = (on: boolean) => sql(
  `insert into market_rival_settings (hotel_id, tripadvisor_on) values ($1, $2)
   on conflict (hotel_id) do update set tripadvisor_on = $2, tripadvisor_last_run_on = null`, [hotelId, on]);

const cleanUp = async () => {
  await sql("delete from market_rivals where hotel_id = $1", [hotelId]);
  await sql("delete from market_rival_settings where hotel_id = $1", [hotelId]);
  await sql("delete from market_rates where hotel_id = $1 and stay_date between '2026-10-01' and '2026-10-31'", [hotelId]);
};

const realPace = { ...pace };

beforeAll(async () => {
  vi.stubGlobal("fetch", NO_NET);
  hotelId = (await sql("select id::text from hotels where code = '5EL'"))[0]!["id"];
  gmId = await person("mkta-gm@fidato.in", "gm");
  deskId = await person("mkta-desk@fidato.in", "front_desk");
});

beforeEach(async () => {
  vi.stubGlobal("fetch", NO_NET);
  pace.sleep = async () => {};
  pace.now = realPace.now;
  resetXotelo();
  await cleanUp();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  Object.assign(pace, realPace);
  await cleanUp();
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[gmId, deskId]]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [[gmId, deskId]]);
  await closePool();
});

describe("reading what Xotelo answers", () => {
  it("keeps only the g-number of a pasted link or code", () => {
    expect(areaFrom("https://www.tripadvisor.in/Hotels-g1010180-Solapur_Solapur_District_Maharashtra-Hotels.html")).toBe("g1010180");
    expect(areaFrom("https://www.tripadvisor.com/Hotel_Review-g1010180-d1545156-Reviews-Hotel_City_Park.html")).toBe("g1010180");
    expect(areaFrom(" g1010180 ")).toBe("g1010180");
    expect(areaFrom("1010180")).toBe("g1010180");
    expect(areaFrom("https://example.com/Hotels-g1010180-x.html")).toBeNull();
    expect(areaFrom("Solapur")).toBeNull();
  });

  it("keeps each OTA's price, lowercased like the other ways, and never a nought", () => {
    expect(ratesIn({ rates: [
      { code: "BookingCom", name: "Booking.com", rate: 2728 }, { code: "Agoda", name: "Agoda", rate: 2318 },
      { code: "Vio", name: "Vio", rate: 4375 }, { code: "Agoda", rate: 2200 }, { code: "Zero", rate: 0 },
      { code: "Text", rate: "12" }, { rate: 100 },
    ] })).toEqual([{ site: "booking", price: 2728 }, { site: "agoda", price: 2200 }, { site: "vio", price: 4375 }]);
    expect(ratesIn({ rates: [] })).toEqual([]);
    expect(ratesIn(null)).toEqual([]);
  });

  it("finds the area's hotels by any part of the name, those starting with it first", async () => {
    vi.stubGlobal("fetch", async () => listAnswer(LIST));
    const hotels = await areaHotels("g999");
    expect(hotels).toHaveLength(6);
    expect(filterByName(hotels, "hotel").map((h) => h.name).slice(0, 2)).toEqual(["Hotel Home", "Far Hotel"]);
    expect(filterByName(hotels, "near lod").map((h) => h.key)).toEqual(["g999-d4"]);
    expect(filterByName(hotels, "  ")).toEqual([]);
  });
});

describe("the pace: one request every 2 seconds, a plain name, 10 s, one retry", () => {
  it("spaces requests 2 s apart, sends only the key and dates, and names itself plainly", async () => {
    let clock = 1_000_000;
    const waits: number[] = [];
    pace.now = () => clock;
    pace.sleep = async (ms) => { waits.push(ms); clock += ms; };
    const seen: Array<{ url: string; agent: string | null; at: number; timeout: boolean }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.push({ url, agent: new Headers(init.headers).get("user-agent"), at: clock, timeout: init.signal instanceof AbortSignal });
      return new Response(JSON.stringify({ error: null, result: { rates: [{ code: "Agoda", rate: 2318 }] } }));
    });
    for (let i = 0; i < 3; i += 1) await rivalRates("g1010180-d1545156", "2026-12-12", "2026-12-13");
    expect(seen.map((s) => s.at - seen[0]!.at)).toEqual([0, GAP_MS, 2 * GAP_MS]);
    expect(seen.every((s) => s.agent === USER_AGENT && s.timeout)).toBe(true);
    const u = new URL(seen[0]!.url);
    expect(u.origin + u.pathname).toBe("https://data.xotelo.com/api/rates");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      hotel_key: "g1010180-d1545156", chk_in: "2026-12-12", chk_out: "2026-12-13", currency: "INR" });
  });

  it("asks again once after a failure, and never a third time", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => { n += 1; return new Response("busy", { status: 503 }); });
    await expect(rivalRates("g1-d2", "2026-12-12", "2026-12-13")).rejects.toThrow("503");
    expect(n).toBe(2);
  });

  it("reads an area's list page by page, and once a day", async () => {
    const offsets: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const offset = new URL(url).searchParams.get("offset")!;
      offsets.push(offset);
      return listAnswer(offset === "0" ? LIST.slice(0, 3) : LIST.slice(3), 150);
    });
    expect(await areaHotels("g999")).toHaveLength(6);
    expect(await areaHotels("g999")).toHaveLength(6);
    expect(offsets).toEqual(["0", "100"]);
  });
});

describe("Find my five", () => {
  const H = (key: string, kind: string, rating: number | null, lat: number): AreaHotel =>
    ({ key, name: key, kind, rating, reviews: 1, lat, lng: 76 });

  it("nearest first, same kind, rating within 0.5, never itself or one already chosen", () => {
    const me = H("me", "Hotel", 4, 17.5);
    const hotels = [me, H("a", "Hotel", 4.5, 17.52), H("b", "Hotel", 3.6, 17.51), H("c", "Lodge", 4, 17.5001),
      H("d", "Hotel", 4.6, 17.5002), H("e", "Hotel", null, 17.5003), H("f", "Hotel", 4, 17.6), H("g", "Hotel", 4, 17.53),
      H("h", "Hotel", 4.1, 17.54), H("i", "Hotel", 4.2, 17.55)];
    const five = proposeFive(hotels, me, new Set(["g"]), null);
    expect(five.map((h) => h.key)).toEqual(["b", "a", "h", "i", "f"]);
    expect(five[0]!.km).toBeCloseTo(kmBetween({ lat: 17.5, lng: 76 }, { lat: 17.51, lng: 76 }), 6);
    expect(five[0]!.km).toBeGreaterThan(1.1);
    expect(five[0]!.km).toBeLessThan(1.12);
  });

  it("a hotel with no rating of its own takes any rating; a known price must be within 40%", () => {
    const me = H("me", "Hotel", null, 17.5);
    const hotels = [me, H("a", "Hotel", 2, 17.51), H("b", "Hotel", 5, 17.52)];
    expect(proposeFive(hotels, me, new Set(), null).map((h) => h.key)).toEqual(["a", "b"]);
    const prices: Record<string, number> = { a: 1000, b: 3300 };
    expect(proposeFive(hotels, me, new Set(), 2500, (h) => prices[h.key] ?? null).map((h) => h.key)).toEqual(["b"]);
    expect(proposeFive(hotels, { ...me, lat: null }, new Set(), null)).toEqual([]);
  });
});

describe("the run", () => {
  const stand = (answer: (key: string, night: string) => Array<{ site: string; price: number }> | Error) => {
    const calls: string[] = [];
    const rates: Rates = async (key, checkIn) => {
      calls.push(`${key} ${checkIn}`);
      const a = answer(key, checkIn);
      if (a instanceof Error) throw a;
      return a;
    };
    return { calls, rates };
  };

  it("with its switch off, asks nothing", async () => {
    await rival("Near Hotel", "g999-d2");
    await switchOn(false);
    const { calls, rates } = stand(() => []);
    expect((await runTripAdvisor(undefined, rates, MONDAY_0630)).asked).toBe(0);
    expect(calls).toEqual([]);
  });

  it("asks each rival with a key for the next 14 nights, once a day; keeps prices, and 'no price' never as a nought", async () => {
    const near = await rival("Near Hotel", "g999-d2");
    const far = await rival("Far Hotel", "g999-d3");
    await rival("No Key Hotel", null);
    await switchOn(true);
    const { calls, rates } = stand((key, night) =>
      key === "g999-d3" ? (night === "2026-10-05" ? new Error("timeout") : [])
        : [{ site: "agoda", price: 2318 }, { site: "booking", price: 2728 }]);
    const result = await runTripAdvisor(undefined, rates, MONDAY_0630);
    expect(calls).toHaveLength(2 * NIGHTS_AHEAD);
    expect(NIGHTS_AHEAD).toBe(14);
    expect(result).toMatchObject({ hotels: 1, asked: 28, found: 14, noPrice: 14, kept: 42 });
    expect((await runTripAdvisor(undefined, rates, MONDAY_0630)).asked).toBe(0);

    const lines = await sql(
      `select rival_id::text, site, status, price::float8 as price from market_rival_prices
        where hotel_id = $1 and stay_date = '2026-10-05' and way = 'tripadvisor' order by rival_id, site`, [hotelId]);
    expect(lines).toEqual(expect.arrayContaining([
      { rival_id: near, site: "agoda", status: "found", price: 2318 },
      { rival_id: near, site: "booking", status: "found", price: 2728 },
      { rival_id: far, site: "tripadvisor", status: "no_price", price: null },
    ]));
    expect(lines).toHaveLength(3);
    const rates196 = await sql(
      `select competitor, lowest_price::float8 as price, source from market_rates
        where hotel_id = $1 and stay_date = '2026-10-05'`, [hotelId]);
    expect(rates196).toEqual([{ competitor: "Near Hotel", price: 2318, source: "TripAdvisor" }]);
  });

  it("does not hide the same day's Google batch from Suggested rates", async () => {
    await rival("Near Hotel", "g999-d2");
    await switchOn(true);
    await sql(`insert into market_rates (hotel_id, stay_date, competitor, lowest_price, source, fetched_at)
               values ($1, '2026-10-06', 'Google Seen Hotel', 3000, 'MakeMyTrip', now() - interval '1 minute')`, [hotelId]);
    const { rates } = stand(() => [{ site: "agoda", price: 2500 }]);
    await runTripAdvisor(undefined, rates, MONDAY_0630);
    const latest = await sql(
      `select competitor, source from market_rates m where m.hotel_id = $1 and m.stay_date = '2026-10-06'
          and m.fetched_at = (select max(x.fetched_at) from market_rates x where x.hotel_id = m.hotel_id and x.stay_date = m.stay_date)
        order by competitor`, [hotelId]);
    expect(latest).toEqual([
      { competitor: "Google Seen Hotel", source: "MakeMyTrip" }, { competitor: "Near Hotel", source: "TripAdvisor" }]);
  });

  it("the database keeps nothing for a hotel whose switch is off, and refuses a key that is not one", async () => {
    const id = await rival("Near Hotel", "g999-d2");
    await switchOn(false);
    expect((await sql(`select app.market_rival_prices_record($1, 'tripadvisor', $2::jsonb) as n`,
      [hotelId, JSON.stringify([{ rivalId: id, stayDate: "2026-10-05", site: "agoda", status: "found", price: 1 }])]))[0]!["n"]).toBe(0);
    expect((await sql(`select app.market_rates_record_tripadvisor($1, '2026-10-05', $2::jsonb) as n`,
      [hotelId, JSON.stringify([{ competitor: "Near Hotel", price: 1 }])]))[0]!["n"]).toBe(0);
    await expect(sql("update market_rivals set tripadvisor_key = 'Hotel_Review-g1' where id = $1", [id])).rejects.toThrow();
    await expect(sql("update market_rival_settings set tripadvisor_area = 'g1-d2' where hotel_id = $1", [hotelId])).rejects.toThrow();
  });
});

describe("setting it up: the area, this hotel, add by name, who may", () => {
  beforeEach(() => { vi.stubGlobal("fetch", async () => listAnswer(LIST)); });

  it("the GM pastes a link; only the g-number is kept; a wrong one is refused in words", async () => {
    const bad = await call(gmId, "PUT", "/market-rates/tripadvisor", { area: "Akkalkot" });
    expect(bad.status).toBe(400);
    expect((await body(bad)).error).toMatch(/TripAdvisor link/);
    expect((await call(gmId, "PUT", "/market-rates/tripadvisor",
      { area: "https://www.tripadvisor.in/Hotels-g999-Akkalkot-Hotels.html" })).status).toBe(200);
    const s = await body(call(gmId, "GET", "/market-rates/rivals"));
    expect(s).toMatchObject({ tripadvisorArea: "g999", tripadvisorSelf: null, tripadvisorOn: false });
  });

  it("lists the area's hotels by name, picks this hotel, and proposes five", async () => {
    expect((await call(gmId, "GET", "/market-rates/tripadvisor/hotels?q=near")).status).toBe(400);
    await call(gmId, "PUT", "/market-rates/tripadvisor", { area: "g999" });
    const found = await body(call(gmId, "GET", "/market-rates/tripadvisor/hotels?q=near"));
    expect(found.hotels.map((h: { name: string }) => h.name)).toEqual(["Near Hotel", "Near Lodge"]);
    expect((await call(gmId, "GET", "/market-rates/tripadvisor/five")).status).toBe(400);
    expect((await call(gmId, "PUT", "/market-rates/tripadvisor", { self: "g111-d1" })).status).toBe(400);
    expect((await call(gmId, "PUT", "/market-rates/tripadvisor", { self: "g999-d1" })).status).toBe(200);
    expect((await sql("select tripadvisor_self_lat as lat from market_rival_settings where hotel_id = $1", [hotelId]))[0])
      .toEqual({ lat: 17.5 });
    expect((await body(call(gmId, "GET", "/market-rates/rivals"))).tripadvisorSelfName).toBe("Hotel Home");
    await call(gmId, "POST", "/market-rates/rivals", { name: "Gurudeva Dham", tripadvisorKey: "g999-d6" });
    const five = await body(call(gmId, "GET", "/market-rates/tripadvisor/five"));
    expect(five.five.map((h: { key: string }) => h.key)).toEqual(["g999-d2", "g999-d3"]);
    expect(five.self).toEqual({ name: "Hotel Home", kind: "Hotel", rating: 4 });
  });

  it("adds a rival by its TripAdvisor key once; switches the third way; reception may not", async () => {
    expect((await call(gmId, "POST", "/market-rates/rivals", { name: "Near Hotel", tripadvisorKey: "g999-d2" })).status).toBe(201);
    const twice = await call(gmId, "POST", "/market-rates/rivals", { name: "Near Hotel", tripadvisorKey: "g999-d2" });
    expect(twice.status).toBe(409);
    expect((await call(gmId, "POST", "/market-rates/rivals", { name: "X", tripadvisorKey: "nonsense" })).status).toBe(400);
    const other = await rival("Far Hotel", "g999-d3");
    expect((await call(gmId, "PUT", `/market-rates/rivals/${other}`, { name: "Far Hotel", tripadvisorKey: "g999-d2" })).status).toBe(409);
    await sql("delete from market_rivals where id = $1", [other]);
    expect((await call(gmId, "PUT", "/market-rates/rivals/switches", { tripadvisorOn: "yes" })).status).toBe(400);
    expect((await call(gmId, "PUT", "/market-rates/rivals/switches", { tripadvisorOn: true })).status).toBe(200);
    const s = await body(call(gmId, "GET", "/market-rates/rivals"));
    expect(s.tripadvisorOn).toBe(true);
    expect(s.googleOn).toBe(false);
    expect(s.rivals).toEqual([expect.objectContaining({ name: "Near Hotel", tripadvisorKey: "g999-d2" })]);
    expect((await call(deskId, "PUT", "/market-rates/tripadvisor", { area: "g999" })).status).toBe(403);
    /* Reception may see the set-up's screens (room_config, view), but the
       list is the people who manage the hotel's: as the rivals' own GET. */
    expect((await call(deskId, "GET", "/market-rates/tripadvisor/hotels?q=near")).status).toBe(404);
    expect((await call(deskId, "PUT", "/market-rates/rivals/switches", { tripadvisorOn: false })).status).toBe(403);
  });

  it("shows your own base room's rate beside each night", async () => {
    const night = await body(call(gmId, "GET", "/market-rates/per-ota?from=2026-10-05&to=2026-10-06"));
    expect(Object.keys(night.ownRates)).toEqual(["2026-10-05", "2026-10-06"]);
  });
});
