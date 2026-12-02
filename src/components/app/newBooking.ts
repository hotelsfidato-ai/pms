import { useNavigate } from "react-router";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { mayReach } from "./navigation";

/* ══════════════════════════════════════════════════════════════════
   "+ NEW BOOKING" - ONE OPENER (the owner's plan of 2 December)

   The top bar's button on every Front office screen and the phone bar's
   orange + both call this, and nothing else opens a booking from the
   chrome. Today it opens the New booking page; lane Q's Quick booking
   dialog takes its place by changing the returned function, here, once.

   Null for a role that may not book: New booking's own rule (mayReach), the
   server's BOOK rule, so nobody is offered a door that refuses them.
   ══════════════════════════════════════════════════════════════════ */
export function useNewBooking(): (() => void) | null {
  const role = useRole();
  const code = useUi((s) => s.hotelId);
  const navigate = useNavigate();
  if (!code || !mayReach(role, "/h/:code/book")) return null;
  return () => navigate(`/h/${code}/book`);
}
