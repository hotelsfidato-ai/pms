import type { HomeScreen } from "./api";
import { can, type Role } from "./permissions";

/* ══════════════════════════════════════════════════════════════════
   WHERE A PERSON STARTS

   The owner's decision of 14 September: the GM sets each person's first
   screen after sign-in — Dashboard, Rooms or Calendar — and the person
   can change their own. Stored on the server (087).

   Rooms and Calendar are two screens now, each with its own address. They
   were one "Stay View" with a toggle, and the menu's "Calendar" link went
   to that one address — which opened on Rooms. Clicking "Calendar" did
   not show the calendar.

   One function turns the choice into an address, used by the landing
   after sign-in and by every menu that offers the choice, so the words
   and the destinations cannot drift apart.
   ══════════════════════════════════════════════════════════════════ */

export const HOME_SCREENS: ReadonlyArray<{ value: HomeScreen; label: string }> = [
  /* The owner, 4 December: the desk's first screen when nobody chose one (295). */
  { value: "my-shift", label: "My shift" },
  { value: "dashboard", label: "Dashboard" },
  { value: "rooms", label: "Rooms" },
  { value: "calendar", label: "Calendar" },
];

export const homeScreenLabel = (screen: HomeScreen | undefined): string =>
  HOME_SCREENS.find((s) => s.value === screen)?.label ?? "Dashboard";

/** Who has My shift (the owner, 4 December): reception, the hotel manager,
    the GM, the owner and an administrator - exactly who may make a booking,
    the server's own rule for the page (roleGate.ts MY_SHIFT_NOTE). */
export const seesMyShift = (role: Role): boolean => can(role, "create", "reservation");

/** The address of a person's first screen. The Dashboard needs no
    property; the others do, so without one it is the Dashboard. My shift
    only where this person has it (a GM may pick it for anybody). */
export function homePath(screen: HomeScreen | undefined, code: string | null, role?: Role): string {
  if (!code || !screen || screen === "dashboard") return "/";
  if (screen === "my-shift") return role && seesMyShift(role) ? `/h/${code}/my-shift` : "/";
  return screen === "rooms" ? `/h/${code}/stay` : `/h/${code}/calendar`;
}
