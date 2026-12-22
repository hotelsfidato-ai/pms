import { describe, expect, it } from "vitest";
import {
  navigationFor, sidebarFor, flatNavigationFor, workingHomeFor, type NavItem,
  declaredEntries, sectionKeys, mayReach, spaceOf, spacesFor, PLACES, type Space,
} from "./navigation";
import { ROLES, COMING_SOON_ROLES, can, type Role } from "@/lib/permissions";

/* ══════════════════════════════════════════════════════════════════
   THE MENU'S NAMING RULES, ENFORCED

   The clarity plan of 15 September found the menu speaking two ways at
   once: "City ledger" under Finance and "City Ledger" under Reports —
   two different screens — and "Night Audit" in the menu over a page
   headed "Night audit". Wording drifts one label at a time, and nobody
   reviewing a single change sees the whole menu. These tests do.
   ══════════════════════════════════════════════════════════════════ */

/** Every label the owner's menu can show in one space (D27-249) — sections
    (unless `items` only), items, children. */
function everyLabel(space: Space, items = false): string[] {
  const labels: string[] = [];
  const walk = (items: NavItem[]) => {
    for (const item of items) {
      labels.push(item.label);
      walk(item.children ?? []);
    }
  };
  for (const section of navigationFor("owner", "5EL").filter((s) => (s.space ?? "front") === space)) {
    if (section.label && !items) labels.push(section.label);
    walk(section.items);
  }
  return labels;
}

/* Words that keep their capitals wherever they fall: acronyms, and the
   names of statutory forms. Anything else capitalised after the first
   word is Title Case creeping back. */
const SPACES = PLACES;

const PROPER = new Set(["GST", "Form", "III", "Fidato", "POS", "CRS", "CRM", "WhatsApp"]);

