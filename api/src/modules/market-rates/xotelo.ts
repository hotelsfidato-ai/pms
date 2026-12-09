/* ══════════════════════════════════════════════════════════════════
   XOTELO: TRIPADVISOR'S PRICES, FREE (the owner, 9 December 2026, release 40)

   https://xotelo.com - a free answer, based on TripAdvisor, with no key
   and no account. Two of its addresses are used, and nothing else:

     /api/list?location_key=g...        an area's hotels: name, key, kind,
                                        rating, reviews, position
     /api/rates?hotel_key=g...-d...     one hotel, one stay: each OTA's
               &chk_in&chk_out&currency=INR      price ("BookingCom", "Agoda"...)

   NEVER /api/search (it needs a RapidAPI account). Nothing is sent but an
   area or hotel key and two dates: a plain name, "FidatoPMS/1.0", no
   person's details. One request every 2 seconds at most, across the whole
   server; 10 seconds each; a failed one is asked again once, never more.
   Xotelo publishes no terms (read 9 December 2026: no rate limit, no
   commercial clause, "Free Hotel Prices API"), so the pace is ours.
   ══════════════════════════════════════════════════════════════════ */

const BASE = "https://data.xotelo.com/api";
export const GAP_MS = 2_000;
export const USER_AGENT = "FidatoPMS/1.0";

/** The clock and the wait, replaceable by the tests. */
export const pace = {
  now: (): number => Date.now(),
  sleep: (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)),
};

/* The next free moment. A caller reserves its slot BEFORE it waits, so two
   callers at once are still 2 s apart. */
let nextAt = 0;

