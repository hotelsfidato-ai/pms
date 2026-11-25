import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { HOTEL, startSignedIn } from "@/test/app";
import { useToastStore } from "@/components/ui";
import type { DayEnd, MenuItem, Order } from "@/modules/pos/data/till";
import TerminalPage from "@/modules/pos/pages/Terminal";
import TillPage from "@/modules/pos/pages/Till";
import FloorPage from "@/modules/pos/pages/Floor";
import DayEndPage from "@/modules/pos/pages/DayEnd";
import { OrderPad } from "@/modules/pos/flows/OrderPad";

/* ══════════════════════════════════════════════════════════════════
   WAVE 3 FOR THE RESTAURANT (the owner's D27-400, 25 November)

   UXO-33  Tables' tile says Print and Bill under its two icons.
   UXO-12  the table, room and tip boxes are labelled in sight.
   UXO-13  Enter in the table box opens the order (a form).
   VIS-07  the Terminal's big buttons are the kit's xl.
   UXO-35  Change outlet asks first.
   UXO-14  the Till and the Terminal have the pad's search and chips.
   UXO-17  on a phone the pad folds the dishes already sent.
   UXO-24  a day-end blocker links to its fix.
   Undo    a Taken on the Terminal or Tables can be undone from the message.
   ══════════════════════════════════════════════════════════════════ */

vi.mock("@/lib/useLiveOrders", () => ({ useLiveOrders: () => ({ live: false }) }));

const { ApiError } = apiModule;
const API = `/api/hotels/${HOTEL}`;
type Call = { path: string; method: string; body: unknown };

beforeEach(() => {
  startSignedIn();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  useToastStore.setState({ toasts: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  try { localStorage.clear(); } catch { /* jsdom without storage */ }
});

function server(routes: Record<string, (body: unknown) => unknown>) {
  const calls: Call[] = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const path = url.split("?")[0]!;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    const answer = routes[`${method} ${path}`];
    if (!answer) throw new ApiError(500, "Request failed (500).");
    return answer(body) as never;
  });
  return calls;
}

function renderAt(path: string, route: string, element: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={route} element={element} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const dish = (id: string, name: string): MenuItem => ({
  id, name, price: 320, taxRate: 5, isActive: true,
  shortCode: null, isVeg: true, isFavourite: false, offUntil: null, offReason: null,
  prepMinutes: null, ownPrepMinutes: null, course: null, ownCourse: null,
  variations: [], addonGroups: [],
});
const MENU = { categories: [
  { id: "c-1", name: "Starters", prepMinutes: null, course: null, items: [dish("i-1", "Paneer Tikka")] },
  { id: "c-2", name: "Breads", prepMinutes: null, course: null, items: [dish("i-2", "Butter Roti")] },
] };

const anOrder = (over: Partial<Order> = {}): Order => ({
  id: "o-5", orderNo: "20260825-5", outlet: "REST", outletName: "Fidato Restaurant",
  hotelName: "5 Elements Akkalkot", hotelCity: null, hotelGstin: null,
  table: "AC7", status: "open", businessDate: "2026-08-25", paymentMethod: null,
  openedBy: "Owner", settledBy: null, settledAt: null, abandonedReason: null,
  ticketId: null, eventId: null, eventTitle: null,
  lines: [{
    id: "l-1", name: "Paneer Tikka", qty: 1, unitPrice: 320, taxRate: 5,
    note: null, voided: false, kotStatus: "ready", addedBy: "Owner",
    parentLineId: null, isAddon: false, variationId: null,
  }],
  net: 320, discount: 0, discountType: null, discountValue: null,
  discountReason: null, promotionId: null, promotionName: null,
  taxable: 320, tax: 16, taxes: [{ scheme: "gst", rate: 5, tax: 16 }],
  gross: 336, roundOff: 0, payable: 336, tenders: [],
  covers: null, waiter: null, orderType: "dine_in", customerName: null,
  customerPhone: null, customerAddress: null, customerLocality: null, heldAt: null,
  ...over,
});

function terminal(extra: Record<string, (body: unknown) => unknown> = {}) {
  localStorage.setItem("fidato.terminal-outlet", "REST");
  const calls = server({
    [`GET ${API}/pos/outlets`]: () => [{ code: "REST", name: "Fidato Restaurant", category: "food",
      hasKey: false, isActive: true, bills: 0 }],
    [`GET ${API}/till/menu`]: () => MENU,
    [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [{
      id: "o-5", orderNo: "20260825-5", outlet: "REST", table: "AC7", status: "open",
      businessDate: "2026-08-25", gross: 336, paymentMethod: null, openedAt: "2026-08-25T19:00", lines: 1 }] }),
    [`GET ${API}/till/orders/o-5`]: () => anOrder(),
    [`GET ${API}/till/numbered-addons`]: () => ({ addons: [] }),
    [`GET ${API}/till/rooms`]: () => ({ rooms: [] }),
    [`GET ${API}/till/guest-orders`]: () => ({ orders: [] }),
    ...extra,
  });
  renderAt(`/pos/${HOTEL}/terminal`, "/pos/:code/terminal", <TerminalPage />);
  return calls;
}

