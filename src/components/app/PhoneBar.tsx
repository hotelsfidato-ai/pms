import { NavLink } from "react-router";
import { ClipboardList, Home, LayoutDashboard, Menu, Plus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { mayReach } from "./navigation";
import { useNewBooking } from "./newBooking";

/* ══════════════════════════════════════════════════════════════════
   THE PHONE'S BOTTOM BAR (the owner's plan of 2 December)

   Below 768px: Home · Rooms · + (New booking, the top bar's own opener,
   raised and orange) · Housekeeping · More, which opens this place's whole
   menu in the drawer. Each is drawn only for whoever may open it. The shell
   leaves it out where it would be in the way (the Terminal, the Kitchen's
   wall screen, a person with the Restaurant alone) and on paper, and pads
   the page so nothing hides behind it.
   ══════════════════════════════════════════════════════════════════ */

const LINKS: { label: string; to: string; icon: LucideIcon }[] = [
  { label: "Home", to: "/", icon: LayoutDashboard },
  { label: "Rooms", to: "/h/:code/stay", icon: Home },
  { label: "Housekeeping", to: "/h/:code/housekeeping", icon: ClipboardList },
];

const TAB = "flex-1 flex flex-col items-center justify-center gap-0.5 h-14 text-2xs font-medium";

export function PhoneBar() {
  const role = useRole();
  const code = useUi((s) => s.hotelId);
  const setMobileNavOpen = useUi((s) => s.setMobileNavOpen);
  const newBooking = useNewBooking();
  const link = ({ label, to, icon: Icon }: (typeof LINKS)[number]) => mayReach(role, to) && (
    <NavLink key={to} to={to.replace(":code", code)} end
      className={({ isActive }) => cn(TAB, isActive ? "text-brand-orange-700" : "text-grey-600")}>
      <Icon className="size-5" aria-hidden />
      {label}
    </NavLink>
  );

  return (
    <nav aria-label="Phone bar"
      className="md:hidden print:hidden fixed inset-x-0 bottom-0 z-30 flex items-end bg-white border-t border-grey-200
                 pb-[env(safe-area-inset-bottom)]">
      {link(LINKS[0]!)}
      {link(LINKS[1]!)}
      {newBooking && (
        <div className={TAB}>
          <button type="button" onClick={newBooking} aria-label="New booking"
            className="press -mt-6 size-14 grid place-items-center rounded-full bg-brand-orange-600 text-white shadow-lg
                       focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange">
            <Plus className="size-6" aria-hidden />
          </button>
        </div>
      )}
      {link(LINKS[2]!)}
      <button type="button" onClick={() => setMobileNavOpen(true)} className={cn(TAB, "text-grey-600")}>
        <Menu className="size-5" aria-hidden />
        More
      </button>
    </nav>
  );
}
