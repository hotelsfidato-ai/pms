import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, within, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import * as operations from "@/modules/front-desk/data/operations";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import { StayDrawer } from "@/modules/front-desk/flows/StayDrawer";
import { StayActions } from "@/modules/front-desk/flows/StayActions";
import { CheckInFlow } from "@/modules/front-desk/flows/CheckInFlow";
import { StayTable, type StayRow } from "@/modules/front-desk/components/StayTable";
import type { Stay } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   WAVE 3, THE FRONT DESK (D27-400)

   UXF-02  just checked in: a calm card with the next steps, no orange
           check-out until the panel is opened again.
   UXF-34  a yes to offers already on record is said, not asked again.
   UXF-29  the stay lists sort by a column.
   UXF-18  an empty list offers the next step.
   Move before arrival from the guest's panel.
   ══════════════════════════════════════════════════════════════════ */

const DUE_IN = {
  id: "stay-1", hotelId: "5EL", reference: "FH-2608-0001", guest: "Asha Kulkarni",
  roomNumber: "204", roomType: "Superior", ratePlan: "CP", arrival: "2026-08-25",
  departure: "2026-08-27", nights: 2, adults: 1, children: 0, status: "due-in",
  nationality: "IN", offeredTariff: 3000, rackTariff: 3500, isComplimentary: false,
} as unknown as Stay;

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TooltipProvider><MemoryRouter>{ui}</MemoryRouter></TooltipProvider>
  </QueryClientProvider>
);

let agreedOn: string | null = null;
beforeEach(() => {
  startSignedIn();
  agreedOn = null;
  /* Every other read waits: these are about the panel's own words. */
  vi.spyOn(apiModule, "api").mockImplementation((() => new Promise(() => {})) as never);
  vi.spyOn(operations, "checkInAllowed").mockResolvedValue({ allowed: true });
  vi.spyOn(operations, "earlyArrival").mockResolvedValue({
    isEarly: false, checkInTime: "14:00", checkOutTime: "11:00", charge: null, lateCharge: null, mayWaive: false,
  } as never);
  vi.spyOn(operations, "assignableRooms").mockResolvedValue([
    { number: "204", type: "Superior", housekeeping: "clean", allowed: true, reason: null, label: null },
  ] as never);
  vi.spyOn(operations, "expressCheckIn").mockImplementation(async () => ({ express: false, offersAgreedOn: agreedOn }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); try { localStorage.clear(); } catch { /* */ } });

describe("just checked in (UXF-02)", () => {
  it("shows the next steps and no Settle and check out, until the panel is opened again", async () => {
    vi.spyOn(operations, "checkIn").mockResolvedValue({ ok: true, data: DUE_IN });
    const panel = (stay: Stay) => wrap(
      <StayDrawer hotelId="5EL" stay={stay} businessDate="2026-08-25"
        status={{ tone: "info", label: "In house" }} onClose={() => {}} />);
    const { rerender } = render(panel(DUE_IN));

    fireEvent.click(await screen.findByRole("button", { name: /^Check in$/ }));
    await screen.findByText("Room 204");
    fireEvent.change(screen.getByLabelText(/Reason for skipping/), { target: { value: "Scanner offline" } });
    const buttons = screen.getAllByRole("button", { name: /Check in/ });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(operations.checkIn).toHaveBeenCalled());

    /* The list reads the stay again: in house now, the same panel open. */
    rerender(panel({ ...DUE_IN, status: "in-house" } as Stay));
    const card = await waitFor(() => {
      const c = document.querySelector("[data-just-checked-in]") as HTMLElement | null;
      expect(c).toBeTruthy();
      return c!;
    });
    expect(card.textContent).toContain("Room 204, in house");
    expect(within(card).getByRole("link", { name: /Print registration card/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Settle and check out/ })).toBeNull();

    /* Opened again (a new panel): the departure's act is back. */
    cleanup();
    render(panel({ ...DUE_IN, status: "in-house" } as Stay));
    expect(await screen.findByRole("button", { name: /Settle and check out/ })).toBeTruthy();
    expect(document.querySelector("[data-just-checked-in]")).toBeNull();
  }, 30000);
});

