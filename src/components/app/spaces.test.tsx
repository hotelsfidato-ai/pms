import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AGRA_HOTEL, go, signedIn, startSignedIn } from "@/test/app";
import App from "@/App";
import { flatNavigationFor, mayReach, sidebarFor, spaceOf, spacesFor, type Space } from "./navigation";
import type { Role } from "@/lib/permissions";
import { useUi } from "@/lib/ui";

/* ══════════════════════════════════════════════════════════════════
   THE MODULES, ONE SIGN-IN (D27-249, D27-256; five places on 2 December,
   modules on 9 December - navigation.test.ts pins each module's menu)

   Each module its own menu; the waiter, the chef and the kitchen manager
   have the Restaurant and bar only. No permission changes: who may open a
   screen is as it was.
   ══════════════════════════════════════════════════════════════════ */

const ALL_ON = { pos: true, banquet: true, reception_pos: true, laundry: true };
const labels = (role: Role, space: Space) =>
  sidebarFor(role, "5EL", ALL_ON, space).flatMap((s) => s.items.map((i) => i.label));

const ALL: Space[] = ["front", "housekeeping", "pos", "revenue", "accounts", "stores", "sales", "banquet", "spa", "settings", "group"];
describe("who has which module", () => {
  it.each([
    ["owner", ALL],
    ["admin", ALL],
    ["gm", ALL],
    ["hotel_manager", ALL],
    ["front_desk", ["front", "housekeeping", "pos", "accounts", "sales"]],
    /* Settings for the accountant and a viewer: the developers' Design system only, in a development build. */
    ["finance", ["front", "housekeeping", "pos", "revenue", "accounts", "stores", "sales", "banquet", "settings", "group"]],
    ["read_only", ["front", "housekeeping", "pos", "revenue", "accounts", "stores", "sales", "banquet", "settings", "group"]],
    ["pos", ["pos"]],
    ["bar", ["pos"]],
    ["chef", ["pos"]],
    ["kitchen_manager", ["pos"]],
    ["housekeeping", ["front", "housekeeping", "stores"]],
    ["stores", ["front", "stores"]],
    ["revenue_manager", ["front", "housekeeping", "pos", "revenue", "accounts", "banquet", "settings", "group"]],
  ] as const)("%s: %j", (role, spaces) => {
    expect(spacesFor(role, "5EL", ALL_ON)).toEqual(spaces);
  });

  it("gives reception the Restaurant and bar only where the hotel lets reception use the POS", () => {
    expect(spacesFor("front_desk", "5EL", { ...ALL_ON, reception_pos: false }))
      .toEqual(["front", "housekeeping", "accounts", "sales"]);
  });

  it("keeps the restaurant's reports for whoever reads them at a hotel without a restaurant, not its till", () => {
    expect(spacesFor("owner", "5EL", { ...ALL_ON, pos: false })).toContain("pos");
    expect(sidebarFor("owner", "5EL", { ...ALL_ON, pos: false }, "pos").map((s) => s.label)).toEqual(["Reports"]);
  });

  it("tells the module from the address", () => {
    expect(spaceOf("/settings")).toBe("settings");
    expect(spaceOf("/settings/rates/taxes")).toBe("accounts");
    expect(spaceOf("/pos/5EL/tables")).toBe("pos");
    expect(spaceOf("/h/5EL/stay")).toBe("front");
    expect(spaceOf("/")).toBe("front");
    expect(spaceOf("/reports/manager")).toBe("front");
    expect(spaceOf("/h/5EL/stores")).toBe("stores");
    expect(spaceOf("/h/5EL/rates")).toBe("revenue");
  });
});