describe("the menu speaks one way", () => {
  it("writes every label in sentence case", () => {
    const offenders = SPACES.flatMap((space) => everyLabel(space)).filter((label) =>
      label
        .split(/[\s/]+/)
        .slice(1)
        .some((word) => /^[A-Z]/.test(word) && !PROPER.has(word)),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps every label short enough for the sidebar", () => {
    /* The sidebar is 248px and cuts a long label with an ellipsis. On
       16 September "Contracts and allotments" (24 characters) showed as
       "Contracts and allotm…" — found by opening the screen, not by a
       test. The longest label that fits is 21 characters today. */
    /* Entries only: a section's name is a heading of its own line and is
       not cut - "Modules and connections" (23), the console group the
       owner's plan names (D27-254), fits it. */
    expect(SPACES.flatMap((space) => everyLabel(space, true)).filter((label) => label.length > 21)).toEqual([]);
  });

  it("never gives two places the same name", () => {
    /* Two screens both called "City ledger" is how a clerk ends up on
       the report when they wanted the accounts. A parent that opens the
       same page as its first child is allowed to share its name only
       if they are genuinely the same destination — none do today. */
    /* In one place: the console's "Front desk" group and a Front office group
       are never on screen together (D27-249). A group may share its name
       with ONE screen inside it (the five places, 2 December: the Rooms group
       holds Rooms): the heading says where you are; it is not a second screen. */
    for (const space of SPACES) {
      const sections = navigationFor("owner", "5EL").filter((s) => (s.space ?? "front") === space);
      const seen = new Map<string, number>();
      for (const label of everyLabel(space, true)) {
        seen.set(label.toLowerCase(), (seen.get(label.toLowerCase()) ?? 0) + 1);
      }
      for (const section of sections) {
        const own = section.label?.toLowerCase();
        if (!own) continue;
        const inside = section.items.filter((i) => i.label.toLowerCase() === own).length;
        seen.set(own, (seen.get(own) ?? 0) + 1 - Math.min(inside, 1));
      }
      const duplicates = [...seen].filter(([, n]) => n > 1).map(([label]) => label);
      expect(duplicates, space).toEqual([]);
    }
  });
});

/* ══════════════════════════════════════════════════════════════════
   THE MENU EACH PERSON WORKS FROM — the owner's lists, 15 September

   Pinned exactly, so a menu cannot quietly grow back into a wall — and
   paired with the other half of the rule: whatever leaves a menu is
   still one search away (`flatNavigationFor` feeds "Find a screen").
   ══════════════════════════════════════════════════════════════════ */

const ALL_ON = { pos: true, banquet: true, reception_pos: true, laundry: true };

/** What the sidebar lists for a role, parents and children, in order: in
    every place this person has (the five places, 2 December), place by place. */
function menu(role: Role, modules: Record<string, boolean> = ALL_ON): string[] {
  return spacesFor(role, "5EL", modules).flatMap((place) => sidebarFor(role, "5EL", modules, place)).flatMap((section) =>
    section.items.flatMap((item) => [
      item.label,
      ...(item.children ?? []).filter((c) => c.to !== item.to).map((c) => c.label),
    ]),
  );
}

/** Every screen "Find a screen" offers the role. */
function searchable(role: Role): string[] {
  return flatNavigationFor(role, "5EL", ALL_ON).map((item) => item.label);
}

describe("each person's menu", () => {
  it("gives reception the core eight, bookings and the drawer - and the POS only when switched on", () => {
    /* The same screens as before the five places (2 December), in the daily
       seven groups: Home, Rooms, Bookings, Guests, Cashiering, Housekeeping. */
    const core = [
      /* Notifications rides in Home now (it sat last, in System). */
      /* My shift at the top (the owner, 4 December). */
      "My shift", "Dashboard", "Notifications",
      "Rooms", "Calendar",
      /* First in Bookings since 25 November (UXF-17, D27-400). */
      "New booking", "All bookings",
      "Arrivals", "Upcoming", "In house", "Due out", "Walk-ins",
      /* 29 September (the owner's D27-174): what the CRS sold, and the
         notes the desk acts on when it changes there. */
      "CRS bookings",
      /* 30 September (the owner's D27-181): guests' in-stay requests;
         2 October (D27-241): lost property. */
      "Guest requests", "Lost property",
      /* Online check-in's desk screen, 21 September (the owner's D21-89):
         reception confirms a guest's details against the ID here. */
      "Online check-in",
      /* 24 September (the owner): where a guest's message to the desk
         waits (D23-14). */
      "Guest messages",
    ];
    /* The same screens, module by module (9 December): Wake-up calls and
       laundry's Dockets (D22-22) are Housekeeping's, the drawer Accounts',
       the guest list Sales and guests'. */
    const others = ["Cashiering", "Guests"];
    expect(menu("front_desk", { ...ALL_ON, reception_pos: false }))
      .toEqual([...core, "Wake-up calls", "Dockets", ...others]);
    /* Since D27-249 (Q6) the restaurant's are in the Restaurant and bar. */
    expect(menu("front_desk")).toEqual(
      [...core, "Wake-up calls", "Dockets", "Tables", "Till", "Bill history", "Terminal", "Close restaurant day", ...others]);
  });

  it("puts laundry in the working menus only where the hotel has it on (D22-22)", () => {
    for (const role of ["front_desk", "housekeeping", "gm", "hotel_manager"] as const) {
      expect(menu(role), role).toContain("Dockets");
      expect(menu(role, { ...ALL_ON, laundry: false }), role).not.toContain("Dockets");
    }
  });

  it("offers the spa diary to exactly the server's six - not the accountant or a viewer (SPA-2)", () => {
    for (const role of ["owner", "admin", "gm", "hotel_manager", "front_desk", "housekeeping"] as const) {
      expect(mayReach(role, "/h/:code/spa"), role).toBe(true);
    }
    for (const role of ["finance", "read_only", "chef", "pos"] as const) {
      expect(mayReach(role, "/h/:code/spa"), role).toBe(false);
    }
  });

  it("puts the guests in house in the Front office and the guest list with the CRM in Sales and guests (9 December)", () => {
    const guests = sidebarFor("gm", "5EL", ALL_ON).find((s) => s.label === "Guests in house");
    expect(guests?.items.map((i) => i.label)).toEqual(
      ["Guest requests", "Lost property", "Online check-in", "Guest messages", "Form III"]);
    const crm = sidebarFor("gm", "5EL", ALL_ON, "sales").find((s) => s.label === "Guests");
    expect(crm?.items.map((i) => i.label)).toEqual([
      "Guests", "Companies and agents", "Reviews",
      /* D27-383 item 10: what guests answered after check-out, for the GM. */
      "Guest feedback",
      /* The CRM's screens (D21-79): for the owner, an administrator and the GM only (D21-4). */
      "Guest 360", "Possible same person",
    ]);
    expect(menu("front_desk")).not.toContain("Guest 360");
    expect(mayReach("front_desk", "/crm/guests")).toBe(false);
    expect(mayReach("hotel_manager", "/crm/same-person")).toBe(false);
    expect(mayReach("admin", "/crm/guests")).toBe(true);
  });

  it("offers the check-in desk to exactly the server's DESK_ROLES (21 September)", () => {
    /* guestDoor.ts refuses everybody else; the accountant and a viewer hold
       the Guests grant, so a menu keyed on it would offer them a screen that
       refuses them (SPA-2). */
    for (const role of ["owner", "admin", "gm", "hotel_manager", "front_desk"] as const) {
      expect(mayReach(role, "/h/:code/online-checkin"), role).toBe(true);
    }
    for (const role of ["finance", "read_only", "housekeeping", "pos"] as const) {
      expect(mayReach(role, "/h/:code/online-checkin"), role).toBe(false);
    }
  });

  it("still lets reception FIND what left its menu", () => {
    /* The owner's condition for a shorter menu: nothing lost. */
    const found = searchable("front_desk");
    for (const screen of ["Rates", "Night audit", "Lodging tax", "Housekeeping", "Groups"]) {
      expect(found).toContain(screen);
    }
    expect(menu("front_desk")).not.toContain("Rates");
  });

  it("gives the restaurant and the kitchen their own screens", () => {
    /* Guest requests joined all three on 30 September (D27-181): food and
       drink is theirs. It sits in the Front desk section, so it comes first;
       where they land is unchanged (below). */
    /* Bill history is the managers' and the cashier's (D27-372): not the waiter's or the bar's. */
    expect(menu("pos")).toEqual(["Guest requests", "Tables", "Till", "Terminal", "Close restaurant day"]);
    /* The Bar role (D27-324): the waiter's menu, Guest requests included
       (the owner's D27-329 (3)), and Bar stock beside it - the bar manager's
       sheet, bills and set up (the owner, 21 October evening, D27-354). */
    expect(menu("bar")).toEqual(["Guest requests", "Tables", "Till", "Terminal", "Bar stock", "Close restaurant day"]);
    /* Kitchen stock after the Kitchen for both: the kitchen's sheet and recipes (D27-378).
       Notifications first since it rides in Home (2 December). */
    expect(menu("chef")).toEqual(["Notifications", "Guest requests", "Kitchen", "Kitchen stock"]);
    /* The Store joined the kitchen manager's on 22 September (D22-19): after
       the restaurant's since the Store is the Back office's (2 December). */
    expect(menu("kitchen_manager")).toEqual(
      ["Notifications", "Guest requests", "Kitchen", "Kitchen stock", "Menu", "Close restaurant day", "Store"]);
  });

  it("keeps the revenue manager out of the restaurant's menu (D22-35)", () => {
    expect(mayReach("revenue_manager", "/pos/:code/menu")).toBe(false);
    for (const role of ["owner", "admin", "gm", "kitchen_manager", "hotel_manager", "front_desk"] as const) {
      expect(mayReach(role, "/pos/:code/menu"), role).toBe(true);
    }
  });

  it("gives housekeeping and the stores their work - and no revenue Dashboard", () => {
    /* Equipment joined on 16 September — the owner's answer to the equipment chat.
       Purchasing joined the Inventory Manager's on 18 September, when it was
       built: they are the first name on D18-2's default list of who may raise a
       request, so without the entry the one person the service is for could
       reach their own screen only by searching. Housekeeping does NOT get it —
       they are switched on by the owner if the owner wants them, and until then
       the entry would be a screen that refuses them. Flagged to the owner by the
       purchasing chat; the master reviews it at merge. */
    /* Rooms joined on 22 September (D22-19), laundry's Dockets where the
       hotel has it on (D22-22), and Purchasing once D22-11 let housekeeping
       see it (the owner, 24 September). */
    /* Module by module since 9 December: the Front office, Housekeeping, Stores. */
    expect(menu("housekeeping")).toEqual(
      ["Notifications", "Rooms", "Guest requests", "Lost property", "Housekeeping", "Work orders", "Dockets",
       "Sent to laundry", "Store", "Equipment", "Purchasing"]);
    expect(menu("stores")).toEqual(["Notifications", "Store", "Inventory", "Equipment", "Purchasing"]);
    for (const role of ["housekeeping", "stores", "chef", "kitchen_manager", "pos"] as Role[]) {
      expect(menu(role)).not.toContain("Dashboard");
    }
  });

  it("lands them on their own work instead of the Dashboard", () => {
    /* Still, with Rooms and the Store now above their own work (D22-19). */
    expect(workingHomeFor("housekeeping", "5EL")).toBe("/h/5EL/housekeeping");
    /* Notifications went above the Store, into Home (2 December). */
    expect(workingHomeFor("stores", "5EL")).toBe("/h/5EL/stores");
    expect(workingHomeFor("kitchen_manager", "5EL")).toBe("/pos/5EL/kitchen");
    expect(workingHomeFor("chef", "5EL")).toBe("/pos/5EL/kitchen");
    /* The chef and the waiter still land on the Kitchen and Tables, with
       Guest requests above them in their menus (D27-181, GS-1: without
       WORKING_HOME naming them, both landed on Guest requests). */
    expect(workingHomeFor("pos", "5EL")).toBe("/pos/5EL/tables");
    expect(workingHomeFor("bar", "5EL")).toBe("/pos/5EL/tables");
    expect(workingHomeFor("front_desk", "5EL")).toBeNull();
    expect(workingHomeFor("owner", "5EL")).toBeNull();
  });

  it("lists each report in its module's Reports, All reports at the head of each (9 December)", () => {
    const reports = (place: Space) => sidebarFor("owner", "5EL", ALL_ON, place)
      .filter((s) => s.key?.startsWith("reports-")).map((s) => [s.label, s.items.map((i) => i.label)]);
    expect(reports("front")).toEqual([["Reports",
      ["All reports", "Manager report", "Business activity", "Night audit report", "No show", "Day use", "Monthly occupancy"]]]);
    expect(reports("housekeeping")).toEqual([["Reports", ["All reports", "Equipment report"]]]);
    expect(reports("pos")).toEqual([["Reports", ["All reports", "Voids", "NC bills", "Item sales",
      "Bar stock report", "FLR-1A/2A/3A register", "FLR-3 register"]]]);
    expect(reports("revenue")).toEqual([["Reports", ["All reports", "Monthly statistics", "Yearly statistics"]]]);
    expect(reports("accounts")).toEqual([
      ["Reports", ["All reports", "City ledger", "Money owed by age", "Statement of account", "Commission owed",
        "Guest ledger", "Cashier shift", "Petty cash", "Cash reconciliation", "Accounting export",
        "Supplier dues report", "TDS on suppliers", "Supplier statement"]],
      ["Tax reports", ["Lodging tax", "GST sales register", "GSTR-1", "Input tax credit", "GST on advances",
        "Form III register"]]]);
    expect(reports("stores")).toEqual([["Reports", ["All reports", "Closing stock", "Stock movement by day",
      "Consumption", "Wastage and breakage", "Count differences", "Dead stock", "Days of cover", "Supplier spend"]]]);
    /* Every report is in one module's Reports: none lost with the Reports place. */
    const listed = PLACES.flatMap((place) => sidebarFor("owner", "5EL", ALL_ON, place)).flatMap((s) => s.items)
      .map((i) => i.to);
    for (const item of flatNavigationFor("owner", "5EL", ALL_ON).filter((i) => i.to.startsWith("/reports") && i.listed !== false)) {
      expect(listed, item.label).toContain(item.to);
    }
    /* Reception's working menu has no report: each a search away. */
    expect(menu("front_desk")).not.toContain("All reports");
    expect(searchable("front_desk")).toContain("Night audit report");
  });

  /* D27-180, D27-239 8.1: the channel manager's booking engine is used, so the
     PMS's own "Booking engine" leaves the menu, for every role. */
  it("has no Booking engine entry for anybody", () => {
    for (const role of COMING_SOON_ROLES) {
      expect(menu(role), role).not.toContain("Booking engine");
    }
  });

  it("puts each service not built yet in its own section, marked - for the owner, admins and GMs only", () => {
    /* ⚠ NO COMING SOON SECTION SINCE 28 SEPTEMBER (the owner, D27-87). Each
       service not built yet sits where it will belong, marked "Not built
       yet": Distribution beside Rooms and rates, Sales and marketing beside
       Guests & CRM, and one each at the foot of the Front desk, Finance and
       System. The history below is the Coming soon list's, from the owner's
       decision of 16 September (one section at the foot of the menu). */
    /* 16 September, the stock-and-equipment plan: "Hotel equipment" became
       "Equipment" (the register), its door-lock content moved to "Room
       systems", and "Purchasing" arrived. Each takes its alphabetical place.

       ⚠ AND "PURCHASING" LEFT AGAIN, 18 September — it is BUILT (phase 2C),
       so its entry moved into "Store and equipment" beside the Store and the
       Equipment register. A service that is built cannot also be coming soon;
       this list shrinks by one every time one of them lands, as it did when
       Equipment left it. Edited by the purchasing chat; the master reviews it
       at merge.

       ⚠ AND "REVIEWS" LEFT, 19 September — it is BUILT (D18-14), so its entry
       moved into "Front desk" on the Guests permission, which is the owner's
       answer of the same day. Edited by the reviews chat, which owns no file
       in this folder; the master reviews it at merge, exactly as it did the
       line above. Laundry and Spa left in the same hour, by the master's own
       merge of their screens — this chat rebased onto that and took both
       sides rather than handing over a conflict. Nothing else here was
       touched.

       ⚠ AND "ACCOUNTING EXPORT" LEFT, 19 September - the Tally export is
       BUILT (D18-16), so its entry moved into "Reports", beside the figures
       it is made of. The same rule, one service later. Edited by the
       accounting chat; the master reviews it at merge.

       ⚠ AND "GUEST MESSAGES" LEFT, 19 September — it is BUILT (BUILD-PLAN § 4),
       so its entry moved into "Bookings": what was sent to a guest is part of
       their booking, and that is where somebody goes looking for it. Edited by
       the guest-messaging chat, the same way and for the same reason as
       purchasing; the master reviews it at merge. */
    /* ⚠ AND "CENTRAL CRM" LEFT, 21 September — the owner gave it a home:
       the "Guests & CRM" section, which its screens join as they are built. */
    /* ⚠ AND "FIDATO CRS" LEFT, 29 September - the CRS bridge is BUILT
       (D27-168, D27-171), so its entry moved into "Bookings" as "CRS
       bookings", as Guest messages did. Edited by the CRS lane; the master
       reviews it at merge. */
    /* ⚠ AND "GUEST SERVICES" LEFT, 30 September - it is BUILT as Guest
       requests (D27-178, D27-181), a working screen in the Front desk. */
    /* ⚠ AND THE FIVE PLACES, 2 December: Finance is the Back office's, System
       Setup's; Contracts left Distribution for Sales and marketing. */
    const NOT_BUILT: Record<string, string[]> = {
      /* 29 September: Leads and WhatsApp and Marketing are BUILT (D27-168,
         D27-170); their entries stay in this section as working screens.
         30 September: Loyalty too (D27-179), so the section has none left
         to mark. */
      /* The channel manager (D27-178) and Contracts (D27-184) are BUILT;
         both stay in Distribution as working screens. */
      "Finance": ["Online payments"],
      "System": ["Room systems"],
    };
    for (const role of COMING_SOON_ROLES) {
      const sections = spacesFor(role, "5EL", ALL_ON).flatMap((place) => sidebarFor(role, "5EL", ALL_ON, place));
      const labels = sections.map((s) => s.label);
      expect(labels, role).not.toContain("Coming soon");
      expect(labels.indexOf("Sales and marketing"), role).toBe(labels.lastIndexOf("Guests") + 1);
      const marked = Object.fromEntries(sections
        .map((s) => [s.label, s.items.filter((i) => i.notBuilt).map((i) => i.label)] as const)
        .filter(([, items]) => items.length > 0));
      expect(marked, role).toEqual(NOT_BUILT);
      expect(sections.find((s) => s.label === "Sales and marketing")?.items.map((i) => i.label), role)
        .toContain("Contracts");
    }
    const all = Object.values(NOT_BUILT).flat();
    for (const role of ROLES.filter((r) => !COMING_SOON_ROLES.includes(r))) {
      /* Sales and marketing holds Leads and WhatsApp for everyone who sees
         guests (D27-170); its not-built entries stay hidden, below. Contracts
         to whoever reads companies (C-6); Distribution is Setup's and theirs. */
      const contracts = navigationFor(role, "5EL", ALL_ON).flatMap((s) => s.items).some((i) => i.label === "Contracts");
      expect(contracts, role).toBe(can(role, "view", "company"));
      for (const label of all) expect(searchable(role), `${role} finds ${label}`).not.toContain(label);
    }
  });

  it("refuses a page of a service not built yet to exactly the people the menu hides it from", () => {
    /* ⚠ THIS USED /coming-soon/spa AND HAD TO MOVE, 19 September. The spa
       and the laundry were built, so their Coming soon pages are gone —
       and `mayReach` answered TRUE for a path the navigation had never
       heard of (until D27-275, 4 October: it now refuses one). So an
       assertion naming a DELETED path did not test a refusal at all; it
       passed for the opposite reason and would have gone on passing.

       Named a page that is still Coming soon instead. When room systems
       is built, this line moves again — and that is the point: it is only
       ever a real check while the page it names still exists. */
    expect(mayReach("gm", "/coming-soon/room-systems")).toBe(true);
    expect(mayReach("front_desk", "/coming-soon/room-systems")).toBe(false);
    expect(mayReach("owner", "/h/:code/channels")).toBe(true);
    expect(mayReach("front_desk", "/h/:code/channels")).toBe(false);
  });
});

/* THE CHECK FOLLOWS THE NEAREST MENU ENTRY (the owner's D27-275 part 3).
   A page with no entry of its own (a record) takes its list's rule: the
   longest entry above its address, or the two lists AccountMenu names
   (D27-271). An address no entry covers is refused: mayReach failed open. */
describe("a page with no menu entry of its own", () => {
  const each = (list: string) => ({
    allowed: ROLES.filter((r) => mayReach(r, list)),
    refused: ROLES.filter((r) => !mayReach(r, list)),
  });

  it("is let through for whoever may open its list", () => {
    for (const [record, list] of [
      ["/h/:code/stays/:id/bill", "/h/:code/in-house"],
      ["/pos/:code/bill/:id", "/pos/:code/till"],
      ["/h/:code/groups/:id", "/h/:code/groups"],
    ] as const) {
      const { allowed } = each(list);
      expect(allowed.length, list).toBeGreaterThan(0);
      for (const role of allowed) expect(mayReach(role, record), `${role} ${record}`).toBe(true);
    }
  });

  it("is refused to whoever may not open its list", () => {
    for (const [record, list] of [
      ["/h/:code/stays/:id/bill", "/h/:code/in-house"],
      ["/pos/:code/bill/:id", "/pos/:code/till"],
      ["/h/:code/groups/:id", "/h/:code/groups"],
    ] as const) {
      const { refused } = each(list);
      expect(refused.length, list).toBeGreaterThan(0);
      for (const role of refused) expect(mayReach(role, record), `${role} ${record}`).toBe(false);
    }
  });

  it("reads a real address as its menu address", () => {
    for (const role of ROLES) {
      expect(mayReach(role, "/pos/5EL/bill/abc"), role).toBe(mayReach(role, "/pos/:code/till"));
      expect(mayReach(role, "/h/5EL/in-house"), role).toBe(mayReach(role, "/h/:code/in-house"));
    }
  });

  it("is refused to everybody when no menu entry covers it", () => {
    for (const role of ROLES) expect(mayReach(role, "/nowhere/at/all"), role).toBe(false);
  });
});

/* The menu is assembled from each service's own entries (the service-folder
   move, 15 September). Two ways that can go wrong without an error: an entry
   naming a section that does not exist simply never appears, and two entries
   claiming one place sort by accident. */
describe("the menu assembled from the services", () => {
  it("puts every entry in a section that exists", () => {
    const known = new Set(sectionKeys());
    expect(declaredEntries().filter((e) => !known.has(e.section)).map((e) => e.to)).toEqual([]);
  });

  it("gives no two entries the same place in a section", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const e of declaredEntries()) {
      const place = `${e.section} #${e.order}`;
      const other = seen.get(place);
      if (other) clashes.push(`${place}: ${other} and ${e.to}`);
      seen.set(place, e.to);
    }
    expect(clashes).toEqual([]);
  });
});