describe("offers already agreed (UXF-34)", () => {
  const open = async () => {
    render(wrap(<CheckInFlow hotelId="5EL" stay={DUE_IN} businessDate="2026-08-25" />));
    fireEvent.click(await screen.findByRole("button", { name: /^Check in$/ }));
    await screen.findByText("Room 204");
  };

  it("says the day instead of asking again", async () => {
    agreedOn = "2026-08-20";
    await open();
    expect((await waitFor(() => {
      const p = document.querySelector("[data-offers-agreed]");
      expect(p).toBeTruthy();
      return p!;
    })).textContent).toMatch(/^Agreed to offers on /);
    expect(screen.queryByRole("switch", { name: /Guest agreed to offers/ })).toBeNull();
  });

  it("asks, off, when nothing is on record (DPDP)", async () => {
    await open();
    const sw = await screen.findByRole("switch", { name: /Guest agreed to offers/ });
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});

const row = (id: string, roomNumber: string, guest: string, balance?: number) => ({
  ...DUE_IN, id, reference: `R-${id}`, roomNumber, guest, ...(balance === undefined ? {} : { balance }),
}) as unknown as StayRow;

const table = (rows: StayRow[], extra: Partial<Parameters<typeof StayTable>[0]> = {}) => render(wrap(
  <StayTable hotelId="5EL" businessDate="2026-08-25" rows={rows} isLoading={false}
    columns={["room", "guest", "balance"]} emptyTitle="Nobody" emptyBody="Nothing here." {...extra} />));
const rooms = () => [...document.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")!.textContent);

describe("the stay lists sort by a column (UXF-29)", () => {
  it("sorts by room in number order, then the other way, and remembers it", () => {
    table([row("a", "10", "Bose"), row("b", "9", "Iyer"), row("c", "101", "Das")]);
    expect(rooms()).toEqual(["10", "9", "101"]);
    const head = within(document.querySelector("thead")!);
    fireEvent.click(head.getByRole("button", { name: /Room/ }));
    expect(rooms()).toEqual(["9", "10", "101"]);
    fireEvent.click(head.getByRole("button", { name: /Room/ }));
    expect(rooms()).toEqual(["101", "10", "9"]);
    expect(JSON.parse(localStorage.getItem("fidato-stay-sort")!)).toEqual({ by: "room", dir: "desc" });
  });

  it("puts Due out in balance order, a missing balance lowest", () => {
    table([row("a", "1", "A", 500), row("b", "2", "B"), row("c", "3", "C", 4000)]);
    fireEvent.click(within(document.querySelector("thead")!).getByRole("button", { name: /Balance/ }));
    expect(rooms()).toEqual(["2", "1", "3"]);
  });

  it("sorts the phone's cards too, by a Sort by above them (2 December)", () => {
    try { localStorage.removeItem("fidato-stay-sort"); } catch { /* none */ }
    table([row("a", "10", "Bose"), row("b", "9", "Iyer"), row("c", "101", "Das")]);
    const cardRooms = () => [...document.querySelectorAll("[data-stay-cards] > li")]
      .map((li) => (li.textContent ?? "").match(/\d+/)![0]);
    expect(cardRooms()).toEqual(["10", "9", "101"]);
    fireEvent.change(document.getElementById("stay-card-sort")!, { target: { value: "room" } });
    expect(cardRooms()).toEqual(["9", "10", "101"]);
    /* The cards' own; the table's phone list (hidden here) has one too. */
    fireEvent.click(screen.getAllByRole("button", { name: "Sort highest first" })[0]!);
    expect(cardRooms()).toEqual(["101", "10", "9"]);
  });
});

describe("an empty list offers the next step (UXF-18)", () => {
  it("shows the page's action under the words", () => {
    table([], { emptyNext: { to: "/h/5EL/book", label: "New booking" } });
    expect(screen.getByText("Nobody")).toBeTruthy();
    expect(screen.getByRole("link", { name: /New booking/ }).getAttribute("href")).toBe("/h/5EL/book");
  });
});

describe("Move before arrival, from the guest's panel", () => {
  const menu = async (stay: Stay) => {
    render(wrap(<StayActions hotelId="5EL" stay={stay} businessDate="2026-08-25" />));
    fireEvent.keyDown(screen.getByRole("button", { name: /More options/ }), { key: "Enter" });
    return within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Move to another room/ });
  };

  it("is offered for a booking due in that already has a room", async () => {
    expect((await menu(DUE_IN)).getAttribute("aria-disabled")).toBeNull();
  });

  it("points a booking with no room to Assign room", async () => {
    const item = await menu({ ...DUE_IN, roomNumber: "" } as Stay);
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("give them one with Assign room");
  });
});
