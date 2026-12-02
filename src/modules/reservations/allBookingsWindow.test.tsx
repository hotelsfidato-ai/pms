import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import { BUSINESS_DATE } from "@/data/repositories";
import { addDays } from "@/lib/format";
import ReservationsPage from "./pages/Reservations";
import { searchBookingsFor } from "@/modules/reservations";

/* THE OWNER'S D27-387 (2 November, the load test): All bookings opens on the
   last 90 days and everything ahead, and a search still reaches every booking
   ever made. Every booking was 64 s and 3.7 MB at a hotel three years in. */

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("All bookings", () => {
  it("opens on the last 90 days, asks every booking when searched, and from the date chosen", async () => {
    startSignedIn();
    const asked: string[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (path: string) => {
      if (path.includes("/stays")) asked.push(path);
      return path.includes("/stays") ? [] : new Promise(() => {});
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider>
          <MemoryRouter initialEntries={["/h/5EL/reservations"]}>
            <Routes><Route path="/h/:code/reservations" element={<ReservationsPage />} /></Routes>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(asked).toContain(`/api/hotels/5EL/stays?since=${addDays(BUSINESS_DATE, -90)}`));

    fireEvent.change(screen.getByLabelText("Search bookings"), { target: { value: "Joshi" } });
    await waitFor(() => expect(asked).toContain("/api/hotels/5EL/stays?q=joshi"));

    fireEvent.change(screen.getByLabelText("Search bookings"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Leaving from"), { target: { value: "2025-01-01" } });
    await waitFor(() => expect(asked).toContain("/api/hotels/5EL/stays?since=2025-01-01"));
    expect(asked.some((u) => u.endsWith("/stays")), "every booking ever, unasked").toBe(false);
  });
});

/* PAT-12 (D27-400): the tab and the date are kept in the address, so Back
   and a reload keep them - never the search, which holds names and phones
   (the owner's privacy rule). UXF-28: a guest opened from Guests arrives as
   the search, handed in memory. UXF-17: New booking in the title row. */
describe("All bookings' filters", () => {
  const where: { search: string } = { search: "" };
  const Probe = () => { where.search = useLocation().search; return null; };
  const open = (path: string) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes><Route path="/h/:code/reservations" element={<><ReservationsPage /><Probe /></>} /></Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );

  it("keeps the tab and the date in the address, and never the search", async () => {
    startSignedIn();
    const asked: string[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (path: string) => {
      if (path.includes("/stays")) asked.push(path);
      return path.includes("/stays") ? [] : new Promise(() => {});
    });
    open("/h/5EL/reservations?tab=in-house&since=2025-01-01");
    await waitFor(() => expect(asked).toContain("/api/hotels/5EL/stays?since=2025-01-01"));
    expect(screen.getByRole("button", { name: /In house/, pressed: true })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Checked out/ }));
    await waitFor(() => expect(where.search).toBe("?tab=checked-out&since=2025-01-01"));
    fireEvent.change(screen.getByLabelText("Search bookings"), { target: { value: "Joshi 98765" } });
    await waitFor(() => expect(asked).toContain(`/api/hotels/5EL/stays?q=${encodeURIComponent("joshi 98765")}`));
    expect(where.search).not.toMatch(/joshi|98765/i);
    expect(screen.getByRole("link", { name: "New booking" }).getAttribute("href")).toBe("/h/5EL/book");
  });

  it("opens with a guest handed from the Guests list as the search", async () => {
    startSignedIn();
    vi.spyOn(apiModule, "api").mockImplementation(async (path: string) =>
      (path.includes("/stays") ? [] : new Promise(() => {})) as never);
    searchBookingsFor("Asha Rao");
    open("/h/5EL/reservations");
    expect((screen.getByLabelText("Search bookings") as HTMLInputElement).value).toBe("Asha Rao");
    expect(where.search).toBe("");
  });
});