describe("each module's menu", () => {
  it("moves the restaurant's screens out of the Front office menu and into its own", () => {
    for (const gone of ["Tables", "Till", "Kitchen", "Charges to rooms", "Settings"]) {
      expect(labels("owner", "front"), gone).not.toContain(gone);
    }
    const pos = sidebarFor("owner", "5EL", ALL_ON, "pos").filter((s) => s.label !== "Reports").flatMap((s) => s.items);
    expect(pos.map((i) => i.label)).toEqual([
      "Tables", "Table bookings", "Till", "Bill history", "Terminal", "Kitchen", "Bar stock", "Menu",
      "Close restaurant day", "Charges to rooms", "Restaurant setup",
    ]);
    expect(pos.filter((i) => !i.to.startsWith("/pos/5EL/")).map((i) => i.to)).toEqual([]);
    expect(labels("front_desk", "pos")).toEqual(["Tables", "Till", "Bill history", "Terminal", "Close restaurant day"]);
  });

  it("keeps the waiter's, chef's and kitchen manager's whole menu in their one space (Q3)", () => {
    expect(labels("pos", "pos")).toEqual(["Guest requests", "Tables", "Till", "Terminal", "Close restaurant day"]);
    /* Notifications first (Home) and the Store last (the Back office's), 2 December. */
    expect(labels("kitchen_manager", "pos")).toEqual(
      ["Notifications", "Guest requests", "Kitchen", "Kitchen stock", "Menu", "Close restaurant day", "Store"]);
  });

  it("groups the console as the plan does, and draws a group only when it holds something", () => {
    const owner = sidebarFor("owner", "5EL", ALL_ON, "settings");
    /* The hotel only (9 December): each module's own setup is in its module. */
    expect(owner.map((s) => s.label)).toEqual([
      "Property", "Rooms", "Messages", "People and security", "Modules and connections",
      /* Settings' screens no console page links (2 December). */
      "System",
    ]);
    expect(owner.at(-1)!.items.map((i) => i.label)).toEqual(["Design system", "Room systems"]);
    const people = owner.find((s) => s.label === "People and security")!.items;
    expect(people.map((i) => i.label)).toEqual(
      ["People", "Roles and permissions", "Audit log", "Activity", "Sign-ins and devices", "Signing in",
        /* K-12 (14 December): the guest page's data-protection contact, and D18-2's switch. */
        "Data protection"]);
    /* R30: every setup screen is a console page, the moved ones once (their
       old entries gone for whoever opens the page), and nothing leaves for
       another place: the day's screens (Guest messages) are their own place's. */
    const all = owner.flatMap((s) => s.items);
    const revenue = sidebarFor("owner", "5EL", ALL_ON, "revenue").flatMap((s) => s.items);
    expect(revenue.filter((i) => i.label === "Rates")).toEqual([expect.objectContaining({ to: "/settings/rates/rates" })]);
    expect(all.filter((i) => i.label === "Rates")).toEqual([]);
    expect(all.filter((i) => i.label === "People")).toEqual([expect.objectContaining({ to: "/settings/people/people" })]);
    expect(all.filter((i) => i.leaves)).toEqual([]);
    expect(all.find((i) => i.label === "Guest messages")).toBeUndefined();
    expect(flatNavigationFor("owner", "5EL", ALL_ON).map((i) => i.to))
      .not.toEqual(expect.arrayContaining(["/h/5EL/rates", "/people", "/admin/integrations"]));
    /* The Hotel Manager has no console: Rates and People stay at their old addresses. */
    expect(labels("hotel_manager", "settings")).toEqual(expect.arrayContaining(["People"]));
    expect(sidebarFor("hotel_manager", "5EL", ALL_ON, "revenue").flatMap((s) => s.items.map((i) => i.to)))
      .toContain("/h/5EL/rates");
    expect(mayReach("hotel_manager", "/settings/people/people")).toBe(false);
    const roomTypes = owner.find((s) => s.label === "Rooms")!.items[0]!;
    expect(roomTypes).toMatchObject({ to: "/settings/rooms/room-types" });   // P3 took it over (D27-258)
    expect(sidebarFor("owner", "5EL", ALL_ON, "accounts").flatMap((s) => s.items).find((i) => i.label === "Taxes"))
      .toMatchObject({ to: "/settings/rates/taxes" });

    /* The GM: no module switches, no roles matrix, no sign-ins, integrations or system health. */
    const gm = labels("gm", "settings");
    for (const gone of ["Modules", "Roles and permissions", "Sign-ins", "Integrations", "System health"]) {
      expect(gm, gone).not.toContain(gone);
    }
    expect(labels("gm", "accounts")).toContain("Taxes");
    expect(labels("owner", "settings")).toEqual(expect.arrayContaining(["Modules", "Integrations", "System health"]));
  });

  it("keeps every console page in Find a screen and behind the menu's own rule", () => {
    expect(flatNavigationFor("owner", "5EL", ALL_ON).map((i) => i.to)).toContain("/settings/rates/taxes");
    expect(mayReach("owner", "/settings/connections/modules")).toBe(true);
    expect(mayReach("gm", "/settings/connections/modules")).toBe(false);
    expect(mayReach("hotel_manager", "/settings/rates/taxes")).toBe(false);
    expect(mayReach("front_desk", "/pos/:code/tables")).toBe(true);
    expect(mayReach("housekeeping", "/pos/:code/tables")).toBe(false);
  });
});

