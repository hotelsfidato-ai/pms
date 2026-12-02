import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useToastStore } from "@/components/ui";
import { useUi } from "@/lib/ui";
import { signedIn, AGRA_HOTEL } from "@/test/app";
import { useBookingArrivals, FLASH_MS, type ArrivedBooking } from "./useBookingArrivals";

/* ══════════════════════════════════════════════════════════════════
   A BOOKING ARRIVING, on the desk's screen (lane A)
   The stream itself is useLive's (useLiveOrders.ts, tested with the POS);
   here, what the shell does with a `bookings` frame.
   ══════════════════════════════════════════════════════════════════ */

const live = vi.hoisted(() => ({
  calls: [] as Array<{ hotelId: unknown; onEvent?: (event: string, data: string) => void }>,
}));
vi.mock("@/lib/useLiveOrders", () => ({
  useLive: (hotelId: unknown, _t: string, _k: unknown, onEvent?: (e: string, d: string) => void) => {
    live.calls.push({ hotelId, onEvent });
    return { live: true };
  },
}));

const booking = (over: Partial<ArrivedBooking> = {}): ArrivedBooking => ({
  id: "r-1", reference: "FH-AGR-2612-0042", guest: "Asha Rao", arrival: "2026-12-12",
  departure: "2026-12-14", roomType: "Deluxe", room: null, source: "Booking.com", mine: false, ...over,
});

let qc: QueryClient;
function Shell() { useBookingArrivals(); return null; }
const mount = (path = "/h/AGR/stay") => render(
  <QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}><Shell /></MemoryRouter></QueryClientProvider>);
const arrive = (...bookings: ArrivedBooking[]) =>
  live.calls.at(-1)!.onEvent!("bookings", JSON.stringify({ total: bookings.length, bookings }));

beforeEach(() => {
  cleanup();
  live.calls = [];
  useToastStore.setState({ toasts: [] });
  useUi.setState({ hotelId: "AGR" });
  signedIn();
  qc = new QueryClient();
  document.body.innerHTML = "";
});

describe("a booking arriving", () => {
  it("toasts somebody else's booking: guest, dates, room type, and Open", () => {
    mount();
    arrive(booking());
    const [t] = useToastStore.getState().toasts;
    expect(t?.title).toBe("New booking · Asha Rao");
    expect(t?.description).toMatch(/Dec.*Dec · Deluxe$/);
    expect(t?.action?.label).toBe("Open");
  });

  it("says nothing of the person's own booking, but still reads the lists again", () => {
    mount();
    const spy = vi.spyOn(qc, "invalidateQueries");
    arrive(booking({ mine: true }));
    expect(useToastStore.getState().toasts).toEqual([]);
    const keys = spy.mock.calls.map(([f]) => f?.queryKey?.[0]);
    for (const k of ["stays", "stay-view", "arrivals", "notifications"]) expect(keys).toContain(k);
  });

  it("one guest's rooms are one toast; several guests are counted", () => {
    mount();
    arrive(booking(), booking({ id: "r-2", roomType: "Suite" }));
    expect(useToastStore.getState().toasts.map((t) => t.description)).toEqual([expect.stringMatching(/Deluxe, Suite · 2 rooms$/)]);
    useToastStore.setState({ toasts: [] });
    arrive(booking(), booking({ id: "r-3", guest: "Ravi K" }));
    expect(useToastStore.getState().toasts[0]?.title).toBe("2 new bookings");
  });

  it("flashes the booking's bar, its room-type cells with no room, and lets go after 600ms", async () => {
    document.body.innerHTML = `
      <div data-booking-bar="r-1"></div>
      <div data-type-day="Deluxe|2026-12-12"></div><div data-type-day="Deluxe|2026-12-13"></div>
      <div data-type-day="Deluxe|2026-12-14"></div>`;
    mount();
    arrive(booking());
    const lit = () => [...document.querySelectorAll(".booking-flash")].map((e) => e.outerHTML);
    await waitFor(() => expect(lit()).toHaveLength(3));
    expect(lit().join()).not.toContain("2026-12-14");             // the day they leave is not a night
    await waitFor(() => expect(lit()).toHaveLength(0), { timeout: FLASH_MS + 1000 });
  });

  it("listens only for the desk, and not on the Terminal", () => {
    mount();
    expect(live.calls.at(-1)!.hotelId).toBe("AGR");
    cleanup();
    mount("/pos/AGR/terminal");
    expect(live.calls.at(-1)!.hotelId).toBeNull();
    cleanup();
    signedIn({ scope: { staffId: "s", email: "w@x", fullName: "W", isGroupAdmin: false,
      hotels: [{ hotelId: AGRA_HOTEL, role: "pos" }] } });
    mount();
    expect(live.calls.at(-1)!.hotelId).toBeNull();
  });

  it("under reduced motion the flash is the colour alone (theme.css)", () => {
    const css = readFileSync(join(__dirname, "..", "styles", "theme.css"), "utf8");
    expect(css).toMatch(/\.booking-flash::after \{[^}]*animation: fidato-fade-out 600ms/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.booking-flash::after \{\s*animation: none !important;/);
  });
});
