import { describe, it, expect } from "vitest";
import {
  filterRateWarOutliers, suggestRate, reasonLine, type EngineInput,
} from "../../../src/modules/revenue-management/engine.ts";

/* The guide's calculate_rate_and_promo and filter_rate_war_outliers
   (AI_RMS_build_guide.pdf, steps 5 and 9), worked by hand. Each case
   names the guide's arithmetic so a changed weight shows up as a wrong
   number, not as a new one. Writes nothing. */

const MID: EngineInput = {
  leadDays: 10, weekday: 3, sellable: 20, sold: 8, stlySold: 5,
  base: 4000, current: 4000, floor: 3000, ceiling: 6000, comps: [3600, 3800, 4200],
};
/* Nearly full, rivals far above: the target is ₹5,959, the step stops it. */
const FULL: EngineInput = {
  leadDays: 10, weekday: 3, sellable: 10, sold: 9, stlySold: 3,
  base: 3000, current: 3000, floor: 1000, ceiling: 10000, comps: [6000, 6200, 6400],
};
/* Empty, no last year, no rivals: the target is ₹2,895, the step stops it. */
const EMPTY: EngineInput = {
  leadDays: 10, weekday: 3, sellable: 10, sold: 0, stlySold: 0,
  base: 4000, current: 4000, floor: 3000, ceiling: 6000, comps: [],
};

describe("the suggested rate", () => {
  it("pace, expected pickup, the rivals' middle and occupancy, as the guide weighs them", () => {
    /* pace 9/6 = 1.5; pickup 12 x 0.525 = 6.3; expected 14.3/20 = 71.5%;
       (0.55 x 3800 + 0.45 x 4000) x (1 + 0.115 x 0.65) = 4180.78 -> 4181 */
    expect(suggestRate(MID)).toEqual({
      suggested: 4181, expectedPct: 72, nowPct: 40, pace: 1.5, compMedian: 3800, offer: null,
    });
  });

  it("moves at most 15% up from the rate now", () => {
    expect(suggestRate(FULL).suggested).toBe(3450);
  });

  it("moves at most 15% down from the rate now; with no rivals the comp part is the rate itself", () => {
    /* pace 1 + (0 - 0.5) = 0.5; expected 17.5%; 4000 x 0.72375 = 2895 -> 3400 */
    const o = suggestRate(EMPTY);
    expect(o).toMatchObject({ suggested: 3400, compMedian: null, pace: 0.5, expectedPct: 18 });
  });

  it("never goes under the floor or over the ceiling, even inside the 15% step", () => {
    expect(suggestRate({ ...EMPTY, floor: 3600 }).suggested).toBe(3600);
    expect(suggestRate({ ...FULL, ceiling: 3200 }).suggested).toBe(3200);
  });

  it("the floor wins over the step when the rate now is far below it", () => {
    expect(suggestRate({ ...EMPTY, current: 2000, base: 2000, floor: 3000 }).suggested).toBe(3000);
  });

  it("names the guide's three offers, applying none", () => {
    expect(suggestRate({ ...EMPTY, leadDays: 1 }).offer).toBe("last-minute");
    expect(suggestRate({ ...EMPTY, leadDays: 30 }).offer).toBe("early-bird");
    /* Saturday, 98.75% expected, ten days out. */
    expect(suggestRate({ ...FULL, weekday: 6 }).offer).toBe("two-night-weekend");
    expect(suggestRate({ ...FULL, weekday: 6, leadDays: 4 }).offer).toBe(null);
  });
});

describe("rate-war outliers", () => {
  it("drops a rival more than 22% under the middle", () => {
    /* middle 3700, least credible 2886 */
    expect(filterRateWarOutliers([3800, 1000, 4200, 3600])).toEqual([3600, 3800, 4200]);
  });
  it("keeps everything with fewer than three rivals", () => {
    expect(filterRateWarOutliers([3600, 1000])).toEqual([1000, 3600]);
  });
});

describe("a holiday's uplift (D14-30 RM-1): the guide's event lift", () => {
  it("raises the suggestion through pickup and the base, as the guide weighs it", () => {
    /* uplift 1.2: pickup 12 x 0.63 = 7.56; expected 15.56/20 = 77.8%;
       (0.55 x 3800 + 0.45 x 4800) x (1 + 0.178 x 0.65) = 4741.71 -> 4600 (the 15% step) */
    expect(suggestRate({ ...MID, eventUplift: 1.2 })).toMatchObject({ suggested: 4600, expectedPct: 78 });
    expect(suggestRate({ ...MID, eventUplift: 1.05 }).suggested).toBeGreaterThan(suggestRate(MID).suggested);
  });
});

describe("the reason, in one line", () => {
  it("says what moved it", () => {
    expect(reasonLine(suggestRate(MID), 4000, true, null, null))
      .toBe("72% expected (now 40%, pace 1.5x last year); nearby middle ₹3,800; +5%");
  });
  it("says when there was no last year and no rivals, and names a holiday it did not price", () => {
    expect(reasonLine(suggestRate(EMPTY), 4000, false, null, "Diwali"))
      .toBe("18% expected (now 0%, no bookings this far out last year); no nearby prices, left out; Diwali that day, not priced in; -15%");
  });
  it("says a holiday's uplift was priced in", () => {
    expect(reasonLine(suggestRate({ ...MID, eventUplift: 1.2 }), 4000, true, null, "Diwali", 20))
      .toBe("78% expected (now 40%, pace 1.5x last year); nearby middle ₹3,800; Diwali that day, 20% holiday uplift priced in; +15%");
  });
});
