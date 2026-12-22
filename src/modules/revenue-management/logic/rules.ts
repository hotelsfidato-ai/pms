import { dateShort, money } from "@/lib/format";
import type { PricingRule } from "@/modules/revenue-management/data/rules";

/* A pricing rule in words, for its row. No figure is worked out here. */

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const list = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "";
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function whenWords(r: PricingRule): string {
  switch (r.kind) {
    case "month": return `Nights in ${list((r.months ?? []).map((m) => MONTHS[m - 1]!))}`;
    case "weekday": return `${list((r.weekdays ?? []).map((d) => WEEKDAYS[d]!))} nights`;
    case "season": return `${dateShort(r.dateFrom)} to ${dateShort(r.dateTo)}`;
    case "occupancy": return `When ${r.occFrom}% to ${r.occTo}% of the room type is sold`;
    case "lead_time": return r.daysTo === null
      ? `${days(r.daysFrom!)} or more before the night`
      : `${r.daysFrom} to ${days(r.daysTo)} before the night`;
    case "last_minute": {
      const when = r.daysTo === 0 ? "On the day itself" : `The last ${days(r.daysTo!)} before the night`;
      return r.occTo === null ? when : `${when}, while ${r.occTo}% or less of the room type is sold`;
    }
  }
}

/** "10% up, never over ₹5,000". */
export function changeInWords(r: PricingRule): string {
  const by = Math.abs(r.change);
  return [
    `${r.unit === "percent" ? `${by.toLocaleString("en-IN")}%` : money(by)} ${r.change > 0 ? "up" : "down"}`,
    ...(r.floor === null ? [] : [`never under ${money(r.floor)}`]),
    ...(r.ceiling === null ? [] : [`never over ${money(r.ceiling)}`]),
  ].join(", ");
}
