import { useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { getModules } from "@/data/repositories";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui";
import { PLACE_NAMES, sidebarFor, spaceOf, spacesFor, type Space } from "./navigation";

/* ══════════════════════════════════════════════════════════════════
   THE MODULE SWITCHER (D27-249; the five places of 2 December became the
   modules on 9 December, M-2): in the top bar, one button naming the module
   you are in, which opens the list of the modules this person has. Always the
   list: eleven names never fit in a row beside the search. Drawn only for
   somebody with two modules or more - the waiter, the chef and the kitchen
   manager have the Restaurant and bar alone.
   ══════════════════════════════════════════════════════════════════ */

/* All reports is every module's: on it, the menu and the switcher stay on
   the module it was opened from. One for the app, so the phone's drawer,
   opened there, agrees with the bar. */
let last: Space = "front";
export function useHere(): Space {
  const { pathname } = useLocation();
  if (pathname !== "/reports") last = spaceOf(pathname);
  return last;
}

export function SpaceSwitcher({ className }: { className?: string }) {
  const role = useRole();
  const hotelId = useUi((s) => s.hotelId);
  const here = useHere();
  const navigate = useNavigate();
  /* The sidebar's own read, so the two never disagree. */
  const modules = useQuery({
    queryKey: ["modules", hotelId],
    queryFn: () => getModules(hotelId),
    enabled: Boolean(hotelId),
    staleTime: 5 * 60_000,
  });
  const spaces = spacesFor(role, hotelId, modules.data);
  if (spaces.length < 2) return null;
  /* Where each one opens: the Dashboard (or the person's own start), else
     the top of that module's menu - the console's first page in Settings. */
  const home = (space: Space) => space === "front" ? "/"
    : sidebarFor(role, hotelId, modules.data, space)[0]?.items[0]?.to ?? "/";

  return (
    /* min-w-0 and the cut: "Stores and purchasing" would push the account
       menu off a 375px phone. */
    <div className={cn("min-w-0", className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Module: ${PLACE_NAMES[here]}. Change module`}
            className="flex items-center gap-1 h-11 lg:h-9 px-3 rounded-full bg-grey-100 min-w-0 max-w-[7.5rem] sm:max-w-none
                       text-sm font-medium text-ink-900 whitespace-nowrap
                       focus-visible:outline-2 focus-visible:outline-brand-orange">
            <span className="truncate">{PLACE_NAMES[here]}</span>
            <ChevronDown className="size-3.5 shrink-0 text-grey-500" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {spaces.map((space) => (
            <DropdownMenuItem key={space} onSelect={() => navigate(home(space))}
              className={cn(space === here && "font-semibold text-ink-900")}>
              {PLACE_NAMES[space]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
