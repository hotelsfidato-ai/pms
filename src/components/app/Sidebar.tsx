import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavLink, useLocation } from "react-router";
import { ArrowLeft, ArrowUpRight, ChevronDown, Pin, PinOff, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { flatNavigationFor, sidebarFor, spaceOf, spacesFor, PLACE_NAMES, type NavItem } from "./navigation";
import { Tooltip } from "@/components/ui";
import { getModules } from "@/data/repositories";
import { decidesSomething, listApprovals } from "@/data/repositories/approvals";

/* ══════════════════════════════════════════════════════════════════
   SIDEBAR
   Deep ink rail. Collapses to icons. Contents come from the role's
   permission set, so switching role visibly rebuilds it.
   ══════════════════════════════════════════════════════════════════ */


/* ══════════════════════════════════════════════════════════════════
   WHICH SECTIONS OPEN BY THEMSELVES — the owner's call, 19 September

   Their words: keep the main things as default and let the rest be a
   toggle. Since the five places (2 December) each menu is one place's
   work and short, so only what a property may not even have comes folded:
   the banquet, the laundry and the spa, in the Back office.

   ⚠ NOT A PERMISSION, AND NOT A HIDING PLACE. A folded section is
   still in the menu, still found by "Find a screen", and still reached
   by its address. This only decides how much of the rail a person is
   looking at before they touch anything.

   ⚠ AND A SECTION HOLDING THE SCREEN YOU ARE ON IS NEVER FOLDED. You
   cannot end up on a page whose own place in the menu is hidden from
   you — that is how somebody loses their bearings entirely.

   A section not named here opens. That is deliberate: a service built
   next month appears where somebody can see it, rather than folded
   away by a default nobody wrote. */
const FOLDED_AS_IT_COMES = new Set(["banquet", "laundry", "spa"]);

/* ══════════════════════════════════════════════════════════════════
   THE RAIL THAT OPENS UNDER THE MOUSE (the owner, 2 December: "make the
   sidebar menu compressed, so when I move my mouse to the side it opens")

   Unpinned, on a desktop with a mouse, the page keeps only the icon rail's
   68px. The mouse resting on it 120ms opens the whole menu OVER the page,
   which never moves; it shuts 250ms after the mouse leaves, and at once on
   choosing an item or Esc. Tab into it opens it too.

   It is one menu, not a rail and a copy: the full menu is always drawn,
   clipped to the rail and its words faded out while shut, so nothing
   jumps under the mouse when it opens and a screen reader always hears
   the whole menu. Only transform and opacity move (the navy panel scales
   out from the rail, the words fade in); the clip snaps after the close.
   Reduced motion: theme.css cuts the transitions, so it shows and hides.

   A touch screen has no hover: unpinned there is the icon rail as before,
   and Pin open gives the full one. */
const OPEN_AFTER = 120;
const SHUT_AFTER = 250;
const MOUSE = "(hover: hover) and (pointer: fine)";
/** What fades while the rail is shut (and cannot be clicked). */
const FADE = "transition-opacity duration-[var(--duration-base)] ease-out group-data-[shut]/rail:opacity-0 group-data-[shut]/rail:pointer-events-none";

function useMouse() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia?.(MOUSE);
      query?.addEventListener?.("change", changed);
      return () => query?.removeEventListener?.("change", changed);
    },
    () => window.matchMedia?.(MOUSE).matches ?? true,
  );
}

/** `desktop`: the rail beside the page (AppShell). Without it (the phone's
    drawer) the menu is always full. */
