import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, type ChartBar, type ChartRoom } from "@/modules/front-desk/data/stayview";
import type { Stay } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   DRAG ON THE CALENDAR (the owner's D22D-2, 22 December 2026)

   A per-hotel switch, off everywhere (`deskRules.calendarDrag`). With it
   on, three drags, each of which only OPENS an existing dialog, filled in;
   nothing is saved by a drop, only by the dialog's own confirm:

     across empty nights of a room   New booking, that room, arrival and departure
     a bar onto another room's row   Move room, the new room, the booking's OWN dates
     the end of a bar                Change dates, the new departure

   THE DATES OF A MOVE NEVER COME FROM WHERE THE BAR WAS GRABBED (the
   Yanolja trap, .local/yanolja-audit/REPORT.md: grabbing the middle of a bar
   shifted the stay by a day). A move carries the stay and the room, and the
   Move dialog starts on its own night as from the menu.

   Pointer events, not a package: a mouse drags after 4 px; a touch drags
   after a long press (450 ms held within 8 px), and until then the chart
   scrolls as it always did. The chart scrolls by itself near its edges.
   ══════════════════════════════════════════════════════════════════ */

export type Grab =
  | { kind: "create"; room: string; night: number }
  | { kind: "move"; room: string; bar: ChartBar }
  | { kind: "stretch"; room: string; bar: ChartBar };

/** What is under the pointer: a room's row and a night of the window. */
export interface Spot { room: string; night: number }

export type Outcome =
  | { open: "book"; room: string; arrival: string; departure: string }
  | { open: "move"; stay: Stay; room: string }
  | { open: "amend"; stay: Stay; departure: string }
  | { refuse: string };

/** Why a booking cannot be moved, or null: the guest menu's own words
    (StayActions), one copy for the menu and the drag. */
export function moveRefusal(stay: Stay): string | null {
  const arrived = stay.status === "in-house" || stay.status === "due-out";
  if (arrived || (stay.status === "due-in" && !!stay.roomNumber)) return null;
  if (stay.status === "no-show") return "This stay is over.";
  if (stay.status === "due-in") return "They have no room yet - give them one with Assign room.";
  return "Only a confirmed booking with a room can be moved.";
}

/** A bar a drop does nothing to, and why, in one line. */
function overReason(bar: ChartBar): string | null {
  if (bar.tone === "departed") return "They have checked out: this stay is over.";
  if (bar.tone === "void") return "This booking is cancelled or void.";
  if (bar.tone === "no-show") return "This stay is over.";
  return null;
}

const lastNight = (bar: ChartBar) => bar.startIndex + bar.span - 1;

/** The nights a drag covers, to draw it: the new booking's, the bar's own
    nights on the row it is over, or the bar from its start to the new end. */
export function covered(grab: Grab, spot: Spot): { room: string; from: number; to: number } {
  if (grab.kind === "create") {
    return { room: grab.room, from: Math.min(grab.night, spot.night), to: Math.max(grab.night, spot.night) };
  }
  if (grab.kind === "move") return { room: spot.room, from: grab.bar.startIndex, to: lastNight(grab.bar) };
  return { room: grab.room, from: grab.bar.startIndex, to: Math.max(grab.bar.startIndex, spot.night) };
}

/** What a drop opens, refuses in a line, or null for nothing at all. */
export function dropOutcome(grab: Grab, spot: Spot, dates: string[], room: ChartRoom | undefined): Outcome | null {
  const c = covered(grab, spot);
  if (grab.kind === "create") {
    /* Across empty nights only: the free counts' own test (not a cancelled one). */
    const taken = room?.bars.some((b) => b.tone !== "void" && b.startIndex <= c.to && lastNight(b) >= c.from);
    if (taken) return { refuse: `Room ${grab.room} is booked on some of those nights.` };
    return { open: "book", room: grab.room, arrival: dates[c.from]!, departure: addDays(dates[c.to]!, 1) };
  }
  const { stay } = grab.bar;
  if (grab.kind === "move") {
    if (spot.room === grab.room) return null;
    const why = overReason(grab.bar) ?? moveRefusal(stay);
    return why ? { refuse: why } : { open: "move", stay, room: spot.room };
  }
  const departure = addDays(dates[c.to]!, 1);
  if (departure === stay.departure) return null;
  const why = overReason(grab.bar);
  return why ? { refuse: why } : { open: "amend", stay, departure };
}

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const LONG_PRESS_MS = 450;
const EDGE = 36;
const STEP = 14;
const TICK_MS = 30;

/** The spot under a screen point: the day cell (`data-night`) in its row,
    looking through whatever lies on it - a bar, or the bar's tip, which a
    long press on a phone opens over the very row it is dragged to. */
function spotAt(x: number, y: number): Spot | null {
  const cell = document.elementsFromPoint(x, y)
    .map((e) => e.closest<HTMLElement>("[data-night]")).find(Boolean);
  const row = cell?.closest<HTMLElement>("[data-room-row]");
  return cell && row ? { room: row.dataset.roomRow!, night: Number(cell.dataset.night) } : null;
}

/** The drags, for the Calendar. `on` false: nothing is attached and nothing
    is drawn - the Calendar as it was. */
export function useCalendarDrag({ on, dates, rooms, scroller, onDrop }: {
  on: boolean;
  dates: string[];
  rooms: Map<string, ChartRoom>;
  scroller: React.RefObject<HTMLElement | null>;
  onDrop: (outcome: Outcome) => void;
}) {
  const [preview, setPreview] = useState<{ room: string; from: number; to: number } | null>(null);
  const live = useRef({ dates, rooms, onDrop });
  live.current = { dates, rooms, onDrop };
  const end = useRef<(() => void) | null>(null);
  useEffect(() => () => end.current?.(), []);

  const begin = (grab: Grab, e: ReactPointerEvent) => {
    if (!on || e.button !== 0) return;
    end.current?.();
    const touch = e.pointerType === "touch";
    const x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0;
    let active = false;
    let spot: Spot = { room: grab.room, night: grab.kind === "create" ? grab.night : grab.bar.startIndex };
    let timer: ReturnType<typeof setInterval> | undefined;

    /* Only what this drag reads from a spot: a new booking stays in its
       row, a move takes the row, a stretch takes the night. */
    const follow = () => {
      const at = spotAt(x, y);
      if (!at || (grab.kind === "create" && at.room !== grab.room)) return;
      spot = grab.kind === "move" ? { room: at.room, night: spot.night }
        : grab.kind === "stretch" ? { room: grab.room, night: at.night } : at;
      setPreview(covered(grab, spot));
    };
    const activate = () => {
      active = true;
      setPreview(covered(grab, spot));
      /* Near an edge the chart keeps scrolling while the pointer is held
         still. An interval, not animation frames: a page in a background
         tab or a hidden pane gets no frames. */
      timer = setInterval(() => {
        const box = scroller.current?.getBoundingClientRect();
        if (box && box.width > 0 && scroller.current) {
          const dx = x < box.left + EDGE ? -STEP : x > box.right - EDGE ? STEP : 0;
          const dy = y < box.top + EDGE ? -STEP : y > box.bottom - EDGE ? STEP : 0;
          if (dx || dy) { scroller.current.scrollBy(dx, dy); follow(); }
        }
      }, TICK_MS);
    };
    const press = touch ? setTimeout(activate, LONG_PRESS_MS) : undefined;

    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!active) {
        const far = Math.hypot(x - x0, y - y0) > (touch ? TOUCH_SLOP : MOUSE_SLOP);
        if (far && touch) return stop();      // a scroll, not a drag
        if (far) activate();
      }
      if (active) follow();
    };
    /* Once a touch drag is on, the finger drags the bar, not the page. */
    const hold = (ev: TouchEvent) => { if (active) ev.preventDefault(); };
    const noMenu = (ev: Event) => ev.preventDefault();
    /* The click that follows a drag (dropped, or let go after Escape) is
       not a click on the cell or the bar: swallowed up to the release. */
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    const release = () => setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      if (active) {
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.addEventListener("pointerup", release, { once: true });
      }
      stop();
    };
    const up = () => {
      const was = active;
      stop();
      if (!was) return;
      window.addEventListener("click", swallow, { capture: true, once: true });
      release();
      const { dates: d, rooms: r, onDrop: drop } = live.current;
      const out = dropOutcome(grab, spot, d, r.get(grab.room));
      if (out) drop(out);
    };
    function stop() {
      clearTimeout(press);
      clearInterval(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("touchmove", hold);
      window.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("keydown", key);
      end.current = null;
      setPreview(null);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("touchmove", hold, { passive: false });
    if (touch) window.addEventListener("contextmenu", noMenu);
    window.addEventListener("keydown", key);
    end.current = stop;
  };

  return {
    /** The nights being dragged over, to draw; null when nothing is. */
    preview,
    /** Pointer-down handlers, or undefined with the switch off. */
    onCell: (room: string, night: number) =>
      on ? (e: ReactPointerEvent) => begin({ kind: "create", room, night }, e) : undefined,
    onBar: (room: string, bar: ChartBar) =>
      on ? (e: ReactPointerEvent) => begin({ kind: "move", room, bar }, e) : undefined,
    onBarEnd: (room: string, bar: ChartBar) =>
      on ? (e: ReactPointerEvent) => { e.stopPropagation(); begin({ kind: "stretch", room, bar }, e); } : undefined,
  };
}
