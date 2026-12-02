import { describe, it, expect } from "vitest";
import { gstinFacts, gstinFactsWords, GST_STATES, PAN_HOLDERS } from "./gstinFacts";

/* gstinFacts reads a GSTIN offline: the state, the PAN, who holds it. */

const B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Fourteen characters, with GSTN's check character added. */
const withCheck = (first14: string) => {
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const p = B36.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return first14 + B36[(36 - (sum % 36)) % 36];
};

describe("gstinFacts", () => {
  it("reads GSTN's own example", () => {
    const f = gstinFacts("27AAPFU0939F1ZV");
    expect(f).toEqual({ state: "Maharashtra", stateCode: "27", pan: "AAPFU0939F", holder: "Firm/LLP" });
    expect(gstinFactsWords(f!)).toBe("Maharashtra · Firm/LLP · PAN AAPFU0939F");
    /* Lower case and spaces around are the same number. */
    expect(gstinFacts(" 27aapfu0939f1zv ")).toEqual(f);
  });

  it("names every state code on the list", () => {
    for (const [code, state] of Object.entries(GST_STATES)) {
      expect(gstinFacts(withCheck(`${code}AAACT2727Q1Z`))?.state).toBe(state);
    }
    expect(Object.keys(GST_STATES)).toHaveLength(40);
  });

  it("says who holds the PAN from its 4th letter", () => {
    for (const [letter, holder] of Object.entries(PAN_HOLDERS)) {
      expect(gstinFacts(withCheck(`29AAA${letter}T2727Q1Z`))?.holder).toBe(holder);
    }
  });

  it("guesses nothing: an unknown code or letter is null, the rest still read", () => {
    const f = gstinFacts(withCheck("50AAAXT2727Q1Z"))!;
    expect(f).toEqual({ state: null, stateCode: "50", pan: "AAAXT2727Q", holder: null });
    expect(gstinFactsWords(f)).toBe("State code 50 · PAN AAAXT2727Q");
  });

  it("says nothing of a number that is not a GSTIN", () => {
    for (const bad of ["", null, undefined, "27AAPFU0939F1Z", "27AAPFU0939F1ZW", "AAAPFU0939F1ZVX", "27AAPFU0939F1ZV1"]) {
      expect(gstinFacts(bad)).toBeNull();
    }
  });
});