describe("Bar stock behind its switch (D27-367)", () => {
  const entries = (modules?: Record<string, boolean>) =>
    navigationFor("gm", "5EL", modules).flatMap((s) => s.items).map((i) => i.to);

  it("leaves the menu and every report list where the hotel has it off, and stays while unknown or on", () => {
    expect(entries({ bar_stock: true })).toContain("/pos/5EL/bar-stock");
    expect(entries(undefined), "unknown: kept, not flickered away").toContain("/pos/5EL/bar-stock");
    expect(entries({ bar_stock: false })).not.toContain("/pos/5EL/bar-stock");
    for (const path of ["/reports/bar-stock", "/reports/flr-daily", "/reports/flr-monthly", "/pos/:code/bar-stock"]) {
      expect(mayReach("gm", path, { bar_stock: true }), path).toBe(true);
      expect(mayReach("gm", path, { bar_stock: false }), path).toBe(false);
    }
    expect(mayReach("gm", "/reports/stock-on-hand", { bar_stock: false }), "the Store's own reports stay").toBe(true);
  });
});

describe("Kitchen stock (D27-378)", () => {
  it("is the kitchen manager's and the chef's, and Bar stock's switch never takes it away", () => {
    for (const role of ["kitchen_manager", "chef"] as const) {
      expect(mayReach(role, "/pos/:code/kitchen-stock", { bar_stock: false }), role).toBe(true);
    }
    for (const role of ["pos", "bar", "front_desk", "housekeeping"] as const) {
      expect(mayReach(role, "/pos/:code/kitchen-stock"), role).toBe(false);
    }
  });
});