async function ask(path: "list" | "rates", params: Record<string, string>): Promise<unknown> {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 0; ; attempt += 1) {
    const now = pace.now();
    const at = Math.max(nextAt, now);
    nextAt = at + GAP_MS;
    if (at > now) await pace.sleep(at - now);
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Xotelo answered ${res.status}`);
      const body = (await res.json()) as { error?: unknown; result?: unknown };
      if (body.error) throw new Error("Xotelo answered with an error");
      return body.result;
    } catch (error) {
      if (attempt >= 1) throw error;
    }
  }
}

/* ── Keys ──────────────────────────────────────────────────────── */

export const isAreaKey = (s: string) => /^g[0-9]{1,12}$/.test(s);
export const isHotelKey = (s: string) => /^g[0-9]{1,12}-d[0-9]{1,12}$/.test(s);

/** The area's g-number from what a person pasted: a TripAdvisor link to the
    town or to a hotel in it, "g1010180", or just "1010180". Null otherwise. */
export function areaFrom(input: string): string | null {
  const s = input.trim();
  const bare = /^g?([0-9]{1,12})$/i.exec(s);
  if (bare) return `g${bare[1]}`;
  const inLink = /[-/]g([0-9]{1,12})(?=[-.])/.exec(s);
  return inLink && /tripadvisor\./i.test(s) ? `g${inLink[1]}` : null;
}

/* ── An area's hotels, cached a day ────────────────────────────── */

export interface AreaHotel {
  key: string;
  name: string;
  /** TripAdvisor's accommodation type: "Hotel", "Small Hotel", "Lodge"... */
  kind: string | null;
  rating: number | null;
  reviews: number | null;
  lat: number | null;
  lng: number | null;
}

interface ListItem {
  key?: string; name?: string; accommodation_type?: string;
  review_summary?: { rating?: number; count?: number };
  geo?: { latitude?: number; longitude?: number };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function areaHotelsIn(result: unknown): AreaHotel[] {
  const list = ((result as { list?: ListItem[] } | null)?.list) ?? [];
  return list.flatMap((h) => (h.key && isHotelKey(h.key) && h.name?.trim()
    ? [{
        key: h.key, name: h.name.trim(), kind: h.accommodation_type?.trim() || null,
        /* A hotel nobody has reviewed comes with rating 0: that is no rating. */
        rating: (num(h.review_summary?.rating) ?? 0) > 0 ? num(h.review_summary?.rating) : null,
        reviews: num(h.review_summary?.count),
        lat: num(h.geo?.latitude), lng: num(h.geo?.longitude),
      }]
    : []));
}

export const DAY_MS = 86_400_000;
/** Up to 5 pages of 100: a town's hotels, never a whole country. */
const PAGES = 5;
/* The promise is kept, not only the answer, so a person typing while the
   first read is under way does not start a second one. A failed read is
   forgotten at once. */
const cache = new Map<string, { at: number; hotels: Promise<AreaHotel[]> }>();

export function areaHotels(area: string): Promise<AreaHotel[]> {
  const kept = cache.get(area);
  if (kept && pace.now() - kept.at < DAY_MS) return kept.hotels;
  const hotels = readArea(area);
  cache.set(area, { at: pace.now(), hotels });
  hotels.catch(() => { if (cache.get(area)?.hotels === hotels) cache.delete(area); });
  return hotels;
}

async function readArea(area: string): Promise<AreaHotel[]> {
  const hotels: AreaHotel[] = [];
  for (let page = 0; page < PAGES; page += 1) {
    const result = await ask("list", { location_key: area, offset: String(page * 100), limit: "100" });
    hotels.push(...areaHotelsIn(result));
    const total = num((result as { total_count?: unknown } | null)?.total_count) ?? 0;
    if ((page + 1) * 100 >= total) break;
  }
  return hotels;
}

/** For the tests: forget the cache and the pace. */
export function resetXotelo(): void {
  cache.clear();
  nextAt = 0;
}

/** The area's hotels whose name holds every word typed, best first: those
    that start with it, then the rest, A to Z. At most `limit`. */
export function filterByName(hotels: AreaHotel[], typed: string, limit = 20): AreaHotel[] {
  const words = typed.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length === 0) return [];
  const first = words[0]!;
  return hotels
    .filter((h) => { const n = h.name.toLowerCase(); return words.every((w) => n.includes(w)); })
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(first)) - Number(!b.name.toLowerCase().startsWith(first))
      || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/* ── One rival, one night ──────────────────────────────────────── */

interface RateItem { code?: string; name?: string; rate?: number }

/** Each OTA's price in one answer, lowercased like the other ways' sites
    ("BookingCom" is booking, "Agoda" agoda, "Vio" vio). Never a nought. */
export function ratesIn(result: unknown): Array<{ site: string; price: number }> {
  const rates = ((result as { rates?: RateItem[] } | null)?.rates) ?? [];
  const best = new Map<string, number>();
  for (const r of rates) {
    const site = siteOf(r.code ?? r.name ?? "");
    if (!site || typeof r.rate !== "number" || !(r.rate > 0)) continue;
    best.set(site, Math.min(r.rate, best.get(site) ?? Infinity));
  }
  return [...best].map(([site, price]) => ({ site, price }));
}

function siteOf(code: string): string {
  const flat = code.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (flat.startsWith("bookingcom")) return "booking";
  return flat.slice(0, 80);
}

export async function rivalRates(key: string, checkIn: string, checkOut: string) {
  return ratesIn(await ask("rates", { hotel_key: key, chk_in: checkIn, chk_out: checkOut, currency: "INR" }));
}

/* ── Find my five ──────────────────────────────────────────────── */

/** Kilometres between two points, the haversine formula (earth 6371 km). */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export interface Proposal extends AreaHotel { km: number }

/** The five nearest hotels of the same kind as this one, with a rating within
    0.5 of its own when it has one, and - where a price is known for both -
    a price within 40% of this hotel's base rate. Never this hotel, never one
    already chosen. `priceOf` answers a known price for a hotel, or null. */
export function proposeFive(
  hotels: AreaHotel[],
  self: AreaHotel,
  chosen: ReadonlySet<string>,
  ownRate: number | null,
  priceOf: (h: AreaHotel) => number | null = () => null,
): Proposal[] {
  if (self.lat === null || self.lng === null) return [];
  const here = { lat: self.lat, lng: self.lng };
  return hotels
    .filter((h) => h.key !== self.key && !chosen.has(h.key) && h.kind === self.kind && h.lat !== null && h.lng !== null)
    .filter((h) => self.rating === null || (h.rating !== null && Math.abs(h.rating - self.rating) <= 0.5 + 1e-9))
    .filter((h) => {
      const p = ownRate === null ? null : priceOf(h);
      return p === null || ownRate === null || Math.abs(p - ownRate) <= ownRate * 0.4;
    })
    .map((h) => ({ ...h, km: kmBetween(here, { lat: h.lat!, lng: h.lng! }) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 5);
}
