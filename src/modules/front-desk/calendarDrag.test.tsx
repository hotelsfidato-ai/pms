import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import App from "@/App";
import { useSession } from "@/lib/session";
import * as operations from "@/modules/front-desk/data/operations";
import { dropOutcome, moveRefusal, type Grab } from "@/modules/front-desk/flows/calendarDrag";
import { addDays, type ChartBar, type ChartRoom } from "@/modules/front-desk/data/stayview";
import type { Stay } from "@/data/repositories";
import type { Role } from "@/lib/permissions";
import { AGRA_HOTEL, HOTEL, go, signedIn, startSignedIn } from "@/test/app";

/* ══════════════════════════════════════════════════════════════════
   DRAG ON THE CALENDAR (the owner's D22D-2, migration 346)

   A switch per hotel, off. On: a drag only OPENS the dialog the menu opens,
   filled in - New booking across empty nights, Move room for a bar dropped
   on another row (with the booking's OWN dates, never the column grabbed:
   the Yanolja trap), Change dates for a bar's end. Nothing is saved by a
   drop. Off: the Calendar exactly as it was.

   The demo fortnight from 25 August (fixtures): 209 is empty; Meera Iyer
   is due in to 203 on the 27th for three nights; Imran Shaikh is in 208
   from the 27th to the 30th; Ritu Chavan's booking in 210 is cancelled.
   ══════════════════════════════════════════════════════════════════ */

/* New booking's opener, watched: what it is opened ON is this screen's job;
   that Quick booking starts on it (and its Cancel saves nothing) is
   reservations' quickBooking.test.tsx. */
const opened = vi.hoisted(() => [] as unknown[]);
vi.mock("@/modules/reservations", async (real) => ({
  ...(await real<typeof import("@/modules/reservations")>()),
  useQuickBooking: () => ({ open: (start: unknown) => { opened.push(start); } }),
}));

/* jsdom lays nothing out: the element "under the pointer" is set by hand. */
let under: Element | null = null;
const realElementsFromPoint = document.elementsFromPoint;

const dragSwitch = (on: boolean) => useSession.setState((s) => ({
  hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...h.deskRules, calendarDrag: on } as never })),
}));

beforeEach(() => {
  startSignedIn();
  go(`/h/${HOTEL}/calendar`);
  document.elementsFromPoint = () => (under ? [under] : []);
  opened.length = 0;
  /* A touch on a bar opens its tip, which measures itself; jsdom has no ResizeObserver. */
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.elementsFromPoint = realElementsFromPoint;
  under = null;
});

const night = (room: string, i: number) =>
  document.querySelector(`[data-room-row="${room}"] [data-night="${i}"]`)!;
const bar = (id: string) => document.querySelector(`[data-booking-bar="${id}"]`)!;
const calendar = async () => {
  render(<App />);
  await waitFor(() => expect(document.querySelectorAll("[data-room-row]")).toHaveLength(17), { timeout: 15000 });
};

/** Press on `from`, pass over each of `overs`, let go. */
function drag(from: Element, overs: Element[], pointerType = "mouse") {
  fireEvent.pointerDown(from, { button: 0, pointerType, clientX: 0, clientY: 0 });
  overs.forEach((o, i) => {
    under = o;
    fireEvent.pointerMove(window, { pointerType, clientX: (i + 1) * 40, clientY: 0 });
  });
  fireEvent.pointerUp(window, { pointerType });
}

const box = (label: string) =>
  screen.getByLabelText((t) => t === label || t === `${label}*`, { selector: "input,select" }) as HTMLInputElement;