export function Sidebar({ onNavigate, desktop = false }: { onNavigate?: () => void; desktop?: boolean }) {
  const role = useRole();
  const hotelId = useUi((s) => s.hotelId);
  const pinned = useUi((s) => s.sidebarPinned);
  const togglePin = useUi((s) => s.togglePin);
  const mouse = useMouse();
  const rail = desktop && !pinned;
  const hover = rail && mouse;
  /* Today's icon rail: a touch screen, unpinned. */
  const collapsed = rail && !hover;
  const [open, setOpen] = useState(false);
  const shut = hover && !open;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const later = (next: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), ms);
  };
  const close = () => { clearTimeout(timer.current); setOpen(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!hover || !open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [hover, open]);
  const chosen = () => { close(); onNavigate?.(); };
  const folded = useUi((s) => s.foldedSections);
  const toggleSection = useUi((s) => s.toggleSection);
  const location = useLocation();
  /* Undefined until it answers, and navigationFor keeps a section while
     the answer is unknown — hiding it and showing it a moment later makes
     the sidebar jump under somebody's cursor. */
  const modules = useQuery({
    queryKey: ["modules", hotelId],
    queryFn: () => getModules(hotelId),
    enabled: Boolean(hotelId),
    staleTime: 5 * 60_000,
  });

  /* WHAT THIS PERSON WORKS FROM (the clarity plan, step 3) — not
     everything they are allowed. The rest is one search away, and the
     button at the foot of the menu says so. */
  /* THE SPACE'S OWN MENU (D27-249): the address says which, among the ones
     this person has; somebody with one space always sees its menu. */
  const spaces = spacesFor(role, hotelId, modules.data);
  const here = spaceOf(location.pathname);
  const space = spaces.includes(here) ? here : spaces[0]!;
  /* In the Settings console its pages are this menu's (the owner, 9 December:
     "this needs to be inside the side menu"), with Find a setting at its top. */
  const inConsole = space === "settings" && location.pathname.startsWith("/settings");
  /* The Reports place's own search over its reports' names (2 December), and Settings'. */
  const searchable = space === "reports" || inConsole;
  const [find, setFind] = useState("");
  const q = searchable ? find.trim().toLowerCase() : "";
  const sections = sidebarFor(role, hotelId, modules.data, space)
    .map((s) => q ? { ...s, items: s.items.filter((i) =>
      [i.label, ...(i.keywords ?? [])].some((w) => w.toLowerCase().includes(q))) } : s)
    .filter((s) => s.items.length > 0);
  /* What no place of this person's lists: Find a screen's button says so. */
  const listed = new Set(spaces.flatMap((place) => sidebarFor(role, hotelId, modules.data, place))
    .flatMap((s) => s.items.flatMap((i) => [i.to, ...(i.children ?? []).map((c) => c.to)])));
  const hidden = flatNavigationFor(role, hotelId, modules.data).filter((i) => !listed.has(i.to)).length;
  const setCommandOpen = useUi((s) => s.setCommandOpen);
  /* WHAT WAITS ON YOU, ON APPROVALS' ENTRY (UXO-31): the page's own query,
     kept fresh by the bell's half-minute read (NotificationBell) and by every
     decision - no second timer. */
  const approvals = useQuery({
    queryKey: ["approvals", hotelId, "pending"],
    queryFn: () => listApprovals(hotelId, "pending"),
    enabled: Boolean(hotelId) && decidesSomething(role),
  });
  const waiting = approvals.data?.rows?.filter((a) => a.status === "pending" && a.mayDecide).length ?? 0;

  /* The open page's entry in view: the Settings console's menu is longer
     than the window, and a page near its foot opened on the menu's top. */
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector('a[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [location.pathname]);

  const aside = (
    <aside
      data-shut={shut || undefined}
      onPointerEnter={hover ? (e) => { if (e.pointerType !== "touch") later(true, OPEN_AFTER); } : undefined}
      onPointerLeave={hover ? (e) => { if (e.pointerType !== "touch") later(false, SHUT_AFTER); } : undefined}
      onFocus={hover ? () => { clearTimeout(timer.current); setOpen(true); } : undefined}
      onBlur={hover ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); } : undefined}
      className={cn(
        /* No width transition (2 December): animating the width laid the
           whole page out again on every frame, and the tape chart beside
           it shook for 200ms. The fold is now one clean step. */
        "flex flex-col h-full text-white",
        hover
          ? cn("group/rail absolute inset-y-0 left-0 z-40 w-[248px]",
              /* Shut: only the rail's 68px are drawn or clicked. The clip
                 waits for the close to finish; opening, it lifts at once. */
              shut ? "[clip-path:inset(0_180px_0_0)] [transition:clip-path_0s_var(--duration-base)]"
                : "[clip-path:inset(0_-48px_0_0)]")
          : cn("bg-ink-900 shrink-0", collapsed ? "w-[68px]" : "w-[248px]"),
      )}
    >
      {hover && (
        <div aria-hidden className={cn(
          "absolute inset-0 -z-10 bg-ink-900 origin-left",
          "transition-transform duration-[var(--duration-base)] ease-[var(--ease-drawer)]",
          shut ? "scale-x-[calc(68/248)]" : "shadow-[16px_0_32px_-12px_rgb(3_23_40/0.35)]",
        )} />
      )}
      {/* Brand */}
      <div
        className={cn(
          "flex items-center h-14 shrink-0 border-b border-white/8",
          collapsed ? "justify-center px-2" : hover ? "px-5" : "px-4",
        )}
      >
        {collapsed || shut ? (
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="h-7 w-auto"
          >
            <rect width="28" height="28" rx="6" fill="#0B0B0C" />
            <path
              d="M14 7L19.5 14L14 21"
              stroke="white"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg
            width="140"
            height="28"
            viewBox="0 0 140 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-auto brightness-0 invert opacity-95"
          >
            <text
              x="0"
              y="20"
              fontFamily="Inter, system-ui, sans-serif"
              fontSize="20"
              fontWeight="600"
              fill="#0B0B0C"
            >
              Fidato Hotels
            </text>
          </svg>
        )}
      </div>

      {/* Navigation */}
      {/* min-h-0: a flex child keeps its content's height unless told it may
          shrink. The Settings console's menu is longer than the window, so
          without it the menu pushed past the frame and the browser scrolled
          the whole frame to show the open page (the owner, 4 October). */}
      {/* relative: the links' screen-reader words (sr-only, position absolute)
          belong to this scroll box. Without it they hung from <body> at their
          place in the long console menu and made the WINDOW 2,108px tall. */}
      <nav ref={navRef} className="relative flex-1 min-h-0 overflow-y-auto scrollbar-quiet py-3 px-2.5">
        {searchable && !collapsed && (
          <input type="search" value={find} onChange={(e) => setFind(e.currentTarget.value)}
            placeholder={inConsole ? "Find a setting" : "Find a report"} aria-label={inConsole ? "Find a setting" : "Find a report"}
            className={cn("w-full h-9 mb-4 px-2.5 rounded-md bg-white/8 text-base text-white",
              "placeholder:text-on-navy-faint outline-none focus-visible:ring-1 focus-visible:ring-white/40", FADE)} />
        )}
        {q && sections.length === 0 && (
          <p className={cn("px-2.5 text-sm text-on-navy-faint", FADE)}>{inConsole ? "No setting called that." : "No report called that."}</p>
        )}
        {space === "settings" && (
          <ul className="mb-4">
            <SidebarItem
              item={{ label: "Back to front office", to: "/", icon: ArrowLeft, resource: "dashboard" }}
              collapsed={collapsed} hover={hover} shut={shut} currentPath={location.pathname} onNavigate={chosen} />
          </ul>
        )}
        {sections.map((section, i) => {
          const key = section.key ?? section.label ?? `section-${i}`;
          /* The section holding the screen in view is never folded. */
          const holdsCurrent = section.items.some((it) =>
            location.pathname === it.to ||
            (it.matchPrefix && location.pathname.startsWith(it.to.split(":")[0]!)));
          /* A search shows what it found, folded or not. */
          const asItComes = FOLDED_AS_IT_COMES.has(key);
          const isFolded = !collapsed && !holdsCurrent && !q && section.label
            ? (folded[key] ?? asItComes)
            : false;

          return (
            /* Each group set off by a fine rule and a heading in small capitals (the owner, 2 December:
                 "the section header more defined, it is blending with the side bar"). */
            <div key={key} className={cn("mb-4 last:mb-0", i > 0 && section.label && !collapsed && "border-t border-white/10 pt-3")}>
              {section.label && !collapsed && (
                <button
                  type="button"
                  onClick={() => toggleSection(key, isFolded)}
                  aria-expanded={!isFolded}
                  className={cn("w-full flex items-center gap-1 mb-1.5 text-[11px] uppercase tracking-[0.08em]",
                    "font-semibold text-on-navy-muted hover:text-on-navy focus-visible:outline-none",
                    "focus-visible:ring-1 focus-visible:ring-white/40 rounded", hover ? "px-[15px]" : "px-2.5", FADE)}
                >
                  <ChevronDown
                    className={cn("h-3 w-3 shrink-0 transition-transform",
                      isFolded && "-rotate-90")}
                    aria-hidden
                  />
                  <span>{section.label}</span>
                  {/* How many are folded away, so a closed section never
                      reads as an empty one. */}
                  {isFolded && (
                    <span className="ml-auto tabular-nums text-on-navy-faint">
                      {section.items.length}
                    </span>
                  )}
                </button>
              )}
              {section.label && collapsed && i > 0 && (
                <div className="h-px bg-white/8 mx-2 mb-3" />
              )}

              {!isFolded && (
                <ul className="space-y-0.5">
                  {section.items.map((item) => (
                    <SidebarItem
                      key={`${section.label ?? "top"}-${item.label}-${item.to}`}
                      item={item}
                      collapsed={collapsed}
                      hover={hover}
                      shut={shut}
                      currentPath={location.pathname}
                      onNavigate={chosen}
                      count={item.to.endsWith("/approvals") ? waiting : 0}
                    />
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* The way to everything not listed above. Shown whenever the menu
          leaves something out, so a shorter menu never reads as "that
          screen does not exist". */}
      {hidden > 0 && (
        <div className="shrink-0 border-t border-white/8 px-2.5 pt-2.5">
          <button
            type="button"
            onClick={() => { chosen(); setCommandOpen(true); }}
            className={cn(
              "flex items-center gap-2.5 w-full h-9 rounded-md",
              "text-sm text-on-navy-muted hover:text-white hover:bg-white/8",
              "transition-colors duration-150",
              collapsed ? "justify-center px-0" : hover ? "px-4" : "px-2.5",
            )}
            aria-label="Find a screen that is not in your menu"
          >
            <Search className="size-4 shrink-0" />
            {!collapsed && <span className={FADE}>Find a screen</span>}
          </button>
        </div>
      )}

      {/* Pin open / Unpin (was Collapse): pinned, the full menu beside the
          page; unpinned, the rail. Only on the desktop's menu. */}
      {desktop && (
        <div className="shrink-0 border-t border-white/8 p-2.5">
          <button
            type="button"
            onClick={() => { togglePin(); close(); }}
            className={cn(
              "flex items-center gap-2.5 w-full h-9 rounded-md",
              "text-sm text-on-navy-faint hover:text-white hover:bg-white/8",
              "transition-colors duration-150",
              collapsed ? "justify-center px-0" : hover ? "px-4" : "px-2.5",
            )}
            aria-label={pinned ? "Unpin the menu" : "Pin the menu open"}
          >
            {pinned ? <PinOff className="size-4 shrink-0" /> : <Pin className="size-4 shrink-0" />}
            {!collapsed && <span className={FADE}>{pinned ? "Unpin" : "Pin open"}</span>}
          </button>
        </div>
      )}
    </aside>
  );

  /* The rail keeps its 68px in the page whether the menu is open or not:
     open, it lies over the page, which never moves. */
  return hover ? <div className="relative h-full w-[68px] shrink-0 bg-ink-900">{aside}</div> : aside;
}

function SidebarItem({
  item, collapsed, hover = false, shut = false, currentPath, onNavigate, count = 0,
}: {
  item: NavItem;
  collapsed: boolean;
  /** The rail that opens under the mouse: the icon sits where it does shut. */
  hover?: boolean;
  shut?: boolean;
  currentPath: string;
  onNavigate?: () => void;
  /** How many wait on this entry (Approvals): a badge, nothing at 0. */
  count?: number;
}) {
  const Icon = item.icon;

  const isActive = item.matchPrefix
    ? currentPath === item.to || currentPath.startsWith(`${item.to}/`)
    : currentPath === item.to;

  // A parent is "open" when the current route sits inside its group.
  const childActive = item.children?.some(
    (child) => currentPath === child.to || currentPath.startsWith(`${child.to}/`),
  );
  const groupActive = isActive || childActive;

  const link = (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      /* The count said in words, not as a bare figure after the label. */
      {...(count > 0 ? { "aria-label": `${item.label}, ${count} waiting` } : {})}
      className={cn(
        "relative flex items-center gap-2.5 rounded-md text-base font-medium",
        /* A service not built yet takes a second line for its mark
           (D27-87), so its name is never cut to fit it. */
        item.notBuilt && !collapsed ? "min-h-9 py-1.5" : "h-9",
        "transition-colors duration-150",
        collapsed ? "justify-center px-0" : hover ? "pl-[15px] pr-2.5" : "px-2.5",
        groupActive
          ? "bg-white/10 text-white"
          : "text-on-navy-muted hover:text-white hover:bg-white/6",
      )}
    >
      <Icon className="size-[18px] shrink-0" />
      {/* The touch rail's link still has its name, for a screen reader. */}
      {collapsed && <span className="sr-only">{item.label}</span>}
      {!collapsed && (item.notBuilt ? (
        <span className={cn("min-w-0", FADE)}>
          <span className="block truncate">{item.label}</span>
          <span className="block text-xs font-normal text-on-navy-faint">Not built yet</span>
        </span>
      ) : (
        <span className={cn("truncate", FADE)}>{item.label}</span>
      ))}
      {count > 0 && (
        <span className={cn(
          "rounded-full bg-brand-orange-600 text-white text-2xs font-semibold tabular text-center",
          collapsed ? "absolute top-0.5 right-1.5 min-w-4 h-4 px-1 leading-4"
            : shut ? "absolute top-0.5 left-[26px] min-w-4 h-4 px-1 leading-4"
            : "ml-auto min-w-5 h-5 px-1.5 leading-5",
          /* Moving out to the opened menu's edge, it fades in with the words
             rather than standing on the page before the panel reaches it. */
          hover && !shut && "animate-[fidato-fade-in_var(--duration-base)_var(--ease-out)]",
        )}>
          {count > 9 ? "9+" : count}
        </span>
      )}
      {/* A Setup link to another place's screen: it leaves Setup. */}
      {item.leaves && !collapsed && (
        <>
          <ArrowUpRight className={cn("size-3.5 shrink-0 ml-auto text-on-navy-faint", FADE)} aria-hidden />
          <span className="sr-only">(opens in {PLACE_NAMES[item.leaves]})</span>
        </>
      )}
    </NavLink>
  );

  return (
    <li>
      {collapsed ? (
        <Tooltip content={item.notBuilt ? `${item.label} · Not built yet` : item.label} side="right">
          {link}
        </Tooltip>
      ) : (
        link
      )}

      {/* Sub-navigation only unfolds for the section you're actually in. */}
      {!collapsed && groupActive && item.children && item.children.length > 0 && (
        <ul className={cn("mt-0.5 mb-1 pl-3 border-l border-white/10 space-y-0.5", hover ? "ml-6" : "ml-[19px]", FADE)}>
          {item.children.map((child) => {
            const active =
              currentPath === child.to ||
              (child.to !== item.to && currentPath.startsWith(`${child.to}/`));
            return (
              <li key={`${child.label}-${child.to}`}>
                <NavLink
                  to={child.to}
                  onClick={onNavigate}
                  end={child.to === item.to}
                  className={cn(
                    "flex items-center h-8 px-2.5 rounded-md text-sm",
                    "transition-colors duration-150",
                    active
                      ? "text-white bg-white/8"
                      : "text-on-navy-faint hover:text-white hover:bg-white/5",
                  )}
                >
                  {child.label}
                </NavLink>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}