/** The newest message's Undo, pressed. */
const pressUndo = () => {
  const last = useToastStore.getState().toasts.at(-1);
  expect(last?.action?.label, "no Undo on the message").toBe("Undo");
  act(() => last!.action!.onClick());
};

describe("the Terminal", () => {
  it("labels the table box, and Enter opens the order with the kit's xl button (UXO-12, UXO-13, VIS-07)", async () => {
    const calls = terminal({
      [`POST ${API}/till/orders`]: () => ({ ...anOrder({ lines: [] }), ok: true }),
    });
    const box = await screen.findByLabelText("Table, or where it goes");
    const open = screen.getByRole("button", { name: "Open the order" });
    expect(open.className, "the kit's xl").toMatch(/\bh-16\b.*\btext-xl\b|\btext-xl\b.*\bh-16\b/);
    fireEvent.change(box, { target: { value: "AC4" } });
    fireEvent.submit(box.closest("form")!);
    await vi.waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === `${API}/till/orders`)?.body)
      .toMatchObject({ outlet: "REST", table: "AC4" }));
  });

  it("asks before Change outlet unlocks it (UXO-35)", async () => {
    terminal();
    await screen.findByText("This terminal is locked to Fidato Restaurant.");
    fireEvent.click(screen.getByRole("button", { name: "Change outlet" }));
    const dialog = await screen.findByRole("dialog", { name: "Unlock this terminal from Fidato Restaurant?" });
    expect(localStorage.getItem("fidato.terminal-outlet"), "unlocked before the answer").toBe("REST");
    fireEvent.click(within(dialog).getByRole("button", { name: "Unlock it" }));
    await vi.waitFor(() => expect(localStorage.getItem("fidato.terminal-outlet")).toBeNull());
    expect(await screen.findByText(/Which outlet is this terminal in/)).toBeTruthy();
  });

  it("shows the pad's section chips on the menu, and the room and tip labelled (UXO-14, UXO-12)", async () => {
    terminal();
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    expect(await screen.findByRole("button", { name: /^Butter Roti/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Starters", pressed: false }));
    expect(screen.queryByRole("button", { name: /^Butter Roti/ }), "the chip did not narrow the menu").toBeNull();
    fireEvent.change(screen.getByLabelText("Search the menu"), { target: { value: "roti" } });
    expect(screen.getByRole("button", { name: /^Butter Roti/ }), "a search looks across the menu").toBeTruthy();

    expect(screen.getByText("Tip for the staff").tagName).toBe("LABEL");
    fireEvent.click(screen.getByRole("button", { name: "Charge to a room" }));
    expect((await screen.findByText("Room", { selector: "label" })).getAttribute("for")).toBe("terminal-room");
  });

  it("Taken can be undone from its message (wave 3)", async () => {
    const calls = terminal({
      [`POST ${API}/till/orders/o-5/taken`]: () => ({ ...anOrder(), ok: true }),
    });
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Taken: Paneer Tikka" }));
    await vi.waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Paneer Tikka taken"));
    pressUndo();
    await vi.waitFor(() => expect(calls.filter((c) => c.path.endsWith("/taken")).map((c) => c.body))
      .toEqual([{ lineIds: ["l-1"] }, { lineIds: ["l-1"], undo: true }]));
  });
});

describe("Tables", () => {
  const FLOOR = {
    outlet: { code: "REST", name: "Fidato Restaurant", closedUntil: null, closedReason: null },
    sections: [{ id: "s-1", name: "A/C", tables: [{
      id: "t-7", label: "AC7", seats: 4, row: 1, col: 1, orderId: "o-5", orderNo: "20260825-5",
      state: "kot", minutes: 12, payable: 1050, ready: 2, readyIds: ["l-1", "l-2"],
    }] }],
  };

  it("says Print and Bill under the tile's icons, and Taken can be undone (UXO-33, wave 3)", async () => {
    const calls = server({
      [`GET ${API}/till/floor`]: () => FLOOR,
      [`GET ${API}/till/access`]: () => ({ ok: true }),
      [`POST ${API}/till/orders/o-5/taken`]: () => ({ ok: true, id: "o-5", lines: [] }),
    });
    renderAt(`/pos/${HOTEL}/tables`, "/pos/:code/tables", <FloorPage />);
    expect((await screen.findByRole("button", { name: "Print the bill for AC7" })).textContent).toBe("Print");
    expect(screen.getByRole("button", { name: "Open AC7" }).textContent).toBe("Bill");

    fireEvent.click(screen.getByRole("button", { name: "Taken: the 2 ready at AC7" }));
    await vi.waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Taken at AC7"));
    pressUndo();
    await vi.waitFor(() => expect(calls.filter((c) => c.path.endsWith("/taken")).map((c) => c.body))
      .toEqual([{ lineIds: ["l-1", "l-2"] }, { lineIds: ["l-1", "l-2"], undo: true }]));
  });
});

describe("the Till", () => {
  it("labels the table box, Enter opens the order, and the menu has search and chips (UXO-12, UXO-13, UXO-14)", async () => {
    const calls = server({
      [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [] }),
      [`GET ${API}/till/menu`]: () => MENU,
      [`GET ${API}/till/orders/o-5`]: () => anOrder({ lines: [] }),
      [`GET ${API}/till/rooms`]: () => ({ rooms: [] }),
      [`GET ${API}/till/promotions`]: () => ({ freehandCapPercent: 10, promotions: [] }),
      [`GET ${API}/till/numbered-addons`]: () => ({ addons: [] }),
      [`POST ${API}/till/orders`]: () => ({ ...anOrder({ lines: [] }), ok: true }),
    });
    renderAt(`/pos/${HOTEL}/till`, "/pos/:code/till", <TillPage />);
    const box = await screen.findByLabelText("Table, or where it goes");
    fireEvent.change(box, { target: { value: "B2" } });
    fireEvent.submit(box.closest("form")!);
    await vi.waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === `${API}/till/orders`)?.body)
      .toMatchObject({ outlet: "REST", table: "B2" }));

    expect(await screen.findByRole("button", { name: /^Butter Roti/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Starters", pressed: false }));
    expect(screen.queryByRole("button", { name: /^Butter Roti/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Paneer Tikka/ })).toBeTruthy();
    expect(screen.getByLabelText("Search the menu")).toBeTruthy();
  });
});