describe("the addresses", () => {
  beforeEach(() => {
    startSignedIn();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const as = (role: Role | "group-admin") => signedIn({
    scope: {
      staffId: "22222222-2222-2222-2222-222222222222", email: "someone@fidato.in", fullName: "Someone",
      isGroupAdmin: role === "group-admin",
      hotels: role === "group-admin" ? [] : [{ hotelId: AGRA_HOTEL, role }],
    },
  });
  const lands = async (from: string, to: string) => {
    go(from);
    render(<App />);
    await waitFor(() => expect(window.location.pathname + window.location.search, from).toBe(to));
    cleanup();
  };

  it.each([
    ["/h/5EL/floor", "/pos/5EL/tables"],
    ["/h/5EL/till", "/pos/5EL/till"],
    ["/h/5EL/till/terminal?outlet=1", "/pos/5EL/terminal?outlet=1"],
    ["/h/5EL/kitchen", "/pos/5EL/kitchen"],
    ["/h/5EL/menu", "/pos/5EL/menu"],
    ["/h/5EL/till/day-end", "/pos/5EL/day-end"],
    ["/h/5EL/table-bookings", "/pos/5EL/table-bookings"],
    ["/h/5EL/till/setup", "/pos/5EL/setup"],
    ["/h/5EL/till/bill/abc", "/pos/5EL/bill/abc"],
    ["/h/5EL/pos", "/pos/5EL/room-charges"],
  ])("sends the restaurant's old %s to %s", async (from, to) => {
    as("group-admin");
    await lands(from, to);
  });

  it.each([
    ["/settings", "/settings/property/profile"],
    ["/settings/property", "/settings/property/profile"],
    ["/settings/rates-and-taxes", "/settings/rates/taxes"],
    ["/settings/taxes-and-billing", "/settings/rates/taxes"],
    ["/settings/operations", "/settings/front-desk/times-and-rules"],
    ["/settings/people", "/settings/people/signing-in"],
    ["/settings/modules-and-connections", "/settings/connections/modules"],
    ["/admin/settings", "/settings/property/profile"],
    ["/admin/configuration", "/settings/rates/taxes"],
    ["/h/5EL/settings/taxes-and-billing", "/settings/rates/taxes"],
  ])("sends Settings' old %s to %s", async (from, to) => {
    as("group-admin");
    await lands(from, to);
  });

  /* R30: each setup screen moved into the console; its old address sends
     whoever may open the page there (ToConsole). */
  it.each([
    ["/h/5EL/rates", "/settings/rates/rates"],
    ["/h/5EL/cancellation-terms", "/settings/property/cancellation-terms"],
    ["/h/5EL/booking-sources", "/settings/lists/booking-sources"],
    ["/h/5EL/channels", "/settings/connections/channels"],
    ["/people", "/settings/people/people"],
    ["/admin/integrations", "/settings/connections/integrations"],
    ["/admin/system-health", "/settings/connections/system-health"],
  ])("sends the moved-in %s to %s", async (from, to) => {
    as("group-admin");
    await lands(from, to);
  });

  it("keeps People at /people for the Hotel Manager, who has no Settings", async () => {
    as("hotel_manager");
    go("/people");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "People" }, { timeout: 10000 })).toBeTruthy();
    expect(window.location.pathname).toBe("/people");
  });

  it("lists every console page in the side menu itself: its groups, Find a setting, the open page marked", async () => {
    as("group-admin");
    go("/settings/rooms/room-types");
    render(<App />);
    /* The owner, 9 December: the list is inside the side menu, not a second one beside it. */
    expect(screen.queryByRole("navigation", { name: "Settings pages" })).toBeNull();
    const rail = screen.getAllByRole("complementary")[0]!;
    const hrefs = () => within(rail).getAllByRole("link").map((a) => a.getAttribute("href"));
    await waitFor(() => expect(hrefs()).toContain("/settings/rooms/room-types"), { timeout: 10000 });
    const rooms = within(rail).getAllByRole("link").find((a) => a.getAttribute("href") === "/settings/rooms/room-types")!;
    expect(rooms.getAttribute("aria-current")).toBe("page");
    expect(rail.textContent).toContain("Back to front office");
    expect(rail.textContent).toContain("Modules and connections");
    const find = within(rail).getByRole("searchbox", { name: "Find a setting" });
    fireEvent.change(find, { target: { value: "GSTIN" } });
    expect(hrefs()).toContain("/settings/property/profile");
    expect(hrefs()).not.toContain("/settings/rooms/room-types");
    fireEvent.change(find, { target: { value: "nothing like this" } });
    expect(within(rail).getByText("No setting called that.")).toBeTruthy();
  });

  it("opens a module's setup page in that module's menu, at its old address (9 December)", async () => {
    as("group-admin");
    go("/settings/rates/taxes");
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: "Taxes" }, { timeout: 10000 });
    const rail = screen.getAllByRole("complementary")[0]!;
    const taxes = within(rail).getAllByRole("link").find((a) => a.getAttribute("href") === "/settings/rates/taxes")!;
    expect(taxes.getAttribute("aria-current")).toBe("page");
    /* Accounts' menu: its cashiering and reports, no Settings search. */
    expect(within(rail).getAllByRole("link").map((a) => a.getAttribute("href"))).toContain("/h/AGR/folios");
    expect(within(rail).queryByRole("searchbox", { name: "Find a setting" })).toBeNull();
    expect(screen.getByRole("button", { name: "Module: Accounts. Change module" })).toBeTruthy();
  });

  it("on a phone, Settings opens the one side menu on Settings' pages, never a second list", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)", addEventListener() {}, removeEventListener() {},
    }));
    as("group-admin");
    go("/settings");
    render(<App />);
    /* The first page opens, and the menu drawer is open over it. */
    await waitFor(() => expect(window.location.pathname).not.toBe("/settings"), { timeout: 10000 });
    expect(useUi.getState().mobileNavOpen).toBe(true);
    expect(screen.queryByRole("navigation", { name: "Settings pages" })).toBeNull();
    expect(screen.queryByRole("link", { name: "All settings" })).toBeNull();
    useUi.getState().setMobileNavOpen(false);
  });

  it("opens a console page, and sends the GM from one they may not see to their first", async () => {
    as("group-admin");
    go("/settings/rates/taxes");
    render(<App />);
    /* A lazy Settings page, first loaded under the full gates' load: past 5 s on this disk (5 Oct). */
    expect(await screen.findByRole("heading", { level: 1, name: "Taxes" }, { timeout: 10000 })).toBeTruthy();
    cleanup();

    as("gm");
    await lands("/settings/connections/modules", "/settings/property/profile");
  });

  it("offers the switcher to whoever has two modules, and not to the waiter; the phone bar likewise", async () => {
    as("group-admin");
    go("/settings/property/profile");
    render(<App />);
    /* One button naming the module, opening the list (9 December: eleven never fit in a row). */
    const button = await screen.findByRole("button", { name: "Module: Settings. Change module" }, { timeout: 10000 });
    fireEvent.keyDown(button, { key: "Enter" });
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Front office", "Housekeeping", "Restaurant and bar", "Revenue", "Accounts", "Stores and purchasing",
      "Sales and guests", "Banquet", "Spa", "Settings", "Across properties"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByRole("navigation", { name: "Phone bar" })).toBeTruthy();
    /* + New booking on every module (r40): the top bar's and the phone bar's, CSS shows one at a time. */
    expect(screen.getAllByRole("button", { name: "New booking" })).toHaveLength(2);
    cleanup();

    as("group-admin");
    go("/h/5EL/arrivals");
    render(<App />);
    /* The top bar's and the phone bar's: CSS shows one at a time. */
    expect(await screen.findAllByRole("button", { name: "New booking" }, { timeout: 10000 })).toHaveLength(2);
    cleanup();

    as("pos");
    go("/pos/5EL/tables");
    render(<App />);
    await screen.findAllByRole("link", { name: /Tables/ });
    expect(screen.queryByRole("button", { name: /Change module/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "New booking" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Phone bar" })).toBeNull();
  });
});

