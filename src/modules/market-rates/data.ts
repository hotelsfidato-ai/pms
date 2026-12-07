import { api } from "@/lib/api";

/* Rivals' prices (D27-270) - the seam. The server decides who may: the
   prices, the people who see prices; the switch, the owner, an
   administrator or the GM. */

export interface Rival { name: string; price: number; source: string | null }
export interface CheckedNight { date: string; checkedAt: string; hotels: Rival[] }

/** Each night's latest check between two dates. A night nobody checked is
    simply absent: the reader shows a dash. */
export const getNearby = (code: string, from: string, to: string) =>
  api<{ nights: CheckedNight[] }>(
    `/api/hotels/${encodeURIComponent(code)}/market-rates?from=${from}&to=${to}`);

export interface RivalsSwitch {
  isOn: boolean;
  /** Whether the server has SERPAPI_KEY. Never the key. */
  keySet: boolean;
  lastRunOn: string | null;
  changedBy: string | null;
  changedAt: string | null;
}

export const getRivalsSwitch = (hotel: string) =>
  api<RivalsSwitch>(`/api/hotels/${hotel}/market-rates/switch`);

export const setRivalsSwitch = (hotel: string, isOn: boolean) =>
  api<{ ok: true }>(`/api/hotels/${hotel}/market-rates/switch`, {
    method: "PUT", body: JSON.stringify({ isOn }),
  });

/** The lowest, the middle (the median, to the rupee) and how many. Null
    for a night nobody checked: a dash, never a nought. */
export function nearbySummary(night: CheckedNight | undefined) {
  const prices = (night?.hotels ?? []).map((h) => h.price).sort((a, b) => a - b);
  if (!night || prices.length === 0) return null;
  const mid = Math.floor(prices.length / 2);
  const middle = prices.length % 2 ? prices[mid]! : Math.round((prices[mid - 1]! + prices[mid]!) / 2);
  return { lowest: prices[0]!, middle, count: prices.length, checkedAt: night.checkedAt };
}

/* ── Rivals' prices per OTA (D7-5) ─────────────────────────────────
   The chosen rivals and the two switches (the people who set the hotel
   up), and each night's lines per rival and site (the people who see
   prices). The five OTAs' names are the server's (api/.../otas.ts). */

export const OTA_LABELS = {
  makemytrip: "MakeMyTrip", goibibo: "Goibibo", booking: "Booking.com", agoda: "Agoda", expedia: "Expedia",
} as const;
export type Ota = keyof typeof OTA_LABELS;
export const OTA_KEYS = Object.keys(OTA_LABELS) as Ota[];

export interface ChosenRival { id: string; name: string; googleToken: string | null; links: Partial<Record<Ota, string>> }
export interface RivalsSetup {
  googleOn: boolean;
  sitesOn: boolean;
  /** Whether the server has SERPAPI_KEY / OTA_READER_KEY. Never the keys. */
  googleKeySet: boolean;
  readerKeySet: boolean;
  googleLastRunOn: string | null;
  googleSearchesThisMonth: number;
  googleMonthlySearches: number;
  rivals: ChosenRival[];
}
export type RivalInput = Omit<ChosenRival, "id">;

const rivalsPath = (hotel: string) => `/api/hotels/${encodeURIComponent(hotel)}/market-rates/rivals`;

export const getRivals = (hotel: string) => api<RivalsSetup>(rivalsPath(hotel));
export const setRivalSwitches = (hotel: string, body: { googleOn?: boolean; sitesOn?: boolean }) =>
  api<{ ok: true }>(`${rivalsPath(hotel)}/switches`, { method: "PUT", body: JSON.stringify(body) });
export const addRival = (hotel: string, rival: RivalInput) =>
  api<{ id: string }>(rivalsPath(hotel), { method: "POST", body: JSON.stringify(rival) });
export const saveRival = (hotel: string, id: string, rival: RivalInput) =>
  api<{ ok: true }>(`${rivalsPath(hotel)}/${id}`, { method: "PUT", body: JSON.stringify(rival) });
export const removeRival = (hotel: string, id: string) =>
  api<{ ok: true }>(`${rivalsPath(hotel)}/${id}`, { method: "DELETE" });

export interface SiteLine {
  /** One of the five OTAs, or a seller Google names ("Trip.com"). */
  site: string;
  way: "google" | "site";
  status: "found" | "blocked" | "not_allowed" | "unreadable";
  price: number | null;
  checkedAt: string;
}
export interface RivalNight { id: string; name: string; sites: SiteLine[] }

export const getPerOta = (hotel: string, from: string, to: string) =>
  api<{ nights: Array<{ date: string; rivals: RivalNight[] }> }>(
    `/api/hotels/${encodeURIComponent(hotel)}/market-rates/per-ota?from=${from}&to=${to}`);
