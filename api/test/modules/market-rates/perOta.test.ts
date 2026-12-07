import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { MONTHLY_SEARCHES, NIGHTS_AHEAD, pricesBySite, runPerOta, serpApiProperty, type PropertySearch }
  from "../../../src/modules/market-rates/perOta.ts";
import { OTAS } from "../../../src/modules/market-rates/otas.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVALS' PRICES PER OTA (the owner's D7-5)

   Way 1: Google Hotels' sellers per chosen rival (SerpApi property details).
   Way 2: the OTA reader's door. The chosen rivals and the two switches.

   NOTHING HERE REACHES SERPAPI OR AN OTA: `fetch` is stubbed for the whole
   file; the Google check is handed a stand-in search; the saved answer is
   serpapi-property-sample.json (SerpApi's documented shape, made-up values).
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "MKTO";
const KEY = "reader-key-for-tests-only";
const SAMPLE = JSON.parse(readFileSync(new URL("./serpapi-property-sample.json", import.meta.url), "utf8"));

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

let hotelId: string;
let otherHotelId: string;
let otherCode: string;
let gmId: string;
let deskId: string;
let housekeepingId: string;

/* Monday 5 October 2026, 06:30 in Akkalkot. */
const MONDAY_0630 = new Date("2026-10-05T01:00:00Z");

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const door = (code: string, method = "GET", body?: unknown, key: string | null = KEY) =>
  app.request(`/api/ota-reader/${code}`, {
    method, headers: { "content-type": "application/json", ...(key ? { "x-ota-reader-key": key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function person(email: string, hotel: string, role: string): Promise<string> {
  const [row] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text as id`,
    [email, `${TAG} ${email.split("@")[0]}`, `test-uid-${email}`]);
  await sql("delete from staff_hotels where staff_id = $1", [row!.id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [row!.id, hotel, role]);
  return row!.id as string;
}

const rival = async (hotel: string, name: string, token: string | null, links: Record<string, string> = {}) =>
  (await sql("insert into market_rivals (hotel_id, name, google_token, links) values ($1, $2, $3, $4) returning id::text",
    [hotel, name, token, JSON.stringify(links)]))[0]!["id"] as string;

const switches = (hotel: string, google: boolean, sites: boolean) => sql(
  `insert into market_rival_settings (hotel_id, google_on, sites_on) values ($1, $2, $3)
   on conflict (hotel_id) do update set google_on = $2, sites_on = $3, google_last_run_on = null,
     google_month = null, google_searches = 0`, [hotel, google, sites]);

beforeAll(async () => {
  vi.stubGlobal("fetch", () => { throw new Error("this test reached for the network"); });
  hotelId = (await sql("select id::text from hotels where code = '5EL'"))[0]!["id"];
  const other = (await sql("select id::text, code from hotels where code <> '5EL' order by code limit 1"))[0]!;
  otherHotelId = other["id"]; otherCode = other["code"];
  gmId = await person("mkto-gm@fidato.in", hotelId, "gm");
  deskId = await person("mkto-desk@fidato.in", hotelId, "front_desk");
  housekeepingId = await person("mkto-hk@fidato.in", hotelId, "housekeeping");
});

beforeEach(async () => {
  delete process.env["SERPAPI_KEY"];
  delete process.env["OTA_READER_KEY"];
  await sql("delete from market_rivals");
  await sql("delete from market_rival_settings");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  delete process.env["SERPAPI_KEY"];
  delete process.env["OTA_READER_KEY"];
  await sql("delete from market_rivals");
  await sql("delete from market_rival_settings");
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[gmId, deskId, housekeepingId]]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [[gmId, deskId, housekeepingId]]);
  await closePool();
});

describe("Google's sellers, from a saved answer", () => {
  it("keeps each seller's lowest night, by OTA, and nothing without a name or a price", () => {
    const seen = Object.fromEntries(pricesBySite(SAMPLE).map((s) => [s.site, s.price]));
    expect(seen).toEqual({
      makemytrip: 2350, booking: 2600, agoda: 2520, goibibo: 2400, expedia: 2700,
      "Trip.com": 2480, "Swami Samarth Residency": 2300,
    });
    expect(pricesBySite(null)).toEqual([]);
    expect(pricesBySite({ error: "x" })).toEqual([]);
  });

  it("asks SerpApi for one property, one night, two adults, in rupees", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: URL | string) => {
      urls.push(String(url));
      return new Response(JSON.stringify(SAMPLE), { status: 200 });
    });
    try {
      await serpApiProperty("ChcItoken", "Swami Samarth Residency", "2026-10-05", "2026-10-06", "test-key-not-real");
    } finally {
      vi.stubGlobal("fetch", () => { throw new Error("this test reached for the network"); });
    }
    expect(Object.fromEntries(new URL(urls[0]!).searchParams)).toEqual({
      engine: "google_hotels", property_token: "ChcItoken", q: "Swami Samarth Residency",
      check_in_date: "2026-10-05", check_out_date: "2026-10-06", adults: "2",
      gl: "in", hl: "en", currency: "INR", api_key: "test-key-not-real",
    });
  });
});

describe("the Google check per OTA: its own switch, the key, and the month's searches", () => {
  const asked = () => {
    const calls: Array<{ token: string; checkIn: string }> = [];
    const search: PropertySearch = async (token, _name, checkIn) => { calls.push({ token, checkIn }); return SAMPLE; };
    return { calls, search };
  };

  it("asks nothing without the key, or without its switch", async () => {
    await rival(hotelId, "Swami Samarth Residency", "tok-1");
    await switches(hotelId, true, false);
    const { calls, search } = asked();
    expect((await runPerOta(undefined, search, MONDAY_0630)).hotels).toBe(0);
    process.env["SERPAPI_KEY"] = "test-key-not-real";
    await switches(hotelId, false, true);
    expect((await runPerOta(undefined, search, MONDAY_0630)).hotels).toBe(0);
    expect(calls).toEqual([]);
  });

  it("searches each rival with a Google property, NIGHTS_AHEAD nights, once a day, and keeps each seller", async () => {
    process.env["SERPAPI_KEY"] = "test-key-not-real";
    const r1 = await rival(hotelId, "Swami Samarth Residency", "tok-1");
    await rival(hotelId, "No Google Here", null, { booking: "https://www.booking.com/hotel/in/x.html" });
    await switches(hotelId, true, false);
    const { calls, search } = asked();
    const result = await runPerOta(undefined, search, MONDAY_0630);
    await runPerOta(undefined, search, MONDAY_0630);
    expect(calls).toHaveLength(NIGHTS_AHEAD);
    expect(calls.every((c) => c.token === "tok-1")).toBe(true);
    expect(result.kept).toBe(NIGHTS_AHEAD * 7);
    const night = await sql(
      `select site, way, status, price::float8 as price from market_rival_prices
        where rival_id = $1 and stay_date = '2026-10-05' and site in ('booking', 'agoda') order by site`, [r1]);
    expect(night).toEqual([
      { site: "agoda", way: "google", status: "found", price: 2520 },
      { site: "booking", way: "google", status: "found", price: 2600 },
    ]);
    expect((await sql("select google_searches from market_rival_settings"))[0]!["google_searches"]).toBe(NIGHTS_AHEAD);
  });

  it("stops at the month's searches, counted before each search", async () => {
    process.env["SERPAPI_KEY"] = "test-key-not-real";
    await rival(hotelId, "Swami Samarth Residency", "tok-1");
    await switches(hotelId, true, false);
    await sql("update market_rival_settings set google_month = '2026-10-01', google_searches = $1", [MONTHLY_SEARCHES - 2]);
    const { calls, search } = asked();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runPerOta(undefined, search, MONDAY_0630);
    log.mockRestore();
    expect(calls).toHaveLength(2);
    expect(result.overBudget).toBe(1);
    expect((await sql("select google_searches from market_rival_settings"))[0]!["google_searches"]).toBe(MONTHLY_SEARCHES);
    /* A new month starts again from nothing. */
    await sql("update market_rival_settings set google_month = '2026-09-01', google_last_run_on = null");
    await runPerOta(undefined, search, MONDAY_0630);
    expect(calls).toHaveLength(2 + NIGHTS_AHEAD);
  });
});

describe("the OTA reader's door: its key, and one hotel's own rivals", () => {
  it("is shut without a key on the server, and refuses a wrong or missing key", async () => {
    expect((await door("5EL")).status).toBe(503);
    process.env["OTA_READER_KEY"] = KEY;
    expect((await door("5EL", "GET", undefined, null)).status).toBe(401);
    expect((await door("5EL", "GET", undefined, "wrong")).status).toBe(401);
    expect((await door("5EL", "POST", { results: [] }, "wrong")).status).toBe(401);
  });

  it("answers nothing for a hotel whose reading is off", async () => {
    process.env["OTA_READER_KEY"] = KEY;
    await rival(hotelId, "Rival", null, { agoda: "https://www.agoda.com/r/hotel/akkalkot-in.html" });
    expect((await door("5EL")).status).toBe(404);
    await switches(hotelId, true, false);
    expect((await door("5EL")).status).toBe(404);
  });

  it("hands out the hotel's own rivals' links and nights, and keeps only its own rivals' lines", async () => {
    process.env["OTA_READER_KEY"] = KEY;
    const mine = await rival(hotelId, "Rival", null, { agoda: "https://www.agoda.com/r/hotel/akkalkot-in.html" });
    await rival(hotelId, "Google Only", "tok");
    const theirs = await rival(otherHotelId, "Not Yours", null, { agoda: "https://www.agoda.com/n/hotel/x.html" });
    await switches(hotelId, false, true);
    await switches(otherHotelId, false, true);

    const work = (await (await door("5EL")).json()) as {
      today: string; nights: string[]; rivals: Array<{ id: string; links: Record<string, string> }>; hotelId?: string };
    expect(work.rivals.map((r) => r.id)).toEqual([mine]);
    expect(work.nights).toHaveLength(7);
    expect(work.nights[0]).toBe(work.today);
    expect(work.hotelId).toBeUndefined();

    const night = work.nights[0]!;
    const res = await door("5EL", "POST", { results: [
      { rivalId: mine, stayDate: night, ota: "agoda", status: "found", price: 3100 },
      { rivalId: mine, stayDate: night, ota: "booking", status: "blocked" },
      { rivalId: theirs, stayDate: night, ota: "agoda", status: "found", price: 1 },
    ] });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ kept: 2 });
    expect(await sql("select count(*)::int as n from market_rival_prices where rival_id = $1", [theirs]))
      .toEqual([{ n: 0 }]);

    /* The day so far comes back with the next ask: the daily cap survives a restart. */
    const again = (await (await door("5EL")).json()) as { sites: Record<string, { readToday: number; blockedToday: boolean }> };
    expect(again.sites).toEqual({
      agoda: { readToday: 1, blockedToday: false },
      booking: { readToday: 1, blockedToday: true },
    });
    /* Another hotel's code with the same key reads only that hotel's own. */
    const other = (await (await door(otherCode)).json()) as { rivals: Array<{ id: string }> };
    expect(other.rivals.map((r) => r.id)).toEqual([theirs]);
  });

  it("refuses a post with any line that is not plain: no guessed price", async () => {
    process.env["OTA_READER_KEY"] = KEY;
    const mine = await rival(hotelId, "Rival", null, { agoda: "https://www.agoda.com/r/hotel/akkalkot-in.html" });
    await switches(hotelId, false, true);
    const bad = [
      { rivalId: mine, stayDate: "2026-10-05", ota: "agoda", status: "found" },
      { rivalId: mine, stayDate: "2026-10-05", ota: "agoda", status: "found", price: 0 },
      { rivalId: mine, stayDate: "2026-10-05", ota: "agoda", status: "unreadable", price: 2000 },
      { rivalId: mine, stayDate: "2026-10-05", ota: "trivago", status: "blocked" },
      { rivalId: mine, stayDate: "5 Oct", ota: "agoda", status: "blocked" },
      { rivalId: "x", stayDate: "2026-10-05", ota: "agoda", status: "blocked" },
      { rivalId: mine, stayDate: "2026-10-05", ota: "agoda", status: "guessed", price: 2000 },
    ];
    for (const line of bad) expect((await door("5EL", "POST", { results: [line] })).status, JSON.stringify(line)).toBe(400);
    expect(await sql("select count(*)::int as n from market_rival_prices")).toEqual([{ n: 0 }]);
  });
});

describe("the chosen rivals, the switches, and what was seen: who may", () => {
  it("the GM chooses a rival; a link off the OTA's own site is refused", async () => {
    const bad = await call(gmId, "POST", "/market-rates/rivals",
      { name: "Rival", links: { booking: "https://evil.example/hotel/in/x.html" } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/Booking\.com link/);
    expect((await call(gmId, "POST", "/market-rates/rivals", { name: "Rival", links: { trivago: "https://x" } })).status).toBe(400);
    const ok = await call(gmId, "POST", "/market-rates/rivals",
      { name: "  Rival  ", googleToken: "tok", links: { booking: "https://www.booking.com/hotel/in/x.html", agoda: "" } });
    expect(ok.status, await ok.clone().text()).toBe(201);
    const list = (await (await call(gmId, "GET", "/market-rates/rivals")).json()) as Record<string, unknown>;
    expect(list).toMatchObject({
      googleOn: false, sitesOn: false, googleKeySet: false, readerKeySet: false,
      googleMonthlySearches: MONTHLY_SEARCHES,
      rivals: [{ name: "Rival", googleToken: "tok", links: { booking: "https://www.booking.com/hotel/in/x.html" } }],
    });
  });

  it("the switches are separate, and reception may not touch them or the list", async () => {
    expect((await call(gmId, "PUT", "/market-rates/rivals/switches", { sitesOn: true })).status).toBe(200);
    expect(await sql("select google_on, sites_on from market_rival_settings")).toEqual([{ google_on: false, sites_on: true }]);
    expect((await call(gmId, "PUT", "/market-rates/rivals/switches", { googleOn: true })).status).toBe(200);
    expect(await sql("select google_on, sites_on from market_rival_settings")).toEqual([{ google_on: true, sites_on: true }]);
    expect((await call(deskId, "PUT", "/market-rates/rivals/switches", { googleOn: false })).status).toBe(403);
    expect((await call(deskId, "POST", "/market-rates/rivals", { name: "Rival" })).status).toBe(403);
  });

  it("each night shows each rival's latest line per site and way; housekeeping is refused", async () => {
    const r = await rival(hotelId, "Rival", "tok", { agoda: "https://www.agoda.com/r/hotel/akkalkot-in.html" });
    await switches(hotelId, true, true);
    await sql(`select app.market_rival_prices_record($1, 'site', $2::jsonb)`, [hotelId, JSON.stringify([
      { rivalId: r, stayDate: "2026-10-05", site: "agoda", status: "unreadable" }])]);
    await sql(`select app.market_rival_prices_record($1, 'site', $2::jsonb)`, [hotelId, JSON.stringify([
      { rivalId: r, stayDate: "2026-10-05", site: "agoda", status: "blocked" }])]);
    await sql(`select app.market_rival_prices_record($1, 'google', $2::jsonb)`, [hotelId, JSON.stringify([
      { rivalId: r, stayDate: "2026-10-05", site: "agoda", status: "found", price: 2500 }])]);
    const res = await call(gmId, "GET", "/market-rates/per-ota?from=2026-10-05&to=2026-10-06");
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()) as { nights: Array<{ date: string; rivals: Array<{ name: string; sites: Array<Record<string, unknown>> }> }> };
    expect(body.nights).toHaveLength(1);
    expect(body.nights[0]!.rivals[0]!.sites.map(({ checkedAt: _c, ...s }) => s)).toEqual([
      { site: "agoda", way: "google", status: "found", price: 2500 },
      { site: "agoda", way: "site", status: "blocked", price: null },
    ]);
    expect((await call(housekeepingId, "GET", "/market-rates/per-ota?from=2026-10-05&to=2026-10-06")).status).toBe(403);
  });

  it("removing a rival takes what was seen for it", async () => {
    const r = await rival(hotelId, "Rival", "tok");
    await switches(hotelId, true, false);
    await sql(`select app.market_rival_prices_record($1, 'google', $2::jsonb)`, [hotelId, JSON.stringify([
      { rivalId: r, stayDate: "2026-10-05", site: "agoda", status: "found", price: 2500 }])]);
    expect((await call(deskId, "DELETE", `/market-rates/rivals/${r}`)).status).toBe(403);
    expect((await call(gmId, "DELETE", `/market-rates/rivals/${r}`)).status).toBe(200);
    expect(await sql("select count(*)::int as n from market_rival_prices")).toEqual([{ n: 0 }]);
  });
});

describe("the OTA reader keeps the same five sites as the server", () => {
  it("holds the two lists equal", async () => {
    const { READERS } = await import("../../../../services/ota-rates/readers.mjs" as string) as {
      READERS: Record<string, { label: string; hosts: string[] }> };
    expect(Object.fromEntries(Object.entries(READERS).map(([k, r]) => [k, { label: r.label, hosts: r.hosts }])))
      .toEqual(OTAS);
  });
});
