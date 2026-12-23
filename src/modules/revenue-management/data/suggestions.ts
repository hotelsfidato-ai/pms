import { api } from "@/lib/api";

/* Suggested rates and the one approve (D7-4) - the seam. The server works
   every figure out and decides who may; this only carries them. Every write
   here names its own address on the same line: `neverWritesARate.test.ts`
   refuses any other. */

export interface SuggestedNight {
  date: string; roomTypeId: string;
  /** The rate on Rates now; null when nothing is priced (a dash). */
  current: number | null;
  suggested: number | null;
  line: string | null;
  offer: string | null;
  /** Why there is no suggestion; null when there is one. */
  why: string | null;
}

export interface Suggestions {
  from: string; to: string;
  mayApprove: boolean;
  roomTypes: { id: string; name: string; floor: number | null; ceiling: number | null; follows: string | null }[];
  nights: SuggestedNight[];
  rivals: string[];
  compSet: string[];
  history: { at: string; by: string | null; night: string; roomType: string; from: number; to: number; suggested: number | null;
    /** The pricing rule that made the suggestion (D22D-4); absent when none did. */
    rule?: string;
    /** That rule had ended (D23D-2): the night went back to the hotel's own rate from before it. */
    back?: true }[];
}

const at = (code: string) => `/api/hotels/${encodeURIComponent(code)}`;

export const getSuggestions = (code: string) => api<Suggestions>(`${at(code)}/revenue/suggestions`);

export const setBounds = (code: string, roomTypeId: string, floor: number | null, ceiling: number | null) =>
  api<{ ok: true }>(`${at(code)}/revenue/bounds`, { method: "PUT", body: JSON.stringify({ roomTypeId, floor, ceiling }) });

export const setCompSet = (code: string, names: string[]) =>
  api<{ ok: true }>(`${at(code)}/revenue/comp-set`, { method: "PUT", body: JSON.stringify({ names }) });

/** `seen` is the rate the person was shown: the server refuses if it moved since. */
export const approveRate = (code: string, roomTypeId: string, night: string, rate: number, seen: number) =>
  api<{ ok: true; from: number; to: number }>(`${at(code)}/revenue/approve`, { method: "POST", body: JSON.stringify({ roomTypeId, night, rate, seen }) });

/** A run of nights in one room type in one go (the Rates calendar's "Approve
    these N" and "Set one price"): all or nothing, each night with the rate it
    takes and the rate the person saw. */
export const approveNights = (code: string, roomTypeId: string, nights: { night: string; rate: number; seen: number }[]) =>
  api<{ ok: true; approved: { night: string; from: number; to: number }[] }>(`${at(code)}/revenue/approve`, { method: "POST", body: JSON.stringify({ roomTypeId, nights }) });
