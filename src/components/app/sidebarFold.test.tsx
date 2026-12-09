import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { useUi } from "@/lib/ui";
import { TooltipProvider } from "@/components/ui";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import { Sidebar } from "./Sidebar";

/* ══════════════════════════════════════════════════════════════════
   A MENU SECTION OPENS AND FOLDS ON THE FIRST CLICK (D27-316 (3))

   Laundry (Housekeeping's, since the modules of 9 December) starts folded
   because of what it IS, not because anything was stored. The toggle used to
   flip the STORED value, which is unset for a person who has never touched
   it, so the first click said "folded" again and nothing moved. The toggle
   now follows the state on screen: whatever is shown, the click shows the
   other.
   ══════════════════════════════════════════════════════════════════ */

function menu(at = "/h/AGR/stores") {
  signedIn({
    scope: {
      staffId: "33333333-3333-3333-3333-333333333333", email: "o@fidato.in", fullName: "O",
      isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "owner" }],
    },
  });
  useUi.setState({ hotelId: "AGR", foldedSections: {}, sidebarPinned: false });
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><MemoryRouter initialEntries={[at]}><Sidebar /></MemoryRouter></TooltipProvider>
    </QueryClientProvider>,
  );
}
const section = (name: RegExp) => screen.getByRole("button", { name });
const shown = (name: RegExp) => section(name).getAttribute("aria-expanded");

beforeEach(() => { try { localStorage.clear(); } catch { /* none */ } });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a menu section's first click", () => {
  it("opens a section that came folded", () => {
    menu("/h/AGR/housekeeping");
    expect(shown(/^Laundry/)).toBe("false");
    fireEvent.click(section(/^Laundry/));
    expect(shown(/^Laundry/)).toBe("true");
    fireEvent.click(section(/^Laundry/));
    expect(shown(/^Laundry/)).toBe("false");
  });

  it("never folds a module's one section (the banquet, 9 December)", () => {
    menu("/h/AGR/banquet/setup");
    expect(shown(/^Banquet/)).toBe("true");
  });

  it("folds a section that came open, on the first click", () => {
    menu("/h/AGR/folios");
    const open = /^Finance/;
    expect(shown(open)).toBe("true");
    fireEvent.click(section(open));
    expect(shown(open)).toBe("false");
    fireEvent.click(section(open));
    expect(shown(open)).toBe("true");
  });
});

describe("the module's menu (9 December)", () => {
  it("draws the Front office's groups, all open, and nothing of another module", () => {
    menu("/h/AGR/stay");
    for (const name of ["Home", "Rooms and calendar", "Bookings", "Guests in house", "Night audit", "Reports", "Setup"]) {
      expect(shown(new RegExp(`^${name}`)), name).toBe("true");
    }
    expect(screen.queryByRole("button", { name: /^Finance/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Lodging tax" })).toBeNull();
    expect(screen.getByRole("link", { name: "Manager report" })).toBeTruthy();
  });

  it("keeps the module it came from on All reports, which heads each module's Reports", () => {
    menu("/h/AGR/folios");
    cleanup();
    menu("/reports");
    expect(screen.getByRole("link", { name: "Lodging tax" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All reports" }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: "Manager report" })).toBeNull();
  });
});
