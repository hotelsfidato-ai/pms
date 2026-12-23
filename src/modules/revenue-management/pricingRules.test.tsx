import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn, HOTEL } from "@/test/app";
import PricingRulesPage from "@/modules/revenue-management/pages/PricingRules";
import { ApprovedRates } from "@/modules/revenue-management/pages/SuggestedRates";
import { whenWords, changeInWords } from "@/modules/revenue-management/logic/rules";
import type { PricingRule, PricingRules } from "@/modules/revenue-management/data/rules";

/* SETTINGS › PRICING RULES (D22D-4). Off, the page is the switch alone; on,
   the rules in order. Every write goes to the rules' own address. */

const rule = (over: Partial<PricingRule>): PricingRule => ({
  id: "r1", name: "Weekend", kind: "weekday", months: null, weekdays: [5, 6], dateFrom: null, dateTo: null,
  occFrom: null, occTo: null, daysFrom: null, daysTo: null, roomTypeIds: null,
  change: 10, unit: "percent", floor: null, ceiling: null, ...over,
});
let setup: PricingRules;
const writes: Array<{ path: string; method: string; body: any }> = [];

beforeEach(() => {
  startSignedIn();
  writes.length = 0;
  setup = {
    on: true, mayChange: true,
    roomTypes: [
      { id: "dlx", name: "Deluxe", floor: 3000, ceiling: 6000, follows: null },
      { id: "ste", name: "Suite", floor: null, ceiling: null, follows: "Deluxe" },
      { id: "fam", name: "Family", floor: null, ceiling: null, follows: null },
    ],
    rules: [rule({}), rule({ id: "r2", name: "Summer", kind: "month", months: [4, 5], weekdays: null, change: -400, unit: "rupees", ceiling: 5000 })],
  };
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method) {
      writes.push({ path, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      return { ok: true } as never;
    }
    if (path.endsWith("/revenue/suggestions")) {
      return { history: [
        { at: "2026-12-20T05:00:00Z", by: "A GM", night: "2026-12-25", roomType: "Deluxe", from: 4000, to: 4400, suggested: 4400, rule: "Weekend" },
        { at: "2026-12-19T06:00:00Z", by: "A GM", night: "2026-12-25", roomType: "Deluxe", from: 4400, to: 4000, suggested: 4000, rule: "Early", back: true },
        { at: "2026-12-19T05:00:00Z", by: "A GM", night: "2026-12-24", roomType: "Deluxe", from: 4000, to: 4100, suggested: 4100 },
      ] } as never;
    }
    return setup as never;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const show = (page = <PricingRulesPage />) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{page}</MemoryRouter>
  </QueryClientProvider>);
const at = `/api/hotels/${HOTEL}`;

describe("the switch", () => {
  it("off, the page is the switch alone, and says the rules are kept", async () => {
    setup = { ...setup, on: false };
    show();
    expect(await screen.findByText(/The 2 rules you made are kept/)).toBeTruthy();
    expect(screen.queryByText("Weekend")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a rule" })).toBeNull();
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(writes).toEqual([{ path: `${at}/revenue/rules/switch`, method: "PUT", body: { on: true } }]));
  });
  it("on, a person who may not change them only reads them", async () => {
    setup = { ...setup, mayChange: false };
    show();
    expect(await screen.findByText("Weekend")).toBeTruthy();
    expect((screen.getByRole("switch") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add a rule" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Weekend" })).toBeNull();
  });
});

describe("the rules", () => {
  it("in the hotel's order, in words, and says which room type has no floor and ceiling", async () => {
    show();
    expect(await screen.findByText("Fri and Sat nights. Every room type.")).toBeTruthy();
    expect(screen.getByText("₹400 down, never over ₹5,000")).toBeTruthy();
    expect(screen.getByText(/No suggestion yet for Family:/)).toBeTruthy();
    expect(screen.getByText(/no longer applies, Rates suggests your own rate from before it/)).toBeTruthy();
  });
  it("moving one down sends the whole new order", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Move Weekend down" }));
    await waitFor(() => expect(writes).toEqual([{ path: `${at}/revenue/rules/order`, method: "PUT", body: { ids: ["r2", "r1"] } }]));
  });
  it("adds one: a season, down by a %, on one room type; a type that follows another is not offered", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Monsoon" } });
    fireEvent.change(screen.getByLabelText("Applies by"), { target: { value: "season" } });
    fireEvent.change(screen.getByLabelText(/First night/), { target: { value: "2027-07-01" } });
    fireEvent.change(screen.getByLabelText(/Last night/), { target: { value: "2027-08-31" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Every room type" }));
    expect(screen.queryByRole("checkbox", { name: "Suite" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Deluxe" }));
    fireEvent.change(screen.getByLabelText("Rate goes"), { target: { value: "down" } });
    fireEvent.change(screen.getByLabelText(/^By/), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ path: `${at}/revenue/rules`, method: "POST", body: {
      name: "Monsoon", kind: "season", dateFrom: "2027-07-01", dateTo: "2027-08-31", roomTypeIds: ["dlx"],
      change: -15, unit: "percent", floor: null, ceiling: null } });
  });
  it("edits and removes one at its own address", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Summer" }));
    expect((screen.getByLabelText(/^By/) as HTMLInputElement).value).toBe("400");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(writes).toEqual([{ path: `${at}/revenue/rules/r2`, method: "DELETE", body: null }]));
  });
});

describe("in words", () => {
  it.each([
    [{ kind: "month", months: [5, 12] }, "Nights in May and Dec"],
    [{ kind: "season", dateFrom: "2026-12-20", dateTo: "2027-01-02" }, "20 Dec 2026 to 2 Jan 2027"],
    [{ kind: "occupancy", occFrom: 80, occTo: 100 }, "When 80% to 100% of the room type is sold"],
    [{ kind: "lead_time", daysFrom: 60 }, "60 days or more before the night"],
    [{ kind: "lead_time", daysFrom: 10, daysTo: 20 }, "10 to 20 days before the night"],
    [{ kind: "last_minute", daysTo: 0 }, "On the day itself"],
    [{ kind: "last_minute", daysTo: 2, occTo: 40 }, "The last 2 days before the night, while 40% or less of the room type is sold"],
  ] as Array<[Partial<PricingRule>, string]>)("%j", (over, words) => expect(whenWords(rule(over))).toBe(words));
  it("the change and what holds it", () => {
    expect(changeInWords(rule({ change: -12.5, floor: 3500 }))).toBe("12.5% down, never under ₹3,500");
  });
});

describe("the approved rates", () => {
  it("name the rule behind one, and say nothing of a rule on one that had none", async () => {
    show(<ApprovedRates code={HOTEL} />);
    expect((await screen.findByText(/by the rule Weekend/)).textContent).toContain("suggested ₹4,400 by the rule Weekend");
    expect(screen.getAllByText(/suggested ₹/)).toHaveLength(3);
    expect(screen.getAllByText(/by the rule/)).toHaveLength(1);
    /* D23D-2: a night gone back says so, and names the rule that ended. */
    expect(screen.getByText(/the rule Early/).textContent).toContain("suggested ₹4,000, your own rate from before the rule Early");
  });
});
