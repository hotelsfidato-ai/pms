import { Link, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { getModules } from "@/data/repositories";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui";
import { PLACE_NAMES, sidebarFor, spaceOf, spacesFor, type Space } from "./navigation";

/* ══════════════════════════════════════════════════════════════════
   THE PLACE SWITCHER (D27-249, D27-256; five places since 2 December):
   Front office · Restaurant · Reports · Back office · Setup. In the top bar:
   the five in a row from 1536px; below that one button naming the place you
   are in, which opens the list (five names beside the search, New booking
   and the account do not fit a 1280px desk with the menu open, or a phone). Drawn only for somebody with two places or
   more - the waiter, the chef and the kitchen manager have the Restaurant
   alone.
   ══════════════════════════════════════════════════════════════════ */

export function SpaceSwitcher({ className }: { className?: string }) {
  const role = useRole();
  const hotelId = useUi((s) => s.hotelId);
  const { pathname } = useLocation();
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
  const here = spaceOf(pathname);
  /* Where each one opens: the Dashboard (or the person's own start), else
     the top of that place's menu - All reports, the console's first page. */
  const home = (space: Space) => space === "front" ? "/"
    : sidebarFor(role, hotelId, modules.data, space)[0]?.items[0]?.to ?? "/";

  return (
    <div className={className}>
      <nav aria-label="Places" className="hidden 2xl:flex rounded-full p-0.5 bg-grey-100">
        {spaces.map((space) => (
          <Link key={space} to={home(space)}
            aria-current={space === here ? "page" : undefined}
            className={cn(
              "flex items-center justify-center whitespace-nowrap rounded-full font-medium h-8 px-3 text-sm",
              "transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-orange",
              space === here ? "bg-white text-ink-900 shadow-sm" : "text-grey-600 hover:text-ink-900",
            )}>
            {PLACE_NAMES[space]}
          </Link>
        ))}
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Place: ${PLACE_NAMES[here]}. Change place`}
            className="2xl:hidden flex items-center gap-1 h-11 lg:h-9 px-3 rounded-full bg-grey-100
                       text-sm font-medium text-ink-900 whitespace-nowrap
                       focus-visible:outline-2 focus-visible:outline-brand-orange">
            {PLACE_NAMES[here]}
            <ChevronDown className="size-3.5 text-grey-500" aria-hidden />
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
