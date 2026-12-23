import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn, signedIn, HOTEL } from "@/test/app";
import RatesPage from "@/modules/inventory/pages/Rates";

/* ══════════════════════════════════════════════════════════════════
   SUGGESTIONS INSIDE THE RATES CALENDAR (lane RD, the owner's yes of
   11 December; replaces the Revenue outlook's Suggested rates list)

   Under each price, the suggestion with its arrow: orange only at 5% or
   more off. A night opened shows now, the suggestion, the reason and
   Approve, which sends the typed figure and the rate that was shown to the
   one approve address. Nights selected in one room type are approved in ONE
   call. No Approve for a person who may not; no suggestion without a floor
   and ceiling; the Suggestions switch hides the line.
   ══════════════════════════════════════════════════════════════════ */

const writes: Array<{ path: string; body: unknown }> = [];
const D = (n: number) => `2026-08-${String(25 + n).padStart(2, "0")}`;

const PRICING = {
  from: D(0), days: 14, basis: null,
  roomTypes: [{ id: "rt-1", code: "SUP", name: "Superior", category: null,
    baseOccupancy: 2, maxOccupancy: 3, rack: null, difference: null }],
  mealPlans: [{ code: "EP", name: "EP · Room only" }],
  addons: { CP: 500, MAP: null, AP: null, AI: null, double: null, extraAdult: null, extraChild: null },
  older: [],
  cells: [0, 1, 2].map((i) => ({ date: D(i), roomTypeId: "rt-1", mealPlan: "EP", price: 4000, covers: 1, source: "typed" })),
};
const night = (i: number, suggested: number | null) => ({
  date: D(i), roomTypeId: "rt-1", current: 4000, suggested,
  line: `reason ${i}`, offer: null, why: suggested === null ? "Set a floor and ceiling first." : null,
});
let suggestions: Record<string, unknown>;

beforeEach(() => {
  startSignedIn();
  writes.length = 0;
  suggestions = {
    from: D(0), to: D(89), mayApprove: true,
    roomTypes: [{ id: "rt-1", name: "Superior", floor: 3000, ceiling: 6000, follows: null }],
    /* 4,600 is 15% off (orange); 4,100 is 2.5% (grey). */
    nights: [night(0, 4600), night(1, 4100), night(2, 4400)],
    rivals: [], compSet: [], history: [],
  };
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method) {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      return { ok: true, from: 4000, to: 4600, approved: [] } as never;
    }
    if (path.includes("/revenue/suggestions")) return suggestions as never;
    if (path.includes("/market-rates?")) return { nights: [] } as never;
    if (path.includes("/inventory")) return { from: D(0), to: D(13), restrictions: [], cells: [] } as never;
    if (path.includes("/pricing")) return PRICING as never;
    return [] as never;
  });
  signedIn({ scope: {
    staffId: "33333333-3333-3333-3333-333333333333", email: "owner@fidato.in",
    fullName: "Group Owner", isGroupAdmin: true, hotels: [],
  } });
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ratesPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[`/h/${HOTEL}/rates`]}>
      <Routes><Route path="/h/:code/rates" element={<RatesPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const cell = (i: number) => screen.findByRole("button", { name: `Superior on ${D(i)}` });

describe("suggestions on the Rates calendar", () => {
  it("draws each suggestion under its price, orange only at 5% or more off, and the switch hides them", async () => {
    ratesPage();
    const loud = within(await cell(0)).getByText("↑ 4,600");
    const quiet = within(await cell(1)).getByText("↑ 4,100");
    expect(loud.className).toContain("orange");
    expect(quiet.className).not.toContain("orange");
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.queryByText("↑ 4,600")).toBeNull();
  });

  it("Approve in a night's popover sends the typed figure and the rate that was shown, to the approve address only", async () => {
    ratesPage();
    fireEvent.click(await cell(0));
    const box = await screen.findByLabelText(`Rate for ${"25 Aug 2026"}`) as HTMLInputElement;
    expect(box.value).toBe("4600");
    expect(screen.getByText("reason 0")).toBeTruthy();
    fireEvent.change(box, { target: { value: "4500" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ path: `/api/hotels/${HOTEL}/revenue/approve`,
      body: { roomTypeId: "rt-1", night: D(0), rate: 4500, seen: 4000 } });
  });

  it("a night opened before the suggestions have loaded is filled in when they do (INV-10), and the next night has its own", async () => {
    let load = () => {};
    const wait = new Promise<void>((r) => { load = r; });
    const usual = vi.mocked(apiModule.api).getMockImplementation()!;
    vi.mocked(apiModule.api).mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.includes("/revenue/suggestions")) await wait;
      return usual(path, init) as never;
    });
    ratesPage();
    fireEvent.click(await cell(0));
    expect(await screen.findByText("Suggested")).toBeTruthy();
    expect(screen.queryByLabelText("Rate for 25 Aug 2026")).toBeNull();
    load();
    const box = await screen.findByLabelText("Rate for 25 Aug 2026") as HTMLInputElement;
    expect(box.value).toBe("4600");
    /* Emptied by hand it stays empty: nothing to approve. */
    fireEvent.change(box, { target: { value: "" } });
    expect(box.value).toBe("");
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "4500" } });
    fireEvent.click(await cell(1));
    expect((await screen.findByLabelText("Rate for 26 Aug 2026") as HTMLInputElement).value).toBe("4100");
  });

  it("approves nights selected in one room type in one call, each at its own suggestion", async () => {
    ratesPage();
    fireEvent.click(await cell(0));
    fireEvent.click(await cell(2), { shiftKey: true });
    const bar = await screen.findByRole("region", { name: "Selected nights" });
    fireEvent.click(within(bar).getByRole("button", { name: "Approve these 3" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ path: `/api/hotels/${HOTEL}/revenue/approve`, body: { roomTypeId: "rt-1", nights: [
      { night: D(0), rate: 4600, seen: 4000 }, { night: D(1), rate: 4100, seen: 4000 }, { night: D(2), rate: 4400, seen: 4000 },
    ] } });
  });

  it("shows no Approve to a person who may not approve", async () => {
    suggestions = { ...suggestions, mayApprove: false };
    ratesPage();
    fireEvent.click(await cell(0));
    expect(await screen.findByText("reason 0")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("suggests nothing without a floor and ceiling", async () => {
    suggestions = { ...suggestions,
      roomTypes: [{ id: "rt-1", name: "Superior", floor: null, ceiling: null, follows: null }],
      nights: [night(0, null), night(1, null), night(2, null)] };
    ratesPage();
    expect(within(await cell(0)).queryByText(/↑|↓/)).toBeNull();
    expect(screen.getByRole("button", { name: "Superior: floor and ceiling" }).textContent).toContain("Floor and ceiling");
  });
});
