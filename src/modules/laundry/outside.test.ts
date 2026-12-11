import { describe, it, expect } from "vitest";
import { paiseOf, rupees } from "@/modules/laundry/data/outside";
import { nav } from "@/modules/laundry/nav";

/* Linen to an outside laundry: money is whole paise, a blank or zero rate is
   no rate, and the menu offers it to housekeeping and its managers only. */
describe("paiseOf", () => {
  it("reads rupees exactly", () => {
    expect(paiseOf("12")).toBe(1200);
    expect(paiseOf("12.5")).toBe(1250);
    expect(paiseOf("₹ 1,250.50")).toBe(125050);
    expect(paiseOf("20.50")).toBe(2050);
    expect(paiseOf("0.07")).toBe(7);
  });
  it("refuses a blank, a zero, three decimals and words - never a made-up zero", () => {
    for (const bad of ["", "  ", "0", "0.00", "12.345", "abc", "-5", "1e3"]) expect(paiseOf(bad), bad).toBeNull();
  });
});

describe("rupees", () => {
  it("draws a missing figure as a dash", () => {
    expect(rupees(null)).toBe("-");
    expect(rupees(undefined)).toBe("-");
    expect(rupees(125050)).toMatch(/1,250\.50/);
  });
});

describe("the menu", () => {
  const outsideEntries = nav.filter((e) => e.to.includes("/laundry/outside/"));
  it("has four screens, all for housekeeping and its managers, none for reception", () => {
    expect(outsideEntries).toHaveLength(4);
    for (const e of outsideEntries) {
      for (const role of ["owner", "admin", "gm", "hotel_manager", "housekeeping"] as const) expect(e.canSee?.(role), `${e.label} ${role}`).toBe(true);
      for (const role of ["front_desk", "finance", "stores", "read_only", "chef"] as const) expect(e.canSee?.(role), `${e.label} ${role}`).toBe(false);
    }
  });
});
