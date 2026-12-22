import { describe, it, expect } from "vitest";
import { ruleFor, ruleRate, type RateRule, type RuleNight } from "../../../src/modules/revenue-management/rules.ts";
import { readRule } from "../../../src/modules/revenue-management/ruleRoutes.ts";

/* PRICING RULES, THE ARITHMETIC (D22D-4). Which rule a night takes, and what
   it makes of the hotel's own rate. Pure: no database. */

const rule = (over: Partial<RateRule>): RateRule => ({
  id: "1", name: "A rule", kind: "weekday", months: null, weekdays: [0, 1, 2, 3, 4, 5, 6],
  dateFrom: null, dateTo: null, occFrom: null, occTo: null, daysFrom: null, daysTo: null,
  roomTypeIds: null, change: 10, unit: "percent", floor: null, ceiling: null, ...over,
});
/* Friday 14 December 2029, ten days out, 40% sold. */
const NIGHT: RuleNight = { date: "2029-12-14", roomTypeId: "dlx", weekday: 5, leadDays: 10, occPct: 40 };
const on = (r: Partial<RateRule>, n: Partial<RuleNight> = {}) => ruleFor([rule(r)], { ...NIGHT, ...n }) !== null;
const DELUXE = { name: "Deluxe", floor: 3000, ceiling: 6000 };

describe("which nights a rule fits", () => {
  it("by month", () => {
    expect(on({ kind: "month", months: [5, 12] })).toBe(true);
    expect(on({ kind: "month", months: [5, 12] }, { date: "2029-11-30" })).toBe(false);
  });
  it("by weekday, the night's own", () => {
    expect(on({ weekdays: [5, 6] })).toBe(true);
    expect(on({ weekdays: [5, 6] }, { weekday: 0 })).toBe(false);
  });
  it("by a season, its first and last night both in", () => {
    const s = { kind: "season" as const, dateFrom: "2029-12-14", dateTo: "2030-01-02" };
    expect(on(s)).toBe(true);
    expect(on(s, { date: "2030-01-02" })).toBe(true);
    expect(on(s, { date: "2029-12-13" })).toBe(false);
    expect(on(s, { date: "2030-01-03" })).toBe(false);
  });
  it("by an occupancy band, both ends in, and never on a night with nothing to sell", () => {
    const o = { kind: "occupancy" as const, occFrom: 40, occTo: 70 };
    expect(on(o)).toBe(true);
    expect(on(o, { occPct: 70 })).toBe(true);
    expect(on(o, { occPct: 39 })).toBe(false);
    expect(on(o, { occPct: 71 })).toBe(false);
    expect(on({ ...o, occFrom: 0 }, { occPct: null })).toBe(false);
  });
  it("by days before arrival, with an end or without", () => {
    expect(on({ kind: "lead_time", daysFrom: 10, daysTo: 20 })).toBe(true);
    expect(on({ kind: "lead_time", daysFrom: 11, daysTo: 20 })).toBe(false);
    expect(on({ kind: "lead_time", daysFrom: 5, daysTo: 9 })).toBe(false);
    expect(on({ kind: "lead_time", daysFrom: 5, daysTo: null })).toBe(true);
  });
  it("last minute, and only while the night is still empty enough", () => {
    expect(on({ kind: "last_minute", daysTo: 3 }, { leadDays: 0 })).toBe(true);
    expect(on({ kind: "last_minute", daysTo: 3 }, { leadDays: 4 })).toBe(false);
    expect(on({ kind: "last_minute", daysTo: 3, occTo: 40 }, { leadDays: 3 })).toBe(true);
    expect(on({ kind: "last_minute", daysTo: 3, occTo: 39 }, { leadDays: 3 })).toBe(false);
  });
  it("only on its own room types", () => {
    expect(on({ roomTypeIds: ["dlx"] })).toBe(true);
    expect(on({ roomTypeIds: ["ste"] })).toBe(false);
  });
});