describe("+ New booking from the chrome (2 December)", () => {
  beforeEach(() => {
    startSignedIn();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    signedIn({ scope: {
      staffId: "22222222-2222-2222-2222-222222222222", email: "gm@fidato.in", fullName: "GM",
      isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "gm" }],
    } });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("opens Quick booking from the top bar, and N does too on a Front office screen with no button of its own", async () => {
    go("/h/5EL/arrivals");
    render(<App />);
    const buttons = await screen.findAllByRole("button", { name: "New booking" }, { timeout: 10000 });
    fireEvent.click(buttons[0]!);
    expect(await screen.findByRole("dialog", { name: "Quick booking" }, { timeout: 10000 })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Quick booking" })).toBeNull());
    fireEvent.keyDown(document.body, { key: "n" });
    expect(await screen.findByRole("dialog", { name: "Quick booking" })).toBeTruthy();
    /* One dialog for one press. */
    expect(screen.getAllByRole("dialog", { name: "Quick booking" })).toHaveLength(1);
  });

  it("leaves N to the page's own button where there is one, so one press opens one dialog", async () => {
    go("/h/5EL/stay");
    render(<App />);
    await screen.findAllByRole("button", { name: "New booking" }, { timeout: 10000 });
    await waitFor(() => expect(document.querySelector("[data-new-booking]")).not.toBeNull(), { timeout: 10000 });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(await screen.findAllByRole("dialog", { name: "Quick booking" })).toHaveLength(1);
  });
});
