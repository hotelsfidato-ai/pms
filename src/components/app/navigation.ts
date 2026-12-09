import { CheckCircle2, Bell, ClipboardList, MapPin, Palette, type LucideIcon } from "lucide-react";
import { canAccess, type Resource, type Role } from "@/lib/permissions";
import { seesMyShift } from "@/lib/homeScreen";
import { decidesSomething } from "@/data/repositories/approvals";
import { SETTINGS_GROUPS, SETTINGS_PAGES, addressOf, type SettingsPage } from "./settingsConsole";
/* Each service's own menu entries (docs/SERVICE-FOLDERS-PLAN.md). */
import { nav as frontDesk } from "@/modules/front-desk/nav";
import { nav as reservations } from "@/modules/reservations/nav";
import { nav as housekeeping } from "@/modules/housekeeping/nav";
import { nav as inventory } from "@/modules/inventory/nav";
import { nav as guests } from "@/modules/guests/nav";
import { nav as finance } from "@/modules/finance/nav";
import { nav as nightAudit } from "@/modules/night-audit/nav";
import { nav as pos } from "@/modules/pos/nav";
import { nav as banquet } from "@/modules/banquet/nav";
import { nav as stores } from "@/modules/stores/nav";
import { nav as reports } from "@/modules/reports/nav";
import { nav as admin } from "@/modules/admin/nav";
import { nav as channelManager } from "@/modules/channel-manager/nav";
/* The services not built yet: each an explanation page, in the section it
   will belong to, marked "Not built yet" (D27-87, 28 September). */
import { nav as accounting } from "@/modules/accounting/nav";
import { nav as crm } from "@/modules/crm/nav";
import { nav as contracts } from "@/modules/contracts/nav";
import { nav as crs } from "@/modules/crs/nav";
import { nav as guestMessaging } from "@/modules/guest-messaging/nav";
import { nav as guestServices } from "@/modules/guest-services/nav";
import { nav as equipment } from "@/modules/equipment/nav";
import { nav as purchasing } from "@/modules/purchasing/nav";
import { nav as roomSystems } from "@/modules/room-systems/nav";
import { nav as laundry } from "@/modules/laundry/nav";
import { nav as leads } from "@/modules/leads/nav";
import { nav as loyalty } from "@/modules/loyalty/nav";
import { nav as marketing } from "@/modules/marketing/nav";
import { nav as onlineCheckin } from "@/modules/online-checkin/nav";
import { nav as payments } from "@/modules/payments/nav";
import { nav as revenueManagement } from "@/modules/revenue-management/nav";
import { nav as reputation } from "@/modules/reputation/nav";
import { nav as spa } from "@/modules/spa/nav";

/* ══════════════════════════════════════════════════════════════════
   PMS NAVIGATION
   Declared once, filtered by role. The tree is the PMS tree —
   CRS navigation is not reused. The chrome is the brand; the tree is not.
   ══════════════════════════════════════════════════════════════════ */

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** What this entry is about. Names the refusal when access is denied. */
  resource: Resource;
  /** Matches child routes too, e.g. /stay-view */
  matchPrefix?: boolean;
  children?: NavItem[];
  /**
   * Overrides the default "any grant on `resource`" visibility test.
   */
  canSee?: (role: Role) => boolean;
  /** Hidden outside a development build, whatever the role. */
  devOnly?: boolean;
  /**
   * The per-hotel switch this one entry sits behind, where its section does
   * not (Bar stock, D27-367, inside the Restaurant, Inventory and Reports).
   * Absent where that switch is off; kept while the answer is unknown.
   */
  module?: string;
  /**
   * `false` keeps the entry OUT OF THE SIDEBAR while it stays reachable —
   * by "Find a screen" and by its address — for anybody allowed to open
   * it. The owner's rule, 15 September: a shorter menu, nothing lost.
   */
  listed?: false;
  /**
   * Other words people type for this screen — the old name, the trade
   * word, what a guest would say. "Find a screen" matches them, so the
   * glossary's retired words still land somewhere (the clarity plan).
   */
  keywords?: string[];
  /**
   * The roles whose WORKING MENU this entry is in (the clarity plan, step 3).
   * Declared beside the entry by the service that owns it; `sidebarFor`
   * reads the lists assembled below. Absent means nobody's working menu —
   * the roles without one still see it in the full menu.
   */
  workingMenus?: readonly Role[];
  /** A service not built yet: its entry opens the page saying what it will
      do, and the menu and Find a screen mark it "Not built yet" (D27-87). */
  notBuilt?: true;
  /** A Setup link to a screen of another place (↗): it leaves Setup for that place. */
  leaves?: Space;
}

