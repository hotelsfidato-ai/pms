import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { AGRA_HOTEL, signedIn, startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import { GuestsPage } from "@/modules/guests/pages/Guests";
import * as reservations from "@/modules/reservations";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS LIST IS NO DEAD END (UXF-28, D27-400)

   A row opens All bookings searching that guest - the name handed in
   memory, never in the address (PAT-12). A search of digits asks the
   server for the guests whose phone holds them; the list carries no phone.
   ══════════════════════════════════════════════════════════════════ */

const GUEST = { id: "asha rao", guestId: "g-1", name: "Asha Rao", stays: 2, nights: 4, lastStay: null, nextStay: null,
  totalSpend: 9000, openBalance: 0, sources: ["Walk-in"], possibleDuplicate: false };

const asked: string[] = [];
beforeEach(() => {
  startSignedIn();
  asked.length = 0;
  vi.spyOn(apiModule, "api").mockImplementation((async (path: string) => {
    asked.push(path);
    if (path.includes("/guests")) return [GUEST];
    if (path.includes("/stays")) return [];
    return new Promise(() => {});
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TooltipProvider>
      <MemoryRouter initialEntries={["/guests"]}>
        <Routes>
          <Route path="/guests" element={<GuestsPage />} />
          <Route path="/h/:code/reservations" element={<p>All bookings opened</p>} />
          <Route path="/crm/guests/:id" element={<p>Guest 360 opened</p>} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);

describe("the Guests list", () => {
  it("opens a guest's bookings from the row, searching their name", async () => {
    /* All bookings' half - the handed name as its search - is proved in
       reservations' allBookingsWindow.test.tsx. */
    const handed = vi.spyOn(reservations, "searchBookingsFor");
    open();
    fireEvent.click((await screen.findAllByText("Asha Rao"))[0]!);
    expect(await screen.findByText("All bookings opened")).toBeTruthy();
    expect(handed).toHaveBeenCalledWith("Asha Rao");
  });

  it("opens Guest 360 from the row for the GM, not All bookings (2 December)", async () => {
    signedIn({ scope: { staffId: "22222222-2222-2222-2222-222222222222", email: "gm@fidato.in",
      fullName: "GM", isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "gm" }] } });
    const handed = vi.spyOn(reservations, "searchBookingsFor");
    open();
    fireEvent.click((await screen.findAllByText("Asha Rao"))[0]!);
    expect(await screen.findByText("Guest 360 opened")).toBeTruthy();
    expect(handed).not.toHaveBeenCalled();
  });

  it("shows only the overlapping names from the banner, and every guest again", async () => {
    vi.mocked(apiModule.api).mockImplementation((async (path: string) =>
      (path.includes("/guests") ? [GUEST, { ...GUEST, id: "ravi", guestId: "g-2", name: "Ravi Iyer", possibleDuplicate: true }]
        : new Promise(() => {}))) as never);
    open();
    await screen.findAllByText("Asha Rao");
    fireEvent.click(screen.getByRole("button", { name: "Show only these" }));
    expect(screen.queryAllByText("Asha Rao")).toHaveLength(0);
    expect(screen.getAllByText("Ravi Iyer").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Show every guest" }));
    expect((await screen.findAllByText("Asha Rao")).length).toBeGreaterThan(0);
  });

  it("finds a guest by the phone's digits, however typed", async () => {
    open();
    await screen.findAllByText("Asha Rao");
    fireEvent.change(screen.getByLabelText("Find a guest by name or phone"), { target: { value: "98765 432" } });
    await waitFor(() => expect(asked.some((p) => p.includes("/guests?") && p.endsWith("&phone=98765432"))).toBe(true));
  });
});
