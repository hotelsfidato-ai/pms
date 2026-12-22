/* ══════════════════════════════════════════════════════════════════
   THE SUGGESTED RATE — one room type, one night

   The owner's design source (AI_RMS_build_guide.pdf, 7 December):
   `calculate_rate_and_promo` (step 5) and `filter_rate_war_outliers`
   (step 9), ported to TypeScript with the guide's own weights. Pure: no
   query, no clock, no write. `suggestions.ts` gathers the figures and
   calls this; a test holds every number.

   Left out, each on purpose:
     · the parity alert - this PMS has no OTA price of its own to compare
     · comp_sold_out_ratio - rivals' prices record no sold-out hotels, so
       its lift is nil (the guide's 1 + 0.4 x 0, untouched)
     · the event lift where nobody typed one - a holiday's % uplift in
       Settings (D14-30 RM-1, 340) is the guide's event_uplift, 1 + % / 100;
       a holiday with the % blank, and every other day, is 1.0 (the guide's
       "no event"), and a holiday is named in the reason either way.
   ══════════════════════════════════════════════════════════════════ */

export const MAX_STEP = 0.15;
export const RATE_WAR_DROP = 0.22;

export interface EngineInput {
  /** Days from the property's own day to the night: 0 is tonight. */
  leadDays: number;
  /** 0 Sunday … 6 Saturday, the night's own weekday. */
  weekday: number;
  sellable: number;
  /** Rooms of this type already taken that night. */
  sold: number;
  /** Rooms of this type on the books for the same night last year, as they stood this many days out. */
  stlySold: number;
  /** The guide's base_rate. */
  base: number;
  /** The PMS rate for that night now. */
  current: number;
  floor: number;
  ceiling: number;
  /** Rivals' prices that count, already filtered. Empty: the comp part is left out. */
  comps: number[];
  eventUplift?: number;
}

export type Offer = "last-minute" | "early-bird" | "two-night-weekend" | null;

export interface EngineOutput {
  suggested: number;
  expectedPct: number;
  nowPct: number;
  pace: number;
  /** Null when no rival counted and the comp part was left out. */
  compMedian: number | null;
  offer: Offer;
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The guide's filter_rate_war_outliers: one rival dumping a room more than
    22% under the middle does not drag the suggestion down with it. */
export function filterRateWarOutliers(rates: number[], drop = RATE_WAR_DROP): number[] {
  const valid = rates.filter((r) => r > 0).sort((a, b) => a - b);
  if (valid.length < 3) return valid;
  const least = median(valid) * (1 - drop);
  const kept = valid.filter((r) => r >= least);
  return kept.length ? kept : valid;
}

/** The guide's calculate_rate_and_promo, figure for figure. */
export function suggestRate(i: EngineInput): EngineOutput {
  const uplift = i.eventUplift ?? 1;
  const sellable = Math.max(1, i.sellable);
  const nowOcc = i.sold / sellable;
  const pace = i.stlySold > 0 ? (i.sold + 1) / (i.stlySold + 1) : 1 + (nowOcc - 0.5);
  const left = Math.max(0, sellable - i.sold);
  const pickup = left * clamp(0.35 * pace * uplift, 0.05, 0.95);
  const expOcc = clamp((i.sold + pickup) / sellable, 0, 1);

  const comps = i.comps.filter((r) => r > 0);
  const compMedian = comps.length ? median(comps) : null;
  const comp = compMedian ?? i.base;

  const occAdj = 1 + (expOcc - 0.6) * 0.65;
  const target = (0.55 * comp + 0.45 * i.base * uplift) * occAdj;
  const smoothed = clamp(target, i.current * (1 - MAX_STEP), i.current * (1 + MAX_STEP));
  const suggested = Math.round(clamp(smoothed, i.floor, i.ceiling));

  /* The guide's three offers, as words only: nothing is applied. Python's
     weekday() 4 and 5 are Friday and Saturday. */
  const offer: Offer =
    i.leadDays <= 2 && expOcc < 0.55 ? "last-minute"
    : i.leadDays >= 25 && expOcc < 0.5 ? "early-bird"
    : (i.weekday === 5 || i.weekday === 6) && expOcc >= 0.75 && i.leadDays >= 5 ? "two-night-weekend"
    : null;

  return {
    suggested,
    expectedPct: Math.round(expOcc * 100),
    nowPct: Math.round(nowOcc * 100),
    pace: Math.round(pace * 100) / 100,
    compMedian: compMedian === null ? null : Math.round(compMedian),
    offer,
  };
}

export const OFFER_WORDS: Record<Exclude<Offer, null>, string> = {
  "last-minute": "A last-minute offer, 12% off (not applied)",
  "early-bird": "An early-bird offer, 10% off (not applied)",
  "two-night-weekend": "A two-night minimum this weekend (not applied)",
};

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** How far a suggestion is from the rate now: "+8%", "-5%" or "no change". */
export function changeWords(suggested: number, current: number): string {
  const change = Math.round(((suggested - current) / current) * 100);
  return change === 0 ? "no change" : `${change > 0 ? "+" : ""}${change}%`;
}

/** The suggestion in one plain line, as the brief writes it:
    "62% expected (now 40%, pace 1.3x last year); nearby middle ₹3,450; +8%". */
export function reasonLine(
  o: EngineOutput, current: number, hadLastYear: boolean, compNote: string | null, holiday: string | null,
  upliftPct: number | null = null,
): string {
  const pace = hadLastYear ? `pace ${o.pace}x last year` : "no bookings this far out last year";
  const comp = o.compMedian !== null ? `nearby middle ${rupees(o.compMedian)}` : (compNote ?? "no nearby prices, left out");
  const parts = [`${o.expectedPct}% expected (now ${o.nowPct}%, ${pace})`, comp];
  if (holiday) {
    parts.push(upliftPct != null
      ? `${holiday} that day, ${upliftPct.toLocaleString("en-IN")}% holiday uplift counted`
      : `${holiday} that day, not priced in`);
  }
  parts.push(changeWords(o.suggested, current));
  return parts.join("; ");
}