describe("drag on the calendar, switched on", () => {
  beforeEach(() => dragSwitch(true));

  it("across empty nights of a room opens New booking on that room, arrival and departure", async () => {
    await calendar();
    drag(night("209", 1), [night("209", 2), night("209", 3)]);
    await waitFor(() => expect(opened).toEqual([{ hotelId: HOTEL, room: "209", date: "2026-08-26", to: "2026-08-29" }]));
    /* Backwards is the same nights. */
    drag(night("209", 3), [night("209", 1)]);
    await waitFor(() => expect(opened).toHaveLength(2));
    expect(opened[1]).toEqual(opened[0]);
  });

  it("a bar dropped on another room's row opens Move room with that room and the booking's own night", async () => {
    const move = vi.spyOn(operations, "moveRoom");
    await calendar();
    /* Grabbed in the middle (the 28th), dropped on 209's 28th. */
    drag(bar("stay-67"), [night("209", 3)]);
    const dialog = await screen.findByRole("dialog", { name: "Move Meera Iyer" });
    expect((within(dialog).getByPlaceholderText("Or type the room number") as HTMLInputElement).value).toBe("209");
    /* Her own first night, the 27th - never the 28th the bar was held by. */
    expect(box("From which night").value).toBe("2026-08-27");
    expect(move).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(move).not.toHaveBeenCalled();
  });

  it("the end of a bar opens Change dates with the new departure, and saves nothing", async () => {
    const amend = vi.spyOn(operations, "amendStay");
    await calendar();
    drag(bar("stay-70").querySelector("[data-bar-end]")!, [night("208", 5), night("208", 6)]);
    const dialog = await screen.findByRole("dialog", { name: "Amend Imran Shaikh" });
    expect(box("Arrival").value).toBe("2026-08-27");
    expect(box("Departure").value).toBe("2026-09-01");
    expect(within(dialog).getByText("3 → 5 nights")).toBeTruthy();
    expect(amend).not.toHaveBeenCalled();
  });

  it("a drop on a cancelled booking does nothing and says why in one line", async () => {
    await calendar();
    drag(bar("stay-cancelled"), [night("209", 2)]);
    expect(await screen.findByText("This booking is cancelled or void.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape during a drag drops nothing", async () => {
    await calendar();
    fireEvent.pointerDown(night("209", 1), { button: 0, pointerType: "mouse", clientX: 0 });
    under = night("209", 3);
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 40 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    /* Let go back on the night it started: that is not a click either. */
    fireEvent.click(night("209", 1));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).toEqual([]);
  });

  it("keeps the chart scrolling while the pointer is held near its edge", async () => {
    await calendar();
    const chart = night("209", 1).closest(".overflow-auto") as HTMLElement;
    chart.getBoundingClientRect = () => ({ left: 0, right: 1000, top: 0, bottom: 500, width: 1000, height: 500 }) as DOMRect;
    const scrolled = vi.fn();
    chart.scrollBy = scrolled as never;
    fireEvent.pointerDown(night("209", 1), { button: 0, pointerType: "mouse", clientX: 500, clientY: 250 });
    under = night("209", 2);
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 500, clientY: 495 });
    await new Promise((r) => setTimeout(r, 200));
    expect(scrolled).toHaveBeenCalledWith(0, 14);
    fireEvent.keyDown(window, { key: "Escape" });
    const calls = scrolled.mock.calls.length;
    await new Promise((r) => setTimeout(r, 100));
    expect(scrolled.mock.calls.length).toBe(calls);
  });

  it("on a touch screen a long press starts the drag; a finger that moves at once scrolls instead", async () => {
    await calendar();
    drag(bar("stay-67"), [night("209", 3)], "touch");
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.pointerDown(bar("stay-67"), { button: 0, pointerType: "touch", clientX: 0, clientY: 0 });
    await new Promise((r) => setTimeout(r, 600));
    under = night("209", 3);
    fireEvent.pointerMove(window, { pointerType: "touch", clientX: 40, clientY: 0 });
    fireEvent.pointerUp(window, { pointerType: "touch" });
    expect(await screen.findByRole("dialog", { name: "Move Meera Iyer" })).toBeTruthy();
  });

  it("gives nobody a new right: housekeeping, who may not book or move, has nothing to drag", async () => {
    signedIn({ scope: {
      staffId: "44444444-4444-4444-4444-444444444444", email: "housekeeping@fidato.in",
      fullName: "housekeeping", isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "housekeeping" as Role }],
    } });
    dragSwitch(true);
    await calendar();
    expect(document.querySelectorAll("[data-bar-end]")).toHaveLength(0);
    drag(bar("stay-67"), [night("209", 3)]);
    drag(night("209", 1), [night("209", 3)]);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).toEqual([]);
  });
});

