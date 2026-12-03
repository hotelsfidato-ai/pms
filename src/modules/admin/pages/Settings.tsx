import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from "react";
import { Link, NavLink, Navigate, useLocation, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { mayReach, sidebarFor } from "@/components/app/navigation";
import { SETTINGS_PAGES, addressOf, type SettingsPage } from "@/components/app/settingsConsole";
import { getModules } from "@/data/repositories";
import { Input, Page, PageHeader, Skeleton } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   THE SETTINGS CONSOLE (D27-249, D27-256): /settings/<group>/<slug>

   Its own space, with its own menu (the sidebar draws the console's groups
   while the address is /settings...). This opens the page at the address,
   from what the services register (settingsConsole.ts), each loaded when it
   is first opened. Anywhere else under /settings - an old tab, a bare group,
   a page this person may not see - goes to the page that answers it, or to
   their first.

   WHO: the route asks `setting` (owner, Admin, GM), and each page its own
   rule, through the menu's own answer (mayReach). The server asks again.

   ONE SHAPE FOR EVERY PAGE (R30, eZee's Configuration): the section list on
   the left - the groups, a search at its top, the open page marked - and
   the page on the right, each scrolling by itself. The list is the Settings
   place's own menu (sidebarFor), so it shows exactly what this person may
   open. On a phone /settings is the list, and a page opens full width under
   a way back to it.
   ══════════════════════════════════════════════════════════════════ */

/* Settings' tabs before the console - the five of 1 October and the eight
   of 30 September - and the page their things are on now. Links out there
   (a refusal, the bell, a bookmark, the commissioning checklist) keep
   opening the right page. */
const MOVED: Record<string, string> = {
  "property": "property/profile",
  "getting-started": "property/profile",
  "rates-and-taxes": "rates/taxes",
  "rooms-and-rates": "rates/taxes",
  "taxes-and-billing": "rates/taxes",
  "operations": "front-desk/times-and-rules",
  "reservations-and-front-desk": "front-desk/times-and-rules",
  "departments": "front-desk/times-and-rules",
  "people": "people/signing-in",
  "people-and-access": "people/signing-in",
  "connections": "connections/modules",
  "modules-and-connections": "connections/modules",
};

type Loaded = SettingsPage & { load: () => Promise<{ default: ComponentType }> };
const PAGES = SETTINGS_PAGES.filter((p): p is Loaded => "load" in p);

/* One lazy component a page, made once: a new one each render would load
   the page again and throw away its state. */
const components = new Map<string, LazyExoticComponent<ComponentType>>();
function componentOf(page: Loaded) {
  const key = addressOf(page);
  let found = components.get(key);
  if (!found) components.set(key, found = lazy(page.load));
  return found;
}

const PHONE = "(max-width: 767px)";
function usePhone() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia?.(PHONE);
      query?.addEventListener?.("change", changed);
      return () => query?.removeEventListener?.("change", changed);
    },
    () => window.matchMedia?.(PHONE).matches ?? false,
  );
}

export default function SettingsConsole() {
  const role = useRole();
  const phone = usePhone();
  const [group = "", slug = ""] = (useParams()["*"] ?? "").split("/");
  const open = PAGES.filter((p) => mayReach(role, addressOf(p)));
  const page = open.find((p) => p.group === group && p.slug === slug);

  if (!page) {
    if (!group && phone) {
      return <Page><PageHeader title="Settings" /><SettingsList /></Page>;
    }
    const moved = slug ? undefined : MOVED[group];
    const to = open.find((p) => `${p.group}/${p.slug}` === moved)
      ?? open.find((p) => !slug && p.group === group)
      ?? open[0];
    return to ? <Navigate to={addressOf(to)} replace /> : null;
  }

  const Component = componentOf(page);
  return (
    <div className="md:flex md:h-full">
      <SettingsList className="max-md:hidden md:w-[17rem] md:shrink-0 md:overflow-y-auto scrollbar-quiet md:border-r md:border-grey-200 md:bg-white md:px-3 md:py-5" />
      {/* Keyed by the page, so another page starts at its top. */}
      <div key={addressOf(page)} className="flex-1 min-w-0 md:overflow-y-auto scrollbar-quiet">
        <Link to="/settings" className="md:hidden flex items-center gap-1.5 px-5 pt-4 text-sm font-medium text-grey-600">
          <ArrowLeft className="size-4" aria-hidden /> All settings
        </Link>
        <Suspense fallback={<Page className="max-w-6xl"><Skeleton className="h-64 w-full" /></Page>}>
          <Component />
        </Suspense>
      </div>
    </div>
  );
}

/** The section list: the Settings place's menu for this person, its groups
    in order, filtered by what is typed (a page's name or its keywords). */
function SettingsList({ className }: { className?: string }) {
  const role = useRole();
  const hotelId = useUi((s) => s.hotelId);
  const modules = useQuery({
    queryKey: ["modules", hotelId],
    queryFn: () => getModules(hotelId),
    enabled: Boolean(hotelId),
    staleTime: 5 * 60_000,
  });
  const [find, setFind] = useState("");
  const q = find.trim().toLowerCase();
  /* The open page's entry in view: the list is longer than the window. */
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    ref.current?.querySelector('a[aria-current="page"]')?.scrollIntoView?.({ block: "nearest" });
  }, [pathname]);
  const sections = sidebarFor(role, hotelId, modules.data, "settings")
    .map((s) => ({ ...s, items: s.items.filter((i) =>
      !q || [i.label, ...(i.keywords ?? [])].some((w) => w.toLowerCase().includes(q))) }))
    .filter((s) => s.items.length > 0);

  return (
    <nav ref={ref} aria-label="Settings pages" className={className}>
      <div className="mb-4">
        <Input type="search" value={find} onChange={(e) => setFind(e.currentTarget.value)}
          placeholder="Find a setting" aria-label="Find a setting"
          leadingIcon={<Search className="size-4" aria-hidden />} />
      </div>
      {q && sections.length === 0 && <p className="px-2.5 text-sm text-grey-500">No setting called that.</p>}
      {sections.map((section) => (
        <div key={section.key ?? section.label} className="mb-4 last:mb-0">
          {section.label && (
            <h2 className="px-2.5 mb-1 text-[11px] uppercase tracking-[0.08em] font-semibold text-grey-500">
              {section.label}
            </h2>
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={({ isActive }) => cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 h-9 max-md:h-12 text-base transition-colors duration-150",
                  isActive ? "bg-grey-100 text-ink-900 font-medium" : "text-grey-700 hover:bg-grey-50 hover:text-ink-900",
                )}>
                  <item.icon className="size-4 shrink-0 text-grey-500" aria-hidden />
                  <span className="truncate">{item.label}</span>
                  {item.notBuilt && <span className="ml-auto text-xs text-grey-500">Not built yet</span>}
                  <ChevronRight className="md:hidden ml-auto size-4 text-grey-400" aria-hidden />
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** /h/:code/settings/:tab - the bell's links name the hotel: the top bar
    takes it, and the tab goes where it went. */
export function SettingsForHotel() {
  const { tab = "" } = useParams();
  return <Navigate to={`/settings/${tab}`} replace />;
}
