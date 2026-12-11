import { describe, it, expect } from "vitest";
import { differenceWords } from "./pages/CardReconciliation";
import type { CardDay } from "./data/money";

/* The card reconciliation's difference, in words (release 44 FIN2, 330). */
const day = (x: Partial<CardDay>): CardDay => ({
  day: "2026-12-10", machineId: "m-1", machine: "HDFC counter", bank: null, taken: 1000, commissionPct: 1.8,
  commissionAtPct: 18, commissionTyped: null, expected: 982, credit: null, difference: null, ...x,
});

describe("the difference in words", () => {
  it("says matches, short and more, and why a figure is missing", () => {
    expect(differenceWords(day({ credit: 982, difference: 0 }))).toBe("Matches");
    expect(differenceWords(day({ credit: 980.6, difference: -1.4 }))).toBe("₹1.40 short");
    expect(differenceWords(day({ credit: 990, difference: 8 }))).toBe("₹8.00 more than expected");
    expect(differenceWords(day({}))).toBe("Bank credit not typed yet");
    expect(differenceWords(day({ machineId: null, machine: "No machine named" }))).toBe("No machine named: cannot be matched");
    expect(differenceWords(day({ credit: 980, commissionPct: null, commissionAtPct: null, expected: null })))
      .toBe("Type the commission, or set the machine's %");
  });
});