/** True in `vite dev` and in the test runner, false in a production build. */
export const IS_DEV = import.meta.env.DEV;

/** Whether the given role should see this entry at all.
 *
 *  `devOnly` is checked FIRST and is not a permission. A screen that can
 *  create tenants should not be reachable in production because somebody
 *  happens to hold the right role — it should not be there at all. The
 *  route is gated separately in App.tsx, because hiding a link has never
 *  been access control. */
const visible = (role: Role, item: NavItem): boolean => {
  if (item.devOnly && !IS_DEV) return false;
  return item.canSee ? item.canSee(role) : canAccess(role, item.resource);
};


/**
 * Whether a role may REACH a path — the same question the sidebar asks
 * about whether to show its link.
 *
 * ONE predicate, deliberately. The route guard first asked
 * `canAccess(role, resource)` while the sidebar asked whatever the item
 * said, and /admin/properties overrides that with a stricter
 * `can(role, "create", "hotel")` — put there when a read grant leaked
 * that page to the front desk. So the link was hidden and the page was
 * reachable: the exact disagreement a guard exists to remove,
 * reintroduced by the guard.
 *
 * A path with no entry of its own (a record: a stay's bill, a group) takes
 * the rule of the entry that answers for it, `entryFor`. A path no entry
 * covers is REFUSED (the owner's D27-275 part 3): this answered true, so a
 * guarded route whose entry was deleted or renamed opened to every role
 * (MEMORY 227, 375).
 */
export function mayReach(role: Role, path: string, modules?: Record<string, boolean>): boolean {
  const entry = entryFor(path);
  return entry ? visible(role, entry) && switchedOn(entry, modules) : false;
}

/** An entry behind a per-hotel switch (D27-367): off only when the answer says off. */
const switchedOn = (item: { module?: string }, modules?: Record<string, boolean>) =>
  !item.module || modules === undefined || modules[item.module] !== false;

/* The two records whose list is not above them in the address (D27-271). */
const LIST_OF: Record<string, string> = {
  /* A stay's interim bill. */
  "/h/:code/stays": "/h/:code/in-house",
  /* A restaurant bill: it was /h/:code/till/bill/:id. */
  "/pos/:code/bill": "/pos/:code/till",
};

/**
 * The menu entry that answers for a path: its own; else the list it sits
 * under - LIST_OF's, or the LONGEST entry whose address is above it (the
 * owner's D27-271 Q1, D27-275). A real address is read with ":code" for its
 * property. Undefined where no entry covers it.
 */