describe("the waiter's pad on a phone (UXO-17)", () => {
  const SENT = anOrder({ lines: [
    { ...anOrder().lines[0]!, id: "l-1", kotStatus: "sent", qty: 2, itemId: "i-1" },
    { ...anOrder().lines[0]!, id: "l-2", name: "Butter Roti", kotStatus: "sent", qty: 4, itemId: "i-2" },
  ] });
  const pad = () => {
    server({
      [`GET ${API}/till/menu`]: () => MENU,
      [`GET ${API}/till/numbered-addons`]: () => ({ addons: [] }),
      [`GET ${API}/till/orders/o-5`]: () => SENT,
      [`GET ${API}/banquet/attachable`]: () => ({ enabled: false, businessDate: "2026-08-25", functions: [] }),
    });
    renderAt(`/pos/${HOTEL}/tables`, "/pos/:code/tables", (
      <OrderPad hotelId={HOTEL} outlet="REST" tableId="t-7" tableLabel="AC7" orderId="o-5"
                open onOpenChange={() => {}} onSent={() => {}} />
    ));
  };

  it("folds the dishes already sent, so the menu is near the top", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width"), media: q,
      addEventListener() {}, removeEventListener() {} }));
    pad();
    const summary = await screen.findByText("6 dishes already sent");
    expect((summary.closest("details") as HTMLDetailsElement).open, "folded on a phone").toBe(false);
  });

  it("keeps them open on a wide screen, where they are a column of their own", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q,
      addEventListener() {}, removeEventListener() {} }));
    pad();
    const summary = await screen.findByText("6 dishes already sent");
    expect((summary.closest("details") as HTMLDetailsElement).open).toBe(true);
  });
});

describe("Close restaurant day (UXO-24)", () => {
  it("links each blocker to its fix: an open bill to the Till, an uncleared table to Tables", async () => {
    const day: DayEnd = {
      outlet: { code: "REST", name: "Fidato Restaurant" },
      businessDate: "2026-08-25",
      summary: { settledOrders: 0, settledValue: 0, abandonedOrders: 0, abandonedValue: 0,
        compOrders: 0, discountGiven: 0, byMethod: {} },
      blockers: [
        { id: "open_orders", reason: "There is 1 bill still open.", detail: "20260825-9",
          orders: [{ id: "o-9", orderNo: "20260825-9" }] },
        { id: "uncleared_tables", reason: "1 table has a settled bill that was never cleared.", detail: "AC7" },
      ],
      movements: [],
      cash: { opening: 0, expected: 0, counted: 0, variance: 0, varianceReason: null, denominations: [] },
      closedAt: null, closedBy: null, opened: true,
    };
    server({ [`GET ${API}/till/day-end`]: () => day });
    renderAt(`/pos/${HOTEL}/day-end`, "/pos/:code/day-end", <DayEndPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Finalize/ }));
    expect(screen.getByRole("link", { name: "Open 20260825-9 on the Till" }).getAttribute("href"))
      .toBe(`/pos/${HOTEL}/till?order=o-9`);
    expect(screen.getByRole("link", { name: "Clear them on Tables" }).getAttribute("href"))
      .toBe(`/pos/${HOTEL}/tables`);
    expect(screen.getByText("AC7"), "the table is still named").toBeTruthy();
  });
});
