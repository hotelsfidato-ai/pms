import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { useQuickBooking } from "@/modules/reservations";
import { mayReach } from "./navigation";

/* ══════════════════════════════════════════════════════════════════
   "+ NEW BOOKING" - ONE OPENER (the owner's plan of 2 December)

   The top bar's button on every Front office screen and the phone bar's
   orange + both call this, and nothing else opens a booking from the
   chrome. It opens lane Q's Quick booking (one dialog for the whole app,
   QuickBookingProvider in the shell); outside the shell, where there is no
   dialog to open, the New booking page.

   Null for a role that may not book: New booking's own rule (mayReach), the
   server's BOOK rule, so nobody is offered a door that refuses them.
   ══════════════════════════════════════════════════════════════════ */
export function useNewBooking(): (() => void) | null {
  const role = useRole();
  const code = useUi((s) => s.hotelId);
  const navigate = useNavigate();
  const quick = useQuickBooking();
  if (!code || !mayReach(role, "/h/:code/book")) return null;
  return quick ? () => quick.open() : () => navigate(`/h/${code}/book`);
}

/** The N key on every Front office screen, through the same opener. Where a
    page draws lane Q's own New booking button (`data-new-booking`: the
    Dashboard, Calendar, Rooms), that button's handler answers and this one
    stands aside, so one press opens one dialog. Not while typing, with a
    modifier held, or with a dialog open. */
export function useNewBookingKey(open: (() => void) | null) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "n" && e.key !== "N") return;
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat
        || t?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']")
        || document.querySelector("[role='dialog'], [data-new-booking]")) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}
