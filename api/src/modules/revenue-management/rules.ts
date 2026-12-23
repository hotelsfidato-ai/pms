import type { Client } from "../../db.ts";

/* ══════════════════════════════════════════════════════════════════
   PRICING RULES (the owner's D22D-4, migration 349)

   A hotel's own rules, off until it switches them on. A rule changes the
   hotel's OWN rate for a night - it never makes one, so a night with no
   rate has no suggestion - and a person approves it as any other.

   WHERE RULES OVERLAP, THE FIRST IN THE HOTEL'S ORDER THAT FITS IS THE ONE
   USED; they never add up. One night, one rule, and the line names it.

   HELD TWICE: first by the rule's own floor and ceiling, then by the room
   type's (303), which nothing goes past.

   WHEN A RULE NO LONGER APPLIES (D23D-2), a night approved from it is
   suggested back to the hotel's own rate, the one the approval recorded,
   and a person approves that too (`suggestions.ts`; the line is here).

   Pure but for `rulesOf`, which reads. Nothing here writes.
   ══════════════════════════════════════════════════════════════════ */

export const RULE_KINDS = ["month", "weekday", "season", "occupancy", "lead_time", "last_minute"] as const;

export interface RateRule {
  id: string; name: string;
  kind: (typeof RULE_KINDS)[number];
  months: number[] | null;
  weekdays: number[] | null;
  dateFrom: string | null; dateTo: string | null;
  occFrom: number | null; occTo: number | null;
  daysFrom: number | null; daysTo: number | null;
  /** Null: every room type with its own rate. */
  roomTypeIds: string[] | null;
  /** Up, or down with a minus. */
  change: number; unit: "percent" | "rupees";
  floor: number | null; ceiling: number | null;
}

export interface RuleNight {
  date: string; roomTypeId: string;
  /** 0 Sunday … 6 Saturday, and days from the hotel's business date. */
  weekday: number; leadDays: number;
  /** Whole % of the room type sold that night; null when it has none to sell. */
  occPct: number | null;
}

function fits(r: RateRule, n: RuleNight): boolean {
  if (r.roomTypeIds && !r.roomTypeIds.includes(n.roomTypeId)) return false;
  switch (r.kind) {
    case "month": return r.months!.includes(Number(n.date.slice(5, 7)));
    case "weekday": return r.weekdays!.includes(n.weekday);
    case "season": return n.date >= r.dateFrom! && n.date <= r.dateTo!;
    case "occupancy": return n.occPct !== null && n.occPct >= r.occFrom! && n.occPct <= r.occTo!;
    case "lead_time": return n.leadDays >= r.daysFrom! && (r.daysTo === null || n.leadDays <= r.daysTo);
    case "last_minute":
      return n.leadDays <= r.daysTo! && (r.occTo === null || (n.occPct !== null && n.occPct <= r.occTo));
  }
}

/** The rule for a night: the first in the hotel's order that fits, or none. */
export const ruleFor = (rules: RateRule[], n: RuleNight): RateRule | null => rules.find((r) => fits(r, n)) ?? null;

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** The rule's figure for a night, and the line that says which rule made it. */
export function ruleRate(r: RateRule, own: number, type: { name: string; floor: number; ceiling: number }) {
  const sign = r.change > 0 ? "+" : "-";
  const by = Math.abs(r.change);
  const plain = Math.round(own + (r.unit === "percent" ? (own * r.change) / 100 : r.change));

  let suggested = plain;
  let held = "";
  for (const h of [{ whose: "the rule", floor: r.floor, ceiling: r.ceiling }, { whose: type.name, floor: type.floor, ceiling: type.ceiling }]) {
    if (h.ceiling !== null && suggested > h.ceiling) { suggested = h.ceiling; held = `, held at ${h.whose}'s ceiling ${rupees(h.ceiling)}`; }
    if (h.floor !== null && suggested < h.floor) { suggested = h.floor; held = `, held at ${h.whose}'s floor ${rupees(h.floor)}`; }
  }
  return {
    suggested,
    line: `Pricing rule "${r.name}": ${sign}${r.unit === "percent" ? `${by.toLocaleString("en-IN")}%` : rupees(by)} on your own rate ${rupees(own)}${held}`,
  };
}

/** The line that names the rule that ended, on a night going back to the hotel's own rate. */
export const endedLine = (name: string, own: number) =>
  `Pricing rule "${name}" no longer applies: back to your own rate ${rupees(own)}`;

/** The columns as the API carries a rule (`ruleRoutes.ts` reads them too). */
export const RULE_COLUMNS = `
  id::text, name, kind, months, weekdays, date_from::text as "dateFrom", date_to::text as "dateTo",
  occ_from as "occFrom", occ_to as "occTo", days_from as "daysFrom", days_to as "daysTo",
  room_type_ids::text[] as "roomTypeIds", change::float8 as change, unit,
  floor_rate::float8 as floor, ceiling_rate::float8 as ceiling`;

export const rulesAreOn = async (client: Client, hotelId: string): Promise<boolean> =>
  (await client.query<{ on: boolean }>(
    `select is_on as "on" from rate_rule_settings where hotel_id = $1`, [hotelId])).rows[0]?.on === true;

/** Every rule the hotel keeps, in its order, switched on or not. */
export const allRules = async (client: Client, hotelId: string): Promise<RateRule[]> =>
  (await client.query<RateRule>(
    `select ${RULE_COLUMNS} from rate_rules where hotel_id = $1 order by position, id`, [hotelId])).rows;

/** The rules at work, or null while the switch is off: on with none left is not off,
    for a night the last one raised still goes back. */
export const rulesOf = async (client: Client, hotelId: string): Promise<RateRule[] | null> =>
  (await rulesAreOn(client, hotelId)) ? allRules(client, hotelId) : null;
