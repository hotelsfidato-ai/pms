import { fetchOr, write } from "./http";

/* ══════════════════════════════════════════════════════════════════
   MY SHIFT (the owner, 4 December): what only GET /:code/my-shift answers
   (api/src/routes/myShift.ts). The drawers, the day and tonight's audit are
   read on the page from the Night audit's and the house's own reads.
   ══════════════════════════════════════════════════════════════════ */

export interface ShiftNote {
  id: string;
  body: string;
  by: string | null;
  /** "04 Dec, 07:35", the hotel's clock. */
  at: string;
  done: boolean;
  doneBy: string | null;
  doneAt: string | null;
}

export interface MyShift {
  businessDate: string;
  staffId: string;
  /** This person's shift at this hotel, HH:MM; null when none is set (294). */
  shift: { starts: string; ends: string } | null;
  /** Floats handed to this person by name, not yet taken up by a drawer. */
  waiting: { amount: number; from: string | null; at: string }[];
  /** Each restaurant outlet's day: closed or not. Never added to the desk's cash. */
  tills: { outlet: string; closed: boolean; orders: number }[];
  /** Open notes first, then those done in the last 24 hours. */
  notes: ShiftNote[];
}

export const getMyShift = (code: string) => fetchOr<MyShift | null>(`/api/hotels/${code}/my-shift`, null);

export const addShiftNote = (code: string, body: string) =>
  write<{ id: string }>(`/api/hotels/${code}/my-shift/notes`, { body });

export const markShiftNoteDone = (code: string, id: string) =>
  write(`/api/hotels/${code}/my-shift/notes/${id}/done`, {});