export function entryFor(path: string): NavItem | undefined {
  const pattern = path.replace(/^\/(h|pos)\/[^/]+/, "/$1/:code");
  const own = navItemFor(pattern);
  if (own) return own;
  const under = Object.entries(LIST_OF).find(([at]) => pattern.startsWith(`${at}/`))?.[1];
  if (under) return navItemFor(under);
  return SECTIONS.flatMap((s) => everyItem(s.items))
    .filter((e) => pattern.startsWith(`${e.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

const everyItem = (items: NavItem[]): NavItem[] => items.flatMap((i) => [i, ...everyItem(i.children ?? [])]);

/** The MODULES, each with its own menu: its work, its reports and its own setup
    (the owner's map of 9 December, `.local/r40/modules-plan.md`, M-1 and M-2).
    The switcher's order. The code still says "space" and "place" for one. */
export type Space =
  | "front" | "housekeeping" | "pos" | "revenue" | "accounts" | "stores" | "sales"
  | "banquet" | "spa" | "settings" | "group";
export const PLACES: readonly Space[] = [
  "front", "housekeeping", "pos", "revenue", "accounts", "stores", "sales", "banquet", "spa", "settings", "group",
];
export const PLACE_NAMES: Record<Space, string> = {
  front: "Front office", housekeeping: "Housekeeping", pos: "Restaurant and bar", revenue: "Revenue",
  accounts: "Accounts", stores: "Stores and purchasing", sales: "Sales and guests", banquet: "Banquet",
  spa: "Spa", settings: "Settings", group: "Across properties",
};

export interface NavSection {
  /** ⚠ CARRIED THROUGH SINCE 19 SEPTEMBER, when sections became
      foldable. The layout used to strip it and the sidebar had only the
      LABEL to go on — and a label is a word the owner may reword any
      afternoon, which would silently un-fold whatever it named and lose
      whatever a person had folded. The key does not change. */
  key?: string;
  /** When set, the section is hidden at properties without this module. */
  module?: string;
  /** Hidden from RECEPTION at a property where this module is off (087):
      the owner's per-hotel "Reception can use the POS" switch. Every
      other role is unaffected. The server refuses as well — this only
      stops offering a door that would be refused. */
  receptionNeeds?: string;
  label?: string;
  /** The space whose menu holds it. Absent: the Front office. */
  space?: Space;
  items: NavItem[];
}

/* ══════════════════════════════════════════════════════════════════
   ASSEMBLED FROM THE SERVICES (docs/SERVICE-FOLDERS-PLAN.md, 15 September)

   Each service declares its own entries in `src/modules/<service>/nav.ts`:
   the section an entry sits in, its place there, and which roles work
   from it. This file lays out the sections and fills them — so a service
   adding a screen never edits a file another agent is editing. The menu
   is the one the owner chose, entry for entry; `navigation.test.ts` pins
   every role's list.

   PMS tree. Where each person STARTS is theirs now (087): the GM sets it
   and they can change it — Dashboard, Rooms or Calendar.

   ⚠ 14 SEPTEMBER, THE OWNER'S CALL: "Group" is called Dashboard, and
   Rooms and Calendar are two entries, not one "Stay View" with a toggle.
   The Reservations section also carried a "Calendar" child pointing at
   that same Stay View — which opened on Rooms, so the menu's Calendar
   did not show a calendar. It is gone; Calendar is here, once.
   ══════════════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════════════
   ONE PLACE PER MODULE (the owner, 9 December: "grouped by what module they
   are and how are we using it"; M-1, M-2)

   The five places of 2 December spread one module over three or four of
   them: revenue's Rates in Settings, its outlook in the Back office, its
   statistics in Reports. Now each module holds its work, then its
   "Reports", then its "Setup":

     FRONT OFFICE     Home, Rooms, Bookings, Guests in house, Night audit
     HOUSEKEEPING     Housekeeping, Laundry
     RESTAURANT/BAR   the point of sale (/pos/...)
     REVENUE          Revenue outlook; Rates and the rest in its Setup
     ACCOUNTS         Cashiering, Finance, money and tax reports
     STORES           the Store, Equipment, Purchasing
     SALES AND GUESTS Guests, companies, CRM, sales and marketing
     BANQUET, SPA     where switched on
     SETTINGS         the hotel only: Property, Room types, People, Modules
                      and connections, Messages, Import data
     ACROSS PROPERTIES

   Back office and Reports are no places now. "All reports" is every
   module's: it heads each module's Reports (`sidebarFor`) and Find a screen.
   A console page that is one module's (`section` on its registration) is
   listed in that module's Setup; its address stays /settings/...

   Regrouping only: no address changed, no permission changed. A section's
   `space` says its module; the module of a screen is its entry's section's
   (`spaceOf`), so a record opens in its list's module. */
export type SectionKey =
  /* Front office */
  | "home" | "rooms" | "bookings" | "guests" | "night-audit" | "reports-front-office" | "front-setup"
  /* Housekeeping */
  | "housekeeping" | "laundry" | "reports-housekeeping" | "housekeeping-setup"
  /* Restaurant and bar */
  | "point-of-sale" | "reports-restaurant" | "pos-setup"
  /* Revenue */
  | "revenue" | "reports-statistics" | "revenue-setup"
  /* Accounts */
  | "cashiering" | "finance" | "reports-money" | "reports-tax" | "accounts-setup"
  /* Stores and purchasing */
  | "store-and-equipment" | "reports-store"
  /* Sales and guests */
  | "guests-crm" | "sales-marketing"
  /* Banquet, Spa, Across properties */
  | "banquet" | "spa" | "across-properties"
  /* All reports: every module's (`sidebarFor`) */
  | "reports"
  /* Settings */
  | "configuration" | "system";

/** A menu entry as a service declares it. */
export interface ServiceNavEntry extends NavItem {
  section: SectionKey;
  /** Its place in the section. Tens, so a new entry fits between two. */
  order: number;
}

const SECTION_LAYOUT: Array<Omit<NavSection, "items"> & { key: SectionKey }> = [
  /* ── FRONT OFFICE ──
     A group may share its name with one screen in it (Rooms, Cashiering,
     Housekeeping, Night audit): the heading says where you are. */
  { key: "home", label: "Home" },
  { key: "rooms", label: "Rooms and calendar" },
  { key: "bookings", label: "Bookings" },
  { key: "guests", label: "Guests in house" },
  { key: "night-audit", label: "Night audit" },
  { key: "reports-front-office", label: "Reports" },
  { key: "front-setup", label: "Setup" },
  /* ── HOUSEKEEPING ── */
  { key: "housekeeping", label: "Housekeeping", space: "housekeeping" },
  { key: "laundry", label: "Laundry", module: "laundry", space: "housekeeping" },
  { key: "reports-housekeeping", label: "Reports", space: "housekeeping" },
  { key: "housekeeping-setup", label: "Setup", space: "housekeeping" },
  /* ── RESTAURANT AND BAR ──
     POINT OF SALE IS ITS OWN CATEGORY: taking an order, pricing a menu and
     settling a bill are a restaurant's work, on a restaurant's terminal.
     Not every property has a restaurant: absent, not greyed, where it is off.
     The API refuses these routes on its own; a hidden entry is still a URL.
     Its own space since 3 October (D27-249), at /pos/:code/... */
  { key: "point-of-sale", label: "Point of sale", module: "pos", receptionNeeds: "reception_pos", space: "pos" },
  /* Restaurant reports were listed whether the restaurant is on or not (in
     Reports, 2 December): they still are. Its setup goes with its till. */
  { key: "reports-restaurant", label: "Reports", space: "pos" },
  { key: "pos-setup", label: "Setup", module: "pos", receptionNeeds: "reception_pos", space: "pos" },
  /* ── REVENUE ── */
  { key: "revenue", label: "Revenue", space: "revenue" },
  { key: "reports-statistics", label: "Reports", space: "revenue" },
  { key: "revenue-setup", label: "Setup", space: "revenue" },
  /* ── ACCOUNTS ──
     NO "COMING SOON" SECTION (the owner, 28 September, D27-87): a service not
     built yet sits where it will belong, marked "Not built yet" (`notBuilt`),
     for the owner, admins and GMs (`seesComingSoon`). */
  { key: "cashiering", label: "Cashiering", space: "accounts" },
  { key: "finance", label: "Finance", space: "accounts" },
  { key: "reports-money", label: "Reports", space: "accounts" },
  { key: "reports-tax", label: "Tax reports", space: "accounts" },
  { key: "accounts-setup", label: "Setup", space: "accounts" },
  /* ── STORES AND PURCHASING: the Store, Equipment, Purchasing ── */
  { key: "store-and-equipment", label: "Stores and purchasing", space: "stores" },
  { key: "reports-store", label: "Reports", space: "stores" },
  /* ── SALES AND GUESTS: the guest list, companies, the CRM; sales ── */
  { key: "guests-crm", label: "Guests", space: "sales" },
  { key: "sales-marketing", label: "Sales and marketing", space: "sales" },
  /* THE SERVICES BEHIND A PER-HOTEL SWITCH (D17-54): absent, not greyed,
     where it is off; the API asks `app.module_enabled` on every route too. */
  { key: "banquet", label: "Banquet", module: "banquet", space: "banquet" },
  { key: "spa", label: "Spa", module: "spa", space: "spa" },
  /* Above every hotel: the property switcher does not touch it. NOT "Group":
     the Dashboard was called that once (8 September). */
  { key: "across-properties", label: "Across properties", space: "group" },
  /* ALL REPORTS: no module's own; `sidebarFor` puts it at the head of each
     module's Reports, and the menu stays on the module it was opened from
     (`useHere`). */
  { key: "reports" },
  /* ── SETTINGS: the hotel only. The console's groups (CONSOLE_SECTIONS),
     then a screen no console page links, under its section's name. ── */
  { key: "configuration", label: "Property setup", space: "settings" },
  { key: "system", label: "System", space: "settings" },
];

/* The entries that belong to no service: where the system talks to a
   person, the places and suppliers three services share, and the
   developers' component showcase. */
const CORE_ENTRIES: ServiceNavEntry[] = [
  /* Places and suppliers (16 September) — the Store, the equipment register
     and purchasing all read them, none owns them. Shown to anybody who can
     see stock or equipment; who may CHANGE them is the server's
     (api/src/routes/places.ts). No working menu: found through the section
     and Find a screen, so no role's pinned menu moved. */
  { section: "store-and-equipment", order: 30,
    label: "Places and suppliers", to: "/h/:code/places", icon: MapPin, resource: "stock",
    canSee: (role) => canAccess(role, "stock") || canAccess(role, "equipment"),
    keywords: ["location", "store", "kitchen store", "bar store", "supplier", "vendor", "gstin"] },
  /* MY SHIFT (the owner, 4 December, after Viman Nagar's drawer left open
     overnight): the desk's page for starting and handing over a shift - the
     drawer, what was handed over, the desk now, today, tonight's audit and
     the handover notes. At the top of the Front office; the first screen of
     Reception and the Hotel Manager who chose none (295). Core: it reads
     finance, the night audit and the front desk, and owns none of them. */
  { section: "home", order: 5, workingMenus: ["front_desk"],
    label: "My shift", to: "/h/:code/my-shift", icon: ClipboardList, resource: "reservation",
    canSee: seesMyShift,
    keywords: ["handover", "hand over", "shift", "start shift", "notes", "drawer", "float"] },
  /* In Home since the five places (2 December): it is where the system talks
     to a person, and every role that has it has the Front office. */
  { section: "home", order: 20,
    workingMenus: ["front_desk", "pos", "bar", "chef", "kitchen_manager", "housekeeping", "stores"],
    label: "Notifications", to: "/notifications", icon: Bell, resource: "notification", matchPrefix: true },
  /* ⚠ ONE PLACE TO SEE EVERYTHING WAITING ON YOU — the owner's D18-19.
     CORE, not a service's: the engine (076) spans every service, and
     equipment and purchasing each decide inside their own screen. A GM
     with four things waiting had to know to open four screens.

     `resource: "notification"` deliberately — it is the same idea, the
     roles who need it already hold it, and NO NEW RESOURCE was invented,
     because who may see a screen is the owner's to widen and not mine.
     `canSee` narrows the MENU to the roles that can decide anything at
     all, so a waiter is not offered an inbox that is empty by
     construction; the server still decides every row. */
  /* ⚠ AT THE TOP SINCE 25 OCTOBER (the owner's D27-363): "the GM is not
     shown it to approve". It sat last, in the folded System section, and
     nothing told anyone a request was waiting. Now it is in the home group,
     after the Dashboard, and the bell counts what waits. */
  { section: "home", order: 15,
    label: "Approvals", to: "/h/:code/approvals", icon: CheckCircle2,
    resource: "notification", canSee: decidesSomething,
    /* ⚠ IN NOBODY'S WORKING MENU, deliberately. The Inventory Manager
       decides equipment gate passes, so it was in theirs — and
       `navigation.test.ts` refused it, correctly: that test pins every
       role's shortened menu entry for entry, because the owner chose
       those lists themselves on 15 September. Widening one is the
       owner's call, not a side effect of adding a screen.

       Nothing is lost. It sits in the SYSTEM section for every role that
       can decide anything, and "Find a screen" answers to approve,
       waiting, inbox, gate pass and sign off. */
    keywords: ["approve", "approval", "waiting", "inbox", "purchase request", "gate pass", "sign off"] },
  /* devOnly, like the admin console. It is a component showcase —
     developer documentation, not a screen anybody at a hotel has a
     reason to open, and it carries its own sample guest names into
     the bundle. */
  { section: "system", order: 30,
    label: "Design system", to: "/design-system", icon: Palette,
    resource: "dashboard", devOnly: true },
];

const ENTRIES: readonly ServiceNavEntry[] = [
  ...CORE_ENTRIES, ...frontDesk, ...reservations, ...housekeeping, ...inventory, ...guests,
  ...finance, ...nightAudit, ...pos, ...banquet, ...stores, ...reports, ...admin, ...channelManager,
  ...accounting, ...crm, ...contracts, ...crs, ...guestMessaging, ...guestServices, ...equipment, ...purchasing, ...roomSystems, ...laundry, ...leads, ...loyalty, ...marketing, ...onlineCheckin, ...payments, ...revenueManagement, ...reputation, ...spa,
];

/** Every entry in a section, in its declared order. */
const entriesIn = (key: SectionKey): ServiceNavEntry[] =>
  ENTRIES.filter((entry) => entry.section === key).sort((a, b) => a.order - b.order);

/** The entry as the menu shows it: the service's bookkeeping taken off. */
function asItem(entry: NavItem): NavItem {
  const item: NavItem & Partial<Pick<ServiceNavEntry, "section" | "order">> = { ...entry };
  delete item.section;
  delete item.order;
  delete item.workingMenus;
  if (item.children) item.children = item.children.map(asItem);
  return item;
}

/* THE SETTINGS CONSOLE'S PAGES (D27-249), one section a group, from what
   the services register (settingsConsole.ts). In mayReach and Find a screen
   like any entry. Its links (`to`) are not here: each is the Front office
   entry it points at. The console needs `setting` before a page's own rule.
   A page that is one module's (`section`, 9 December) is in that module's
   section instead, after its entries. */
const consoleItem = (page: SettingsPage): NavItem => ({
  label: page.label, to: addressOf(page), icon: page.icon, matchPrefix: true,
  resource: page.resource ?? "setting",
  ...(page.keywords ? { keywords: page.keywords } : {}),
  canSee: (role: Role) => canAccess(role, "setting")
    && (page.canSee ? page.canSee(role) : canAccess(role, page.resource ?? "setting")),
});
const loaded = (page: SettingsPage) => "load" in page;

const CONSOLE_SECTIONS: NavSection[] = SETTINGS_GROUPS.map(({ key, label }) => ({
  key: `settings-${key}`, label, space: "settings",
  items: SETTINGS_PAGES.filter((page) => page.group === key && !page.section && loaded(page)).map(consoleItem),
}));

const SECTIONS: NavSection[] = [
  ...SECTION_LAYOUT.map(({ key, ...section }) => ({
    ...section,
    key,
    items: [
      ...entriesIn(key).map(asItem),
      ...SETTINGS_PAGES.filter((page) => page.section === key && loaded(page)).map(consoleItem),
    ],
  })),
  ...CONSOLE_SECTIONS,
];

/** Each entry's place, by its unresolved address. */
const PLACE_OF = new Map<string, Space>(
  SECTIONS.flatMap((s) => everyItem(s.items).map((i) => [i.to, s.space ?? "front"] as const)));
const CONSOLE_KEYS = new Set(CONSOLE_SECTIONS.map((s) => s.key));

/** Every declared entry and where it asked to sit — for the tests that
    refuse an entry the menu would silently drop. */
export const declaredEntries = (): ReadonlyArray<{ section: string; order: number; to: string }> =>
  ENTRIES.map(({ section, order, to }) => ({ section, order, to }));

export const sectionKeys = (): readonly string[] => SECTION_LAYOUT.map((s) => s.key);

/**
 * The navigation's own declaration for a path, unfiltered.
 *
 * `flatNavigationFor` answers "may this role see it", which depends on
 * `import.meta.env.DEV` among other things — and inside a test runner that
 * is always true. So a test that only checks the filtered output cannot
 * tell a `devOnly` entry from an ordinary one. This exposes the entry
 * itself so the flag can be asserted directly.
 */
export function navItemFor(path: string): NavItem | undefined {
  /* Recursive, because items nest — the whole /admin group sits inside
     one parent entry, and a one-level scan finds nothing there while
     `flatNavigationFor` happily returns it. That mismatch is how the
     first version of this returned undefined for a path the sidebar was
     visibly rendering. */
  const find = (items: NavItem[]): NavItem | undefined => {
    for (const item of items) {
      if (item.to === path) return item;
      const inChildren = find(item.children ?? []);
      if (inChildren) return inChildren;
    }
    return undefined;
  };

  for (const section of SECTIONS) {
    const found = find(section.items);
    if (found) return found;
  }
  return undefined;
}

/** Sections and items the given role can actually reach. */
/** Substitutes the property into any `/h/:code/...` path. */
function resolve(path: string, code: string): string {
  return path.replace(":code", code);
}

export function navigationFor(
  role: Role, code = "", modules?: Record<string, boolean>,
): NavSection[] {
  const moved = movedIn(role, code);
  return SECTIONS
    /* `undefined` means not loaded yet, and a section is kept while the
       answer is unknown. Hiding it first and showing it a moment later
       makes the sidebar jump under somebody's cursor, which is worse than
       briefly offering a link the API will refuse with a reason. */
    .filter((section) =>
      !section.module || modules === undefined || modules[section.module] !== false)
    /* Reception, at a hotel whose GM has not let reception use the POS.
       `=== false` for the same reason as above: unknown keeps it. */
    .filter((section) =>
      !section.receptionNeeds || role !== "front_desk"
      || modules?.[section.receptionNeeds] !== false)
    .map((section) => ({
    ...section,
    items: section.items
      .filter((item) => switchedOn(item, modules))
      .map((item) => ({
        ...item,
        to: resolve(item.to, code),
        children: item.children
          ?.filter((child) => visible(role, child))
          .map((child) => ({ ...child, to: resolve(child.to, code) })),
      }))
      .filter((item) => (visible(role, item) || (item.children?.length ?? 0) > 0) && !moved.has(item.to)),
  })).filter((section) => section.items.length > 0);
}

/** Flat list of every reachable route — feeds "Find a screen".
 *
 *  EVERYTHING the role may open, listed in the sidebar or not. This is the
 *  half of the owner's rule that keeps a shorter menu from losing anything:
 *  a screen off somebody's menu is still one search away. */
export function flatNavigationFor(
  role: Role, code = "", modules?: Record<string, boolean>,
): NavItem[] {
  const out: NavItem[] = [];
  for (const section of navigationFor(role, code, modules)) {
    for (const item of section.items) {
      if (visible(role, item)) out.push(item);
      for (const child of item.children ?? []) {
        if (!out.some((existing) => existing.to === child.to)) out.push(child);
      }
    }
  }
  return out;
}

/** The old addresses of screens moved into the Settings console (a page's
    `replaces`) that this person opens there, resolved: their old entries
    leave the menu (navigationFor, so the sidebar and Find a screen). A role
    that may not open the page keeps the old entry (R30). */
function movedIn(role: Role, code: string): Set<string> {
  return new Set(SETTINGS_PAGES.flatMap((page) =>
    page.replaces && mayReach(role, addressOf(page)) ? [resolve(page.replaces, code)] : []));
}

/* ══════════════════════════════════════════════════════════════════
   THE MENU EACH PERSON WORKS FROM — the clarity plan, step 3

   The sidebar used to hide only what a role was FORBIDDEN, so everybody
   saw nearly everything they were allowed: reception 47 entries in the
   live build, housekeeping 28. A new receptionist faced a wall and asked.

   The owner's decisions, 15 September:
     · reception      — the core eight, plus All bookings and the cashier
                        drawer, plus the restaurant's screens when
                        "Reception can use the POS" is on
     · waiter (pos)   — Tables, Till, Terminal, Close restaurant day
     · chef           — Kitchen
     · kitchen mgr    — Kitchen, Menu, Close restaurant day
     · housekeeping   — Housekeeping, Work orders, Store
     · stores         — Store
     · no Dashboard for housekeeping, kitchen and stores: it carries
       revenue, and their day starts at their own work
     · everything else a role may open stays reachable by "Find a screen"
       (flatNavigationFor). Nothing here changes a permission.
     · 22 September: Rooms for housekeeping and the Store for the kitchen
       manager (D22-19); laundry's Dockets for reception and housekeeping
       where the hotel has laundry on (D22-22).

   Roles NOT listed — owner, admin, gm, hotel_manager, finance, read_only
   — keep every section they may open, minus what is unlisted for
   everybody (`listed: false`).

   Notifications rides along wherever the role may read it: it is where
   the system talks to a person, not a place they work.
   ══════════════════════════════════════════════════════════════════ */

/* Assembled from the entries' own `workingMenus`, in menu order — so the
   first entry is where a role without the Dashboard lands
   (`workingHomeFor`). The lists the owner chose are pinned in
   `navigation.test.ts`. */
const WORKING_MENUS: Partial<Record<Role, readonly string[]>> = (() => {
  const out: Partial<Record<Role, string[]>> = {};
  const add = (item: NavItem) => {
    for (const role of item.workingMenus ?? []) (out[role] ??= []).push(item.to);
  };
  for (const { key } of SECTION_LAYOUT) {
    for (const entry of entriesIn(key)) {
      add(entry);
      for (const child of entry.children ?? []) add(child);
    }
  }
  return out;
})();

/* ══════════════════════════════════════════════════════════════════
   THE MODULES (D27-249, D27-256; places on 2 December, modules on 9 December)

   A screen's module is its menu entry's section's: /pos/... the Restaurant
   and bar; a report its module's; a console page Settings unless it names a
   module's section. A module is drawn for whoever has something in its menu
   (a module a person may reach nothing in is not drawn); the Front office
   always. The waiter, the bar (D27-324), the chef and the kitchen manager
   have the Restaurant ONLY, and their menu there is their whole working
   menu, as the owner chose it (Q3). Nothing here changes who may open a
   screen.
   ══════════════════════════════════════════════════════════════════ */

const RESTAURANT_ONLY: readonly Role[] = ["pos", "bar", "chef", "kitchen_manager"];

/** Whether this person has the Front office at all (the phone's bar is its). */
export const hasFrontOffice = (role: Role) => !RESTAURANT_ONLY.includes(role);

export function spaceOf(path: string): Space {
  const entry = entryFor(path);
  if (entry) return PLACE_OF.get(entry.to) ?? "front";
  return path.startsWith("/pos/") ? "pos" : "front";
}

/** The places this person may switch between, in the top bar's order. */
export function spacesFor(
  role: Role, code = "", modules?: Record<string, boolean>,
): Space[] {
  if (RESTAURANT_ONLY.includes(role)) return ["pos"];
  /* A Setup holding only links that leave it (reception's Guest messages ↗)
     is no place of theirs. */
  return PLACES.filter((s) => s === "front"
    || sidebarFor(role, code, modules, s).some((section) => section.items.some((i) => !i.leaves)));
}

/* The console's menu: its groups in order, each page or link the person may
   open. A link keeps the menu's own name and glyph for its screen (one name
   for one thing); one to a screen of another place is marked as leaving. A
   group with nothing is not drawn. */
function consoleMenu(role: Role, code: string, modules?: Record<string, boolean>): NavSection[] {
  const reach = new Map(flatNavigationFor(role, code, modules).map((item) => [item.to, item]));
  return CONSOLE_SECTIONS.map((section, i) => ({
    ...section,
    items: SETTINGS_PAGES.flatMap((page) => {
      if (page.group !== SETTINGS_GROUPS[i]!.key || page.section) return [];
      const item = reach.get("to" in page ? resolve(page.to, code) : addressOf(page));
      const place = "to" in page ? spaceOf(page.to) : "settings";
      return item ? [{ ...item, ...(place !== "settings" ? { leaves: place } : {}) }] : [];
    }),
  })).filter((section) => section.items.length > 0);
}

/** The sidebar: what this person WORKS from, in the navigation's order -
    in one place (the Front office unless said). Setup is the console's
    groups, then any of its screens no console page links. */
export function sidebarFor(
  role: Role, code = "", modules?: Record<string, boolean>, space: Space = "front",
): NavSection[] {
  const only = RESTAURANT_ONLY.includes(role);
  const working = WORKING_MENUS[role];
  const keep = (item: NavItem) =>
    item.listed !== false
    && (!working || working.some((path) => resolve(path, code) === item.to));

  const nav = navigationFor(role, code, modules);
  const menu: NavSection[] = nav
    .filter((section) => !CONSOLE_KEYS.has(section.key) && section.key !== "reports"
      && (only || (section.space ?? "front") === space))
    .map((section) => ({
      ...section,
      items: section.items
        .map((item) => ({ ...item, children: item.children?.filter(keep) }))
        .filter((item) => keep(item) || (item.children?.length ?? 0) > 0),
    }))
    .filter((section) => section.items.length > 0);
  /* All reports heads the module's (first) Reports, where it has one. */
  const reports = menu.find((section) => section.key?.startsWith("reports-"));
  const all = nav.find((section) => section.key === "reports")?.items[0];
  if (reports && all) reports.items = [all, ...reports.items];
  if (space !== "settings" || only) return menu;

  /* A shortened menu keeps its own list here too (reception reads Rates, but
     it is not theirs to work from). */
  const console = consoleMenu(role, code, modules)
    .map((section) => ({ ...section, items: section.items.filter((i) => !working || keep(i)) }))
    .filter((section) => section.items.length > 0);
  const linked = new Set(console.flatMap((s) => s.items.map((i) => i.to)));
  return [...console, ...menu
    .map((section) => ({ ...section, items: section.items.filter((i) => !linked.has(i.to)) }))
    .filter((section) => section.items.length > 0)];
}

/* D22-19 put Rooms above housekeeping's own work and the Store above the
   kitchen's. It added them to the menus; it did not move where either
   starts, so both still land on their own work (15 September). The Store
   person too, since Notifications went to the top, into Home (2 December). */
const WORKING_HOME: Partial<Record<Role, string>> = {
  housekeeping: "/h/:code/housekeeping",
  stores: "/h/:code/stores",
  kitchen_manager: "/pos/:code/kitchen",
  /* Guest requests joined their menus in the Front desk section, above the
     restaurant's (D27-181); they still land on their own work (GS-1). */
  chef: "/pos/:code/kitchen",
  pos: "/pos/:code/tables",
  /* The Bar role (D27-324) starts where the waiter does; its pad opens on
     the bar's dishes. */
  bar: "/pos/:code/tables",
};

/**
 * Where a person with a working menu lands when their first screen would
 * be the Dashboard they no longer have: the top of their own list.
 * Null for a role without one — they keep the ordinary first screen.
 */
export function workingHomeFor(role: Role, code: string): string | null {
  const working = WORKING_MENUS[role];
  if (!working || working.includes("/")) return null;
  return resolve(WORKING_HOME[role] ?? working[0]!, code);
}