/* ══════════════════════════════════════════════════════════════════
   THE MODULES (the owner's map of 9 December, M-1 and M-2)

   Each module its own menu: its work, its Reports, its Setup. The five places
   of 2 December before it. Regrouping only: no address and no permission
   changed.
   ══════════════════════════════════════════════════════════════════ */
describe("the modules", () => {
  const groups = (role: Role, place: Space) =>
    sidebarFor(role, "5EL", ALL_ON, place).map((s) => s.label);
  const items = (role: Role, place: Space) => Object.fromEntries(sidebarFor(role, "5EL", ALL_ON, place)
    .map((s) => [s.label, s.items.map((i) => i.label)]));

  it("gives the Front office its work, its reports and its setup, in the owner's order", () => {
    expect(items("owner", "front")).toEqual({
      "Home": ["My shift", "Dashboard", "Approvals", "Notifications"],
      "Rooms and calendar": ["Rooms", "Calendar"],
      "Bookings": ["New booking", "All bookings", "Arrivals", "In house", "Walk-ins", "Groups", "CRS bookings", "Waitlist"],
      "Guests in house": ["Guest requests", "Lost property", "Online check-in", "Guest messages", "Form III"],
      "Night audit": ["Night audit"],
      "Reports": ["All reports", "Manager report", "Business activity", "Night audit report", "No show", "Day use", "Monthly occupancy"],
      "Setup": ["Online check-in setup", "Booking sources", "Market segments", "Reservation types", "ID types",
        "VIP levels", "Times and rules", "Front desk rules"],
    });
  });

  it("lists each module's setup in the module, and keeps Settings to the hotel itself", () => {
    expect(items("owner", "housekeeping")).toEqual({
      "Housekeeping": ["Housekeeping", "Work orders", "Checklists", "Minibar", "Room amenities", "Wake-up calls"],
      /* The price list stays beside the Dockets, under laundry's own switch; linen to an outside
         laundry (release 44) is housekeeping's and its managers', and only Sent to laundry is in a working menu. */
      "Laundry": ["Dockets", "Price list", "Sent to laundry", "Outside laundries", "Laundry bills", "Linen pending"],
      "Reports": ["All reports", "Equipment report"],
      "Setup": ["Ready reasons"],
    });
    expect(items("owner", "pos")["Setup"]).toEqual(["Restaurant setup"]);
    expect(items("owner", "revenue")).toEqual({
      "Revenue": ["Revenue outlook"],
      "Reports": ["All reports", "Monthly statistics", "Yearly statistics"],
      "Setup": ["Rates", "Rate plans", "Meal plans", "Pricing rules", "Room discounts", "Discount at check-out", "Holidays", "Channel manager", "Rival prices"],
    });
    expect(items("owner", "accounts")["Setup"]).toEqual(
      ["Taxes", "Bank details", "Payment methods", "Card machines", "Extra charges", "Commission", "Pickup and drop", "Petty cash rules"]);
    expect(groups("owner", "accounts")).toEqual(["Cashiering", "Finance", "Reports", "Tax reports", "Setup"]);
    expect(groups("owner", "stores")).toEqual(["Stores and purchasing", "Reports"]);
    expect(groups("owner", "sales")).toEqual(["Guests", "Sales and marketing"]);
    expect(groups("owner", "group")).toEqual(["Across properties"]);
    expect(items("owner", "settings")).toEqual({
      "Property": ["Profile", "Set up this hotel", "Backfill data", "Bring in old data", "Import data",
        "Logo and photos", "Highlights", "Amenities", "Cancellation terms", "Group", "Policies", "Documents"],
      "Rooms": ["Room types"],
      "Messages": ["Guest messages on/off", "Email wording", "Daily report emails", "Scheduled reports"],
      "People and security": ["People", "Roles and permissions", "Audit log", "Activity", "Sign-ins and devices", "Signing in",
        "Data protection"],
      "Modules and connections": ["Modules", "CRS connection", "Integrations", "Connection health", "System health"],
      "System": ["Design system", "Room systems"],
    });
    /* A module's setup page keeps its address. */
    const rates = sidebarFor("owner", "5EL", ALL_ON, "revenue").flatMap((s) => s.items).find((i) => i.label === "Rates");
    expect(rates?.to).toBe("/settings/rates/rates");
  });

  it("puts in each module's menu only that module's groups and screens", () => {
    for (const role of ROLES) {
      if (spacesFor(role, "5EL", ALL_ON).length === 1 && spacesFor(role, "5EL", ALL_ON)[0] === "pos") continue;
      for (const place of PLACES) {
        for (const section of sidebarFor(role, "5EL", ALL_ON, place)) {
          expect(section.space ?? "front", `${role} ${place} ${section.label}`).toBe(place);
          for (const item of section.items) {
            /* All reports is every module's; a link to another module's screen says where it goes (↗). */
            if (item.to === "/reports") continue;
            expect(item.leaves ?? spaceOf(item.to), `${role} ${place} ${item.label}`)
              .toBe(item.leaves ? spaceOf(item.to) : place);
          }
        }
      }
    }
  });

  it("tells a screen's module from its address, a record by its list's", () => {
    for (const [path, place] of [
      ["/", "front"], ["/h/5EL/stay", "front"], ["/h/5EL/stays/abc/bill", "front"],
      ["/h/5EL/night-audit", "front"], ["/reports/manager", "front"], ["/h/5EL/form-c", "front"],
      ["/settings/front-desk/front-desk", "front"], ["/h/5EL/booking-sources", "front"],
      ["/h/5EL/housekeeping", "housekeeping"], ["/h/5EL/laundry", "housekeeping"],
      ["/settings/lists/reasons", "housekeeping"], ["/reports/equipment", "housekeeping"],
      ["/pos/5EL/tables", "pos"], ["/pos/5EL/bill/abc", "pos"], ["/reports/voids", "pos"], ["/pos/5EL/setup", "pos"],
      ["/h/5EL/revenue-outlook", "revenue"], ["/h/5EL/rates", "revenue"], ["/settings/rates/rates", "revenue"],
      ["/settings/connections/rivals-prices", "revenue"], ["/reports/monthly-stats", "revenue"],
      ["/h/5EL/folios", "accounts"], ["/settings/rates/taxes", "accounts"], ["/settings/money/pickup", "accounts"], ["/reports/gstr-1", "accounts"],
      ["/reports/accounting", "accounts"], ["/h/5EL/supplier-dues", "accounts"],
      ["/h/5EL/stores", "stores"], ["/reports/stock-on-hand", "stores"],
      ["/guests/abc", "sales"], ["/companies/abc", "sales"], ["/h/5EL/leads", "sales"],
      ["/h/5EL/banquet", "banquet"], ["/h/5EL/spa", "spa"], ["/all-properties", "group"],
      ["/settings", "settings"], ["/settings/property/profile", "settings"], ["/people", "settings"],
      ["/admin/users", "settings"],
    ] as const) {
      expect(spaceOf(path), path).toBe(place);
    }
  });

  it("draws a module only for whoever has something in it", () => {
    const every: Space[] = ["front", "housekeeping", "pos", "revenue", "accounts", "stores", "sales", "banquet", "spa", "settings", "group"];
    for (const [role, places] of [
      ["owner", every],
      ["gm", every],
      ["hotel_manager", every],
      /* The same screens as before: the drawer is Accounts', Wake-up calls and
         the Dockets Housekeeping's, the guest list Sales and guests'. */
      ["front_desk", ["front", "housekeeping", "pos", "accounts", "sales"]],
      ["housekeeping", ["front", "housekeeping", "stores"]],
      ["stores", ["front", "stores"]],
      ["pos", ["pos"]],
      ["chef", ["pos"]],
    ] as const) {
      expect(spacesFor(role, "5EL", { ...ALL_ON, spa: true }), role).toEqual(places);
    }
    /* Banquet and the Spa only where switched on. */
    expect(spacesFor("owner", "5EL", { ...ALL_ON, banquet: false, spa: false })).not.toContain("banquet");
    expect(spacesFor("owner", "5EL", { ...ALL_ON, banquet: false, spa: false })).not.toContain("spa");
  });

  it("lets everybody open every screen of every module's menu - nothing moved out of reach", () => {
    for (const role of ROLES) {
      for (const place of spacesFor(role, ":code", ALL_ON)) {
        for (const item of sidebarFor(role, ":code", ALL_ON, place).flatMap((s) => s.items)) {
          expect(mayReach(role, item.to, ALL_ON), `${role} ${item.to}`).toBe(true);
        }
      }
    }
  });
});
