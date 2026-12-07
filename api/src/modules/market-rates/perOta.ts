import { withUser, type Client } from "../../db.ts";
import { siteKey } from "./otas.ts";
import { CHECK_DAYS, CHECK_FROM, serpApiKey } from "./sweep.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVALS' PRICES PER OTA, FROM GOOGLE HOTELS (the owner's D7-5, way 1)

   For each chosen rival with a Google property token, SerpApi's property
   details (`engine=google_hotels`, `property_token`) for one night gives
   that hotel's price at each seller Google shows: MakeMyTrip, Booking.com,
   Agoda... Each seller's lowest price for the night is kept.

   The same rules as rivals' prices (sweep.ts): Mondays and Thursdays from
   06:00 on the property's clock, nothing without SERPAPI_KEY, a hotel
   marked checked before it is searched (a failed search waits for the next
   check day). Its own switch, "Google, per OTA", off until turned on.

   THE BUDGET. One paid search per rival per night: NIGHTS_AHEAD nights,
   twice a week, and never more than MONTHLY_SEARCHES a month per hotel,
   counted in the database BEFORE each search (app.market_rivals_google_take).
   4 rivals x 7 nights x about 9 check days is 252: four rivals fit; with
   more, the month's searches run out and the check stops until the 1st.
   ══════════════════════════════════════════════════════════════════ */

export const NIGHTS_AHEAD = 7;
export const MONTHLY_SEARCHES = 260;

/** One rival's Google property for one night, as SerpApi gives it. */
export type PropertySearch = (token: string, name: string, checkIn: string, checkOut: string, key: string) => Promise<unknown>;

type Run = <T>(fn: (client: Client) => Promise<T>) => Promise<T>;

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function serpApiProperty(token: string, name: string, checkIn: string, checkOut: string, key: string): Promise<unknown> {
  const url = new URL("https://serpapi.com/search.json");
  url.search = new URLSearchParams({
    engine: "google_hotels", property_token: token, q: name, check_in_date: checkIn, check_out_date: checkOut,
    adults: "2", gl: "in", hl: "en", currency: "INR", api_key: key,
  }).toString();
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  /* The key is in the address, so the address is never in a message. */
  if (!res.ok) throw new Error(`SerpApi answered ${res.status}`);
  return res.json();
}

interface Offer { source?: string; rate_per_night?: { extracted_lowest?: number } }

/** Each seller's lowest price in one property answer (`featured_prices` and
    `prices`), never a nought, never a seller with no name. */
export function pricesBySite(answer: unknown): Array<{ site: string; price: number }> {
  const a = (answer ?? {}) as { featured_prices?: Offer[]; prices?: Offer[] };
  const best = new Map<string, number>();
  for (const o of [...(a.featured_prices ?? []), ...(a.prices ?? [])]) {
    const price = o.rate_per_night?.extracted_lowest;
    if (!o.source?.trim() || typeof price !== "number" || !(price > 0)) continue;
    const site = siteKey(o.source);
    best.set(site, Math.min(price, best.get(site) ?? Infinity));
  }
  return [...best].map(([site, price]) => ({ site, price }));
}

export interface PerOtaResult { hotels: number; searches: number; kept: number; failed: number; overBudget: number }

export async function runPerOta(
  run: Run = (fn) => withUser("", fn),
  search: PropertySearch = serpApiProperty,
  now: Date = new Date(),
): Promise<PerOtaResult> {
  const result: PerOtaResult = { hotels: 0, searches: 0, kept: 0, failed: 0, overBudget: 0 };
  const key = serpApiKey();
  if (!key) return result;

  const { rows } = await run((client) => client.query<{
    hotel_id: string; code: string; today: string; rival_id: string; rival_name: string; google_token: string;
  }>(
    `select hotel_id::text, code, today::text, rival_id::text, rival_name, google_token
       from app.market_rivals_google_begin($1::integer[], $2::time, $3::timestamptz)`,
    [CHECK_DAYS, CHECK_FROM, now]));

  const hotels = new Map<string, typeof rows>();
  for (const r of rows) hotels.set(r.hotel_id, [...(hotels.get(r.hotel_id) ?? []), r]);

  for (const [hotelId, rivals] of hotels) {
    result.hotels += 1;
    hotel: for (const rival of rivals) {
      for (let i = 0; i < NIGHTS_AHEAD; i += 1) {
        const night = addDays(rival.today, i);
        const allowed = await run(async (client) => (await client.query<{ ok: boolean }>(
          "select app.market_rivals_google_take($1::uuid, $2::integer, $3::timestamptz) as ok",
          [hotelId, MONTHLY_SEARCHES, now])).rows[0]?.ok === true);
        if (!allowed) {
          result.overBudget += 1;
          console.error("[market-rates] this month's Google searches are used up for", rival.code);
          break hotel;
        }
        try {
          result.searches += 1;
          const seen = pricesBySite(await search(rival.google_token, rival.rival_name, night, addDays(night, 1), key));
          if (seen.length === 0) continue;
          const rowsIn = seen.map((s) => ({ rivalId: rival.rival_id, stayDate: night, site: s.site, status: "found", price: s.price }));
          result.kept += await run(async (client) => (await client.query<{ kept: number }>(
            "select app.market_rival_prices_record($1::uuid, 'google', $2::jsonb) as kept",
            [hotelId, JSON.stringify(rowsIn)])).rows[0]?.kept ?? 0);
        } catch (error) {
          result.failed += 1;
          console.error("[market-rates] could not check", rival.code, night,
            error instanceof Error ? error.message : error);
        }
      }
    }
  }
  return result;
}
