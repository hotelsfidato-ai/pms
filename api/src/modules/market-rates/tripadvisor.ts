import { withUser, type Client } from "../../db.ts";
import { CHECK_DAYS, CHECK_FROM } from "./sweep.ts";
import { rivalRates } from "./xotelo.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVAL PRICES FROM TRIPADVISOR, THE RUN (the owner, 9 December 2026)

   Beside the Google check, on the same timer and the same days (Mondays
   and Thursdays from 06:00, the property's clock): for each chosen rival
   with a TripAdvisor key, the next NIGHTS_AHEAD nights, one Xotelo answer
   per rival per night (xotelo.ts keeps the 2 s pace, the 10 s wait and the
   one retry). Its own switch, "Prices from TripAdvisor (free)", off until
   turned on. A hotel is marked run before it is asked, as the others.

   What is kept, one night at a time (all rivals of the night together):
   - each OTA's price per rival in market_rival_prices, way 'tripadvisor';
     a rival with no price that night (an empty or failed answer) is one
     'no_price' line - never a nought;
   - each rival's lowest of the night in market_rates (competitor = the
     rival's name, source 'TripAdvisor'), so Suggested rates and the Revenue
     outlook use it with no change to them.
   ══════════════════════════════════════════════════════════════════ */

export const NIGHTS_AHEAD = 14;

export type Rates = (key: string, checkIn: string, checkOut: string) => Promise<Array<{ site: string; price: number }>>;
type Run = <T>(fn: (client: Client) => Promise<T>) => Promise<T>;

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface TripAdvisorResult { hotels: number; asked: number; found: number; noPrice: number; kept: number }

export async function runTripAdvisor(
  run: Run = (fn) => withUser("", fn),
  rates: Rates = rivalRates,
  now: Date = new Date(),
): Promise<TripAdvisorResult> {
  const result: TripAdvisorResult = { hotels: 0, asked: 0, found: 0, noPrice: 0, kept: 0 };
  const { rows } = await run((client) => client.query<{
    hotel_id: string; code: string; today: string; rival_id: string; rival_name: string; tripadvisor_key: string;
  }>(
    `select hotel_id::text, code, today::text, rival_id::text, rival_name, tripadvisor_key
       from app.market_rivals_tripadvisor_begin($1::integer[], $2::time, $3::timestamptz)`,
    [CHECK_DAYS, CHECK_FROM, now]));

  const hotels = new Map<string, typeof rows>();
  for (const r of rows) hotels.set(r.hotel_id, [...(hotels.get(r.hotel_id) ?? []), r]);

  for (const [hotelId, rivals] of hotels) {
    result.hotels += 1;
    for (let i = 0; i < NIGHTS_AHEAD; i += 1) {
      const night = addDays(rivals[0]!.today, i);
      const lines: Array<{ rivalId: string; stayDate: string; site: string; status: string; price: number | null }> = [];
      const lowest: Array<{ competitor: string; price: number }> = [];
      for (const rival of rivals) {
        result.asked += 1;
        let seen: Array<{ site: string; price: number }> = [];
        try {
          seen = await rates(rival.tripadvisor_key, night, addDays(night, 1));
        } catch (error) {
          console.error("[market-rates] TripAdvisor did not answer for", rival.code, night,
            error instanceof Error ? error.message : error);
        }
        if (seen.length === 0) {
          result.noPrice += 1;
          lines.push({ rivalId: rival.rival_id, stayDate: night, site: "tripadvisor", status: "no_price", price: null });
          continue;
        }
        result.found += 1;
        for (const s of seen) lines.push({ rivalId: rival.rival_id, stayDate: night, site: s.site, status: "found", price: s.price });
        lowest.push({ competitor: rival.rival_name, price: Math.min(...seen.map((s) => s.price)) });
      }
      result.kept += await run(async (client) => {
        const kept = (await client.query<{ kept: number }>(
          "select app.market_rival_prices_record($1::uuid, 'tripadvisor', $2::jsonb) as kept",
          [hotelId, JSON.stringify(lines)])).rows[0]?.kept ?? 0;
        if (lowest.length > 0) {
          await client.query("select app.market_rates_record_tripadvisor($1::uuid, $2::date, $3::jsonb)",
            [hotelId, night, JSON.stringify(lowest)]);
        }
        return kept;
      });
    }
  }
  return result;
}