describe("where rules overlap", () => {
  it("the first in the hotel's order that fits is the one used, and they never add up", () => {
    const rules = [
      rule({ id: "a", name: "May", kind: "month", months: [5] }),
      rule({ id: "b", name: "Weekend", weekdays: [5, 6], change: 20 }),
      rule({ id: "c", name: "December", kind: "month", months: [12], change: 30 }),
    ];
    expect(ruleFor(rules, NIGHT)?.name).toBe("Weekend");
    expect(ruleFor([rules[2]!, rules[1]!], NIGHT)?.name).toBe("December");
  });
});

describe("what a rule makes of the hotel's own rate", () => {
  it("a % or an amount, up or down, and the line says which rule", () => {
    expect(ruleRate(rule({ name: "Weekend" }), 4000, DELUXE))
      .toEqual({ suggested: 4400, line: 'Pricing rule "Weekend": +10% on your own rate ₹4,000' });
    expect(ruleRate(rule({ change: -12.5 }), 4000, DELUXE).suggested).toBe(3500);
    expect(ruleRate(rule({ change: 750, unit: "rupees" }), 4000, DELUXE))
      .toEqual({ suggested: 4750, line: 'Pricing rule "A rule": +₹750 on your own rate ₹4,000' });
    expect(ruleRate(rule({ change: -500, unit: "rupees" }), 4000, DELUXE).line).toContain("-₹500 on your own rate");
  });
  it("held by the rule's own floor and ceiling, and always by the room type's", () => {
    expect(ruleRate(rule({ change: 40, ceiling: 5000 }), 4000, DELUXE))
      .toMatchObject({ suggested: 5000, line: expect.stringContaining("held at the rule's ceiling ₹5,000") });
    expect(ruleRate(rule({ change: -20, floor: 3500 }), 4000, DELUXE))
      .toMatchObject({ suggested: 3500, line: expect.stringContaining("held at the rule's floor ₹3,500") });
    expect(ruleRate(rule({ change: 100, ceiling: 7000 }), 4000, DELUXE))
      .toMatchObject({ suggested: 6000, line: expect.stringContaining("held at Deluxe's ceiling ₹6,000") });
    expect(ruleRate(rule({ change: -5000, unit: "rupees" }), 4000, DELUXE).suggested).toBe(3000);
  });
});

describe("a rule as it is read", () => {
  const good = { name: " Weekend ", kind: "weekday", weekdays: [6, 5, 5], change: 10, unit: "percent" };
  const say = (over: Record<string, unknown>) => readRule({ ...good, ...over }, ["dlx", "ste"]);
  it("keeps only its own kind's answers", () => {
    expect(say({ months: [1], occFrom: 5, floor: null })).toEqual({
      name: "Weekend", kind: "weekday", months: null, weekdays: [5, 6], dateFrom: null, dateTo: null,
      occFrom: null, occTo: null, daysFrom: null, daysTo: null, roomTypeIds: null,
      change: 10, unit: "percent", floor: null, ceiling: null,
    });
  });
  it("refuses, in words, what makes no sense", () => {
    for (const bad of [
      { name: "" }, { kind: "moon" }, { weekdays: [] }, { weekdays: [7] }, { kind: "month", months: [13] },
      { kind: "season", dateFrom: "2029-12-14" }, { kind: "season", dateFrom: "2029-12-14", dateTo: "2029-12-13" },
      { kind: "season", dateFrom: "2029-02-30", dateTo: "2029-03-10" },
      { kind: "occupancy", occFrom: 80, occTo: 20 }, { kind: "occupancy", occFrom: 0, occTo: 101 },
      { kind: "lead_time" }, { kind: "lead_time", daysFrom: 9, daysTo: 3 },
      { kind: "last_minute" }, { kind: "last_minute", daysTo: 2, occTo: "half" },
      { roomTypeIds: [] }, { roomTypeIds: ["elsewhere"] }, { change: 0 }, { change: "10" }, { change: -100 },
      { unit: "dollars" }, { floor: 0 }, { floor: 5000, ceiling: 4000 },
    ]) expect(typeof say(bad), JSON.stringify(bad)).toBe("string");
  });
});