describe("drag on the calendar, switched off (every hotel, until it is switched on)", () => {
  it("is the Calendar as it was: no drag marks, no handles, a drag opens nothing, a click still books", async () => {
    dragSwitch(false);
    await calendar();
    expect(document.querySelectorAll("[data-night]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-bar-end]")).toHaveLength(0);
    const cell = screen.getByRole("button", { name: "Book room 209 on 2026-08-26" });
    const other = screen.getByRole("button", { name: "Book room 209 on 2026-08-28" });
    drag(cell, [other]);
    drag(bar("stay-67"), [other]);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(opened).toEqual([]);

    fireEvent.click(cell);
    expect(opened).toEqual([{ hotelId: HOTEL, room: "209", date: "2026-08-26" }]);
  });
});

/* ── The drop's rule, alone ─────────────────────────────────────────── */

const DATES = Array.from({ length: 14 }, (_, i) => addDays("2026-08-25", i));
const stay = (over: Partial<Stay>): Stay => ({
  id: "s", hotelId: "h", reference: "R", guest: "G", roomNumber: "203", roomType: "Superior", source: null,
  ratePlan: "EP", arrival: "2026-08-27", departure: "2026-08-30", nights: 3, adults: 2, children: 0,
  status: "due-in", isDayUse: false, isComplimentary: false, rackTariff: null, offeredTariff: 3000,
  isVip: false, isSingleLady: false, businessSource: null, marketSegment: null, salesPerson: null, ...over,
} as Stay);
const barOf = (s: Stay, tone: ChartBar["tone"] = "confirmed"): ChartBar =>
  ({ stay: s, startIndex: 2, span: 3, tone, clippedStart: false, clippedEnd: false, balance: undefined });
const room = (bars: ChartBar[]): ChartRoom => ({ number: "209", bars } as ChartRoom);

describe("what a drop opens", () => {
  it("a move carries the stay and the new room, never a date from where it was grabbed", () => {
    const b = barOf(stay({}));
    const out = dropOutcome({ kind: "move", room: "203", bar: b }, { room: "209", night: 3 }, DATES, undefined);
    expect(out).toEqual({ open: "move", stay: b.stay, room: "209" });
    expect(dropOutcome({ kind: "move", room: "203", bar: b }, { room: "203", night: 6 }, DATES, undefined)).toBeNull();
  });

  it("refuses a checked-out, cancelled or no-show bar in one line, and a move the menu refuses in its words", () => {
    const g = (b: ChartBar): Grab => ({ kind: "move", room: "203", bar: b });
    const at = { room: "209", night: 3 };
    expect(dropOutcome(g(barOf(stay({ status: "checked-out" }), "departed")), at, DATES, undefined))
      .toEqual({ refuse: "They have checked out: this stay is over." });
    expect(dropOutcome(g(barOf(stay({ status: "cancelled" as Stay["status"] }), "void")), at, DATES, undefined))
      .toEqual({ refuse: "This booking is cancelled or void." });
    expect(dropOutcome({ kind: "stretch", room: "203", bar: barOf(stay({ status: "no-show" }), "no-show") },
      { room: "203", night: 8 }, DATES, undefined)).toEqual({ refuse: "This stay is over." });
    expect(moveRefusal(stay({ status: "tentative" as Stay["status"] })))
      .toBe("Only a confirmed booking with a room can be moved.");
    expect(moveRefusal(stay({ roomNumber: "" }))).toBe("They have no room yet - give them one with Assign room.");
    expect(moveRefusal(stay({ status: "in-house" }))).toBeNull();
  });

  it("a new booking covers only empty nights; a stretch moves the departure, back to one night at least", () => {
    const taken = room([barOf(stay({}))]);
    expect(dropOutcome({ kind: "create", room: "209", night: 0 }, { room: "209", night: 1 }, DATES, taken))
      .toEqual({ open: "book", room: "209", arrival: "2026-08-25", departure: "2026-08-27" });
    expect(dropOutcome({ kind: "create", room: "209", night: 0 }, { room: "209", night: 3 }, DATES, taken))
      .toEqual({ refuse: "Room 209 is booked on some of those nights." });
    const b = barOf(stay({}));
    expect(dropOutcome({ kind: "stretch", room: "203", bar: b }, { room: "203", night: 0 }, DATES, undefined))
      .toEqual({ open: "amend", stay: b.stay, departure: "2026-08-28" });
    expect(dropOutcome({ kind: "stretch", room: "203", bar: b }, { room: "203", night: 4 }, DATES, undefined)).toBeNull();
  });
});
