import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as apiModule from "@/lib/api";
import * as ops from "@/modules/front-desk/data/operations";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import { MoveRoomFlow } from "@/modules/front-desk/flows/MoveRoomFlow";
import { AssignRoomFlow } from "@/modules/front-desk/flows/AssignRoomFlow";
import type { Stay } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   ROOMS AS TILES FOR A MOVE AND AN ASSIGN (UXF-10, UXF-11, D27-400)

   Move asked for a room number from memory; Assign sent the clerk to the
   Calendar to find the guest again in a list of every booking. Both now
   show check-in's tiles: the booked type first, the clean ones marked, a
   room that cannot take the guest greyed with why.
   ══════════════════════════════════════════════════════════════════ */

const TILES = [
  { number: "305", type: "Deluxe", allowed: true, reason: undefined, housekeeping: "inspected", label: undefined },
  { number: "306", type: "Deluxe", allowed: false, reason: "Not cleaned yet.", housekeeping: "dirty", label: undefined },
  { number: "401", type: "Suite", allowed: true, reason: undefined, housekeeping: "clean", label: undefined },
] as unknown as Awaited<ReturnType<typeof ops.assignableRooms>>;

beforeEach(() => {
  startSignedIn();
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  vi.spyOn(ops, "assignableRooms").mockResolvedValue(TILES);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const shown = (ui: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TooltipProvider>{ui}</TooltipProvider>
  </QueryClientProvider>,
);
const tile = (n: string) => document.querySelector(`[data-room-tile="${n}"]`) as HTMLButtonElement;

describe("Move to another room (UXF-11)", () => {
  it("picks the room from tiles - a dirty one greyed, another type said - and moves to it", async () => {
    const moved = vi.spyOn(ops, "moveRoom").mockImplementation(() => new Promise(() => {}));
    const stay = { id: "stay-1", hotelId: "5EL", guest: "A Guest", roomNumber: "210", roomType: "Deluxe",
      arrival: "2026-09-30", departure: "2026-10-03", nights: 3, status: "in-house",
      offeredTariff: null } as unknown as Stay;
    shown(<MoveRoomFlow hotelId="5EL" stay={stay} businessDate="2026-09-30" open onOpenChange={() => {}} />);
    await waitFor(() => expect(tile("305")).toBeTruthy());
    /* Greyed with aria-disabled, not disabled (UXF-20): a tap opens the reason and picks nothing. */
    expect(tile("306").getAttribute("aria-disabled"), "a dirty room offered for tonight").toBe("true");
    expect(tile("401").textContent).toContain("Suite (different type)");
    expect(ops.assignableRooms).toHaveBeenCalledWith("5EL", "Deluxe", "2026-09-30", null, "2026-10-03");

    fireEvent.click(tile("305"));
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1));
    expect(moved.mock.calls[0]![2]).toMatchObject({ roomNumber: "305" });
  });
});

describe("Assign room from the guest's panel (UXF-10)", () => {
  const stay = { id: "stay-9", hotelId: "5EL", guest: "Ravi Kumar", roomNumber: "", roomType: "Deluxe",
    arrival: "2026-09-02", departure: "2026-09-04", nights: 2, status: "due-in" } as unknown as Stay;

  it("is for this booking - no list of every booking - and gives the tile picked", async () => {
    const given = vi.spyOn(ops, "assignRoom").mockImplementation(() => new Promise(() => {}));
    shown(<AssignRoomFlow hotelId="5EL" stay={stay} open onOpenChange={() => {}} />);
    await waitFor(() => expect(tile("305")).toBeTruthy());
    expect(screen.queryByText(/Waiting for a room/)).toBeNull();
    expect(ops.assignableRooms).toHaveBeenCalledWith("5EL", "Deluxe", "2026-09-02", "", "2026-09-04");
    /* Arriving on a later day: a room dirty now is cleaned by then. */
    expect(tile("306").getAttribute("aria-disabled")).toBeNull();

    fireEvent.click(tile("305"));
    fireEvent.click(screen.getByRole("button", { name: "Assign the room" }));
    await waitFor(() => expect(given).toHaveBeenCalledWith("5EL", "stay-9", "305"));
  });
});
