import type { Stay } from "@/data/repositories/types";

/* A DAY USE'S HOURS (the owner's D7-1, 301), in one line for the stay panel
   and the Rooms bar: "Booked 11:00–17:00 · stayed 5 h 40 min", or "· in since
   11:05" while in house. A booking with no hours (any before 301) is a dash. */

/** 340 -> "5 h 40 min"; 45 -> "45 min"; 360 -> "6 h". */
export function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Whole minutes between two ISO instants. */
export function minutesBetween(inAt: string, outAt: string): number {
  return Math.round((Date.parse(outAt) - Date.parse(inAt)) / 60_000);
}

const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(iso));

export function dayUseHours(d: NonNullable<Stay["dayUse"]>, timeZone: string): string {
  const booked = `Booked ${d.from && d.to ? `${d.from}–${d.to}` : "-"}`;
  if (d.inAt && d.outAt) return `${booked} · stayed ${minutesLabel(minutesBetween(d.inAt, d.outAt))}`;
  if (d.inAt) return `${booked} · in since ${clock(d.inAt, timeZone)}`;
  return booked;
}
