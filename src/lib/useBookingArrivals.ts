import { useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { dateCompact } from "@/lib/format";
import { useLive } from "@/lib/useLiveOrders";
import { toast } from "@/components/ui";
import { BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   A BOOKING ARRIVING (the owner, 2 December; lane A)

   When a booking comes in - the channel manager, the website/CRS, another
   desk, a group - the desk sees a toast "New booking · guest · dates · room
   type" with Open, the booking lists read again, and the booking's bar,
   room tile or room-type cells on Rooms and Calendar flash once (orange to
   white, 600ms; under reduced motion the colour alone, theme.css).

   ONE stream, from the app shell, for the desk (whoever may make a booking -
   the server's own rule, routes/live.ts). Not on the restaurant's Terminal
   or the Kitchen's wall screen; the guest's pages have no shell. The
   person's own booking is not toasted - they just made it - but it still
   refreshes and flashes.

   ponytail: its own stream, beside a live screen's (Housekeeping, Floor),
   so such a tab holds two of the ten a person may open (SEC-21; past ten a
   screen falls back to its poll). One shared stream per tab if desks hit it.
   ══════════════════════════════════════════════════════════════════ */

export interface ArrivedBooking {
  id: string;
  reference: string;
  /** Null for a role that does not read guests' names (D27-153). */
  guest: string | null;
  arrival: string;
  departure: string;
  roomType: string;
  room: string | null;
  source: string | null;
  mine: boolean;
}

/** What a new booking changes: every booking list, Rooms, Calendar, the
    bell. Prefixes, matched element by element (useLiveOrders.ts). */
const LISTS = [["stays"], ["stay-view"], ["stay-view-counts"], ["arrivals"],
  ["notifications"], ["groups"], ["today-snapshot"]];

export const FLASH_MS = 600;

/** The booking's bar (Calendar), its room's tile when the guest is in it
    today (Rooms; not the room picker's tiles), or - with no room yet - its
    room type's free-room cells over its nights (Calendar). Whatever of that
    is on screen flashes once; nothing on screen, nothing happens. */
export function flashBooking(b: ArrivedBooking, today: string): void {
  const q = (v: string) => JSON.stringify(v);
  const at = [`[data-booking-bar=${q(b.id)}]`];
  if (b.room && b.arrival <= today && today < b.departure) {
    at.push(`[data-room-tile=${q(b.room)}]:not([data-room-tiles] *)`);
  }
  if (!b.room) {
    const d = new Date(`${b.arrival}T00:00:00Z`);
    for (let i = 0; i < 31 && d.toISOString().slice(0, 10) < b.departure; i += 1) {
      at.push(`[data-type-day=${q(`${b.roomType}|${d.toISOString().slice(0, 10)}`)}]`);
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  for (const el of document.querySelectorAll<HTMLElement>(at.join(","))) {
    el.classList.add("booking-flash");
    setTimeout(() => el.classList.remove("booking-flash"), FLASH_MS);
  }
}

export function useBookingArrivals(): void {
  const hotelId = useUi((s) => s.hotelId);
  const role = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fast = /^\/pos\/[^/]+\/(terminal|kitchen)/.test(useLocation().pathname);

  useLive(can(role, "create", "reservation") && !fast ? hotelId : null, "bookings", [], (event, data) => {
    if (event !== "bookings") return;
    const { total, bookings } = JSON.parse(data) as { total: number; bookings: ArrivedBooking[] };

    /* Read again, then flash what the new reading drew. */
    void Promise.all(LISTS.map((queryKey) => qc.invalidateQueries({ queryKey })))
      .then(() => requestAnimationFrame(() => bookings.forEach((b) => flashBooking(b, BUSINESS_DATE))));

    const theirs = bookings.filter((b) => !b.mine);
    const first = theirs[0];
    if (!first) return;
    const count = total - (bookings.length - theirs.length);
    const name = (b: ArrivedBooking) => b.guest ?? "A guest";
    const dates = (b: ArrivedBooking) => `${dateCompact(b.arrival)} - ${dateCompact(b.departure)}`;
    /* One guest's rooms (a group) are one booking to the desk. */
    const one = count === theirs.length && theirs.every((b) =>
      b.guest === first.guest && b.arrival === first.arrival && b.departure === first.departure);
    const open = {
      label: "Open",
      onClick: () => navigate(`/h/${hotelId}/reservations${one ? `?res=${first.id}` : ""}`),
    };
    if (one) {
      const types = [...new Set(theirs.map((b) => b.roomType))].join(", ");
      toast.info(`New booking · ${name(first)}`,
        `${dates(first)} · ${types}${theirs.length > 1 ? ` · ${theirs.length} rooms` : ""}`,
        { action: open, duration: 8000 });
    } else {
      toast.info(`${count} new bookings`,
        theirs.slice(0, 3).map((b) => `${name(b)} · ${dates(b)}`).join(", ")
          + (count > 3 ? ` and ${count - 3} more` : ""),
        { action: open, duration: 8000 });
    }
  });
}
