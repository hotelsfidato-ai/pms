import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import App from "@/App";
import { go, startSignedIn, signedIn, withDemoHotel, AGRA_HOTEL } from "@/test/app";
import { addDays, isoDate } from "@/lib/format";
import { useUi } from "@/lib/ui";

/* ══════════════════════════════════════════════════════════════════
   RIVAL PRICES (release 40): TripAdvisor's free prices, a rival added by
   name, Find my five, and the page made clearer. The reads are fixed; the
   writes are spies. Every test uses its own property code (the query
   cache outlives a test).
   ══════════════════════════════════════════════════════════════════ */

const today = isoDate(new Date());

const control = vi.hoisted(() => ({
  setup: {} as Record<string, unknown>,
  nights: [] as unknown[],
  ownRates: {} as Record<string, number | null>,
  added: [] as unknown[],
  typed: [] as string[],
}));

vi.mock("@/modules/market-rates/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/market-rates/data")>();
  return {
    ...actual,
    getRivalsSwitch: async () => ({ isOn: false, keySet: false, lastRunOn: null, changedBy: null, changedAt: null }),
    getRivals: async () => control.setup,
    getPerOta: async () => ({ nights: control.nights, ownRates: control.ownRates }),
    addRival: async (_hotel: string, rival: unknown) => { control.added.push(rival); return { id: "new" }; },
    findAreaHotels: async (_hotel: string, typed: string) => {
      control.typed.push(typed);
      return { area: "g1010180", total: 170, hotels: [
        { key: "g1010180-d1545156", name: "Hotel City Park Solapur", kind: "Hotel", rating: 3.3, reviews: 60, lat: 17.66, lng: 75.9 },
      ] };
    },
    getFive: async () => ({
      self: { name: "Hotel City Park Solapur", kind: "Hotel", rating: 3.3 }, ownRate: 2500,
      five: [
        { key: "g1010180-d2", name: "Hotel Surya", kind: "Hotel", rating: 3.5, reviews: 12, lat: 17.66, lng: 75.91, km: 0.8 },
        { key: "g1010180-d3", name: "Hotel Pratham", kind: "Hotel", rating: 3, reviews: 40, lat: 17.67, lng: 75.9, km: 1.4 },
      ],
    }),
  };
});

const base = {
  googleOn: false, sitesOn: false, googleKeySet: false, readerKeySet: false, googleLastRunOn: null,
  googleSearchesThisMonth: 0, googleMonthlySearches: 260, tripadvisorOn: true, tripadvisorArea: "g1010180",
  tripadvisorSelf: "g1010180-d9", tripadvisorSelfName: "Our Hotel", tripadvisorLastRunOn: "2026-12-07",
  sitesLastReadAt: null, rivals: [],
};
const rival = { id: "r1", name: "Hotel City Park Solapur", tripadvisorKey: "g1010180-d1545156", googleToken: null, links: {} };

const as = (code: string) => {
  signedIn({
    scope: {
      staffId: "77777777-7777-7777-7777-777777777777", email: "rivals-test@fidato.in", fullName: "Rivals Test",
      isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "gm" }],
    },
  });
  withDemoHotel(code);
  useUi.setState({ hotelId: code });
  go("/settings/connections/rivals-prices");
};

beforeEach(() => {
  startSignedIn();
  control.setup = { ...base };
  control.nights = [];
  control.ownRates = {};
  control.added = [];
  control.typed = [];
});

describe("rival prices", () => {
  it("says which sources are on, and that there are no rivals yet", async () => {
    as("RV1");
    render(<App />);
    expect(await screen.findByText(/Prices come from TripAdvisor \(free\), last read/)).toBeTruthy();
    expect(screen.getByText(/No rivals yet/)).toBeTruthy();
    expect(screen.getByText("Your hotel on TripAdvisor: Our Hotel.")).toBeTruthy();
  });

  it("says plainly when TripAdvisor has no price for a rival", async () => {
    as("RV2");
    control.setup = { ...base, rivals: [rival] };
    control.nights = [{ date: today, rivals: [{ id: "r1", name: rival.name, sites: [
      { site: "tripadvisor", way: "tripadvisor", status: "no_price", price: null, checkedAt: `${today}T01:00:00Z` }] }] }];
    render(<App />);
    expect(await screen.findByText("TripAdvisor has no prices for this hotel for these nights yet.")).toBeTruthy();
  });

  it("shows each night's lowest, its site, and how far from your own rate", async () => {
    as("RV3");
    control.setup = { ...base, rivals: [rival] };
    control.ownRates = { [today]: 2636, [addDays(today, 1)]: null };
    const line = (site: string, price: number) =>
      ({ site, way: "tripadvisor", status: "found", price, checkedAt: `${today}T01:00:00Z` });
    control.nights = [
      { date: today, rivals: [{ id: "r1", name: rival.name, sites: [line("booking", 2728), line("agoda", 2318), line("vio", 4375)] }] },
      { date: addDays(today, 1), rivals: [{ id: "r1", name: rival.name, sites: [line("agoda", 2400)] }] },
    ];
    render(<App />);
    expect(await screen.findByText("₹318 below")).toBeTruthy();
    const card = screen.getByText("₹318 below").closest("table")!;
    expect(within(card).getAllByText("Agoda").length).toBe(2);
    expect(within(card).queryByText("₹0")).toBeNull();
    /* Your own rate is the reference row (lane RD); a night without one is a dash. */
    const yours = within(card).getByText("Your rate").closest("tr")!;
    expect(within(yours).getByText("₹2,636")).toBeTruthy();
    expect(within(yours).getAllByText("-").length).toBeGreaterThan(0);
    /* Every site, under it: only the sites seen, by name. */
    expect(screen.getByText("Vio")).toBeTruthy();
    expect(screen.getByText("Booking.com")).toBeTruthy();
  });

  it("adds a rival by typing part of its name and tapping it", async () => {
    as("RV4");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a rival" }));
    fireEvent.change(await screen.findByLabelText(/Hotel name/), { target: { value: "city park" } });
    fireEvent.click(await screen.findByRole("button", { name: /Hotel City Park Solapur/ }));
    expect(screen.getByText("Hotel · rated 3.3 · 60 reviews")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(control.added).toEqual([
      { name: "Hotel City Park Solapur", tripadvisorKey: "g1010180-d1545156", googleToken: "", links: {} }]));
    expect(control.typed).toContain("city park");
  });

  it("asks for the area first when it is not said", async () => {
    as("RV5");
    control.setup = { ...base, tripadvisorArea: null, tripadvisorSelf: null, tripadvisorSelfName: null };
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a rival" }));
    expect(await screen.findByLabelText(/Where your hotel is on TripAdvisor/)).toBeTruthy();
    expect(screen.queryByLabelText(/Hotel name/)).toBeNull();
  });

  it("Find my five: nothing is added unticked; the ticked ones are", async () => {
    as("RV6");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Find my five" }));
    expect(await screen.findByText("0.8 km · Hotel · rated 3.5 · 12 reviews")).toBeTruthy();
    const add = screen.getByRole("button", { name: "Add the ticked" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Hotel Pratham/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 ticked" }));
    await waitFor(() => expect(control.added).toEqual([
      { name: "Hotel Pratham", tripadvisorKey: "g1010180-d3", googleToken: null, links: {} }]));
  });
});
