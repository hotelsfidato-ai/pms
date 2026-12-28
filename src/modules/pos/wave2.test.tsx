import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Role } from "@/lib/permissions";
import { HOTEL, AGRA_HOTEL, startSignedIn, withDemoHotel } from "@/test/app";
import type { FloorTable, Order, TillSetup } from "@/modules/pos/data/till";
import { toPay } from "@/modules/pos/components/CashGiven";
import TillPage from "@/modules/pos/pages/Till";
import TerminalPage from "@/modules/pos/pages/Terminal";
import FloorPage from "@/modules/pos/pages/Floor";
import SetupPage from "@/modules/pos/pages/Setup";

/* ══════════════════════════════════════════════════════════════════
   WAVE 2, THE RESTAURANT (D27-400, the council's plan)

   UXO-04  the Till's open bill: Send, the room and Cash/Card/UPI in
           sight; the rare acts behind one More, Close unpaid last.
   UXO-16  the Terminal's footer the same, so a phone keeps its dishes.
   UXO-15  Part - pay two ways on the Terminal; no discount, no allowance.
   UXO-02  Tables opens the Till's own bill in a sheet: settle and Clear
           without leaving the floor.
   UXO-32  Close early only for Restaurant setup's people.
   UXO-09  the restaurant's own reasons, one tap, free text kept; the GM
           types them on Restaurant setup.
   Wave 1  at a hotel on automatic round-off Card and UPI show the rupee
           the server will take.
   ══════════════════════════════════════════════════════════════════ */

vi.mock("@/lib/useLiveOrders", () => ({ useLiveOrders: () => ({ live: false }) }));

const { ApiError } = apiModule;
const API = `/api/hotels/${HOTEL}`;
type Call = { path: string; method: string; body: unknown };

function as(role: Role) {
  startSignedIn();
  const s = useSession.getState();
  useSession.setState({ scope: { ...s.scope!, hotels: [{ hotelId: AGRA_HOTEL, role }] } });
  withDemoHotel();
}

beforeEach(() => { startSignedIn(); vi.stubGlobal("fetch", () => new Promise(() => {})); });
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

/* 690.86 + 34.54 tax: 725.40 by card or UPI, 725 in cash. */
const anOrder = (over: Partial<Order> = {}): Order => ({
  id: "o-5", orderNo: "20260825-5", outlet: "REST", outletName: "Fidato Restaurant",
  hotelName: "5 Elements Akkalkot", hotelCity: null, hotelGstin: null,
  table: "T4", status: "open", businessDate: "2026-08-25", paymentMethod: null,
  openedBy: "Owner", settledBy: null, settledAt: null, abandonedReason: null,
  ticketId: null, eventId: null, eventTitle: null,
  lines: [{
    id: "l-1", name: "Paneer Tikka", qty: 2, unitPrice: 345.43, taxRate: 5,
    note: null, voided: false, kotStatus: "pending", addedBy: "Owner",
    parentLineId: null, isAddon: false, variationId: null,
  }],
  net: 690.86, discount: 0, discountType: null, discountValue: null,
  discountReason: null, promotionId: null, promotionName: null,
  taxable: 690.86, tax: 34.54, taxes: [{ scheme: "gst", rate: 5, tax: 34.54 }],
  gross: 725.4, roundOff: 0, payable: 725.4, tenders: [],
  covers: null, waiter: null, orderType: "dine_in", customerName: null,
  customerPhone: null, customerAddress: null, customerLocality: null, heldAt: null,
  ...over,
});

const tillReads = (order: () => Order) => ({
  [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [] }),
  [`GET ${API}/till/menu`]: () => ({ categories: [] }),
  [`GET ${API}/till/orders/o-5`]: order,
  [`GET ${API}/till/rooms`]: () => ({ rooms: [] }),
  [`GET ${API}/till/promotions`]: () => ({ freehandCapPercent: 10, promotions: [] }),
});

function tillWith(order: () => Order, extra: Record<string, (body: unknown) => unknown> = {}) {
  const calls = server({ ...tillReads(order), ...extra });
  renderAt(`/pos/${HOTEL}/till?order=o-5`, "/pos/:code/till", <TillPage />);
  return calls;
}

function terminalWith(order: () => Order, extra: Record<string, (body: unknown) => unknown> = {}) {
  localStorage.setItem("fidato.terminal-outlet", "REST");
  const calls = server({
    ...tillReads(order),
    [`GET ${API}/pos/outlets`]: () => [{ code: "REST", name: "Fidato Restaurant", category: "food",
      hasKey: false, isActive: true, bills: 0 }],
    [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [{
      id: "o-5", orderNo: "20260825-5", outlet: "REST", table: "T4", status: "open",
      businessDate: "2026-08-25", gross: 725.4, paymentMethod: null, openedAt: "2026-08-25T19:00", lines: 1 }] }),
    [`GET ${API}/till/numbered-addons`]: () => ({ addons: [] }),
    ...extra,
  });
  renderAt(`/pos/${HOTEL}/terminal`, "/pos/:code/terminal", <TerminalPage />);
  return calls;
}

/** The open bill's More menu: opened, and its list. */
const more = async () => {
  fireEvent.keyDown(await screen.findByRole("button", { name: /^More/ }), { key: "Enter" });
  return screen.findByRole("menu");
};
const items = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((i) => i.textContent);

/* ── UXO-04 · the Till's open bill ─────────────────────────────────── */

describe("the Till's open bill (UXO-04)", () => {
  it("keeps Send, the room and Cash, Card and UPI in sight; the rare acts are behind More, Close unpaid last", async () => {
    as("gm");
    tillWith(() => anOrder());
    for (const name of ["Send to the kitchen", "Charge to room", "Cash ₹725.00", "Card ₹725.40", "UPI ₹725.40"]) {
      expect(await screen.findByRole("button", { name }), name).toBeTruthy();
    }
    for (const name of ["Close unpaid", "Part - pay two ways", "Round off", "Discount", "No charge (NC)", "Move to another table"]) {
      expect(screen.queryByRole("button", { name }), name).toBeNull();
    }
    const list = items(await more());
    expect(list).toEqual(expect.arrayContaining(
      ["Discount", "Round off", "Part - pay two ways", "Move to another table", "Join another table", "No charge (NC)"]));
    expect(list.at(-1)).toBe("Close unpaid");
  });
});

/* ── Wave 1's open point · automatic round-off ─────────────────────── */

describe("automatic round-off on the pay buttons", () => {
  it("card and UPI to the rupee when the order says the hotel rounds every bill", () => {
    expect([toPay("card", 725.4, true), toPay("upi", 725.6, true), toPay("cash", 725.4, false), toPay("card", 725.4)])
      .toEqual([725, 726, 725, 725.4]);
  });

  it("the Till and the Terminal show what will be taken", async () => {
    tillWith(() => anOrder({ autoRoundOff: true }));
    expect(await screen.findByRole("button", { name: "Card ₹725.00" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "UPI ₹725.00" })).toBeTruthy();
  });

  it("the Terminal too", async () => {
    terminalWith(() => anOrder({ autoRoundOff: true }));
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    expect(await screen.findByRole("button", { name: /^Card.*₹725\.00/ })).toBeTruthy();
  });
});

/* ── UXO-16, UXO-15 · the Terminal ─────────────────────────────────── */

describe("the Terminal's bill (UXO-16, UXO-15)", () => {
  it("keeps the rare acts behind More - no bill discount and no allowance there - and splits a payment", async () => {
    as("gm");
    let now = anOrder();
    const calls = terminalWith(() => now, {
      [`POST ${API}/till/orders/o-5/settle`]: () => {
        now = anOrder({ status: "settled", paymentMethod: "split" });
        return { ok: true, ...now };
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    await screen.findByRole("button", { name: /^Cash/ });
    for (const name of ["Close unpaid", "No charge (NC)", "Move to another table", "Coupon"]) {
      expect(screen.queryByRole("button", { name }), name).toBeNull();
    }
    const menu = await more();
    const list = items(menu);
    expect(list.at(-1)).toBe("Close unpaid");
    expect(list.some((l) => /^Discount$|allowance/i.test(l ?? "")), "the counter's leakage control (Q7)").toBe(false);
    expect(list, "one item's is there: the owner, 28 December (353)").toContain("Discount on one item");

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Part - pay two ways" }));
    fireEvent.change(await screen.findByPlaceholderText("Amount"), { target: { value: "400" } });
    fireEvent.click(screen.getByRole("button", { name: "Another payment" }));
    const amounts = screen.getAllByPlaceholderText("Amount");
    fireEvent.change(amounts[1]!, { target: { value: "325.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Settle" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/settle"))?.body).toMatchObject({
      tenders: [{ method: "cash", amount: 400 }, { method: "card", amount: 325.4 }] }));
    /* The paid bill stays on screen to print (UXO-01). */
    expect(await screen.findByRole("button", { name: "Next order" })).toBeTruthy();
  });
});

/* ── UXO-09 · ready-made reasons ───────────────────────────────────── */

describe("the restaurant's ready-made reasons (UXO-09)", () => {
  it("are one tap in Close unpaid, and the reason sent is the words tapped", async () => {
    const calls = tillWith(() => anOrder({ reasons: ["Walkout", "Duplicate bill"] }), {
      [`POST ${API}/till/orders/o-5/abandon`]: () => ({ ok: true, ...anOrder({ status: "abandoned" }) }),
    });
    fireEvent.click(within(await more()).getByRole("menuitem", { name: "Close unpaid" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Close unpaid" }) as HTMLButtonElement;
    expect(confirm.disabled, "a reason first").toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Walkout" }));
    expect((within(dialog).getByRole("textbox") as HTMLTextAreaElement).value, "free text kept").toBe("Walkout");
    fireEvent.click(confirm);
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/abandon"))?.body).toEqual({ reason: "Walkout" }));
  });

  it("with none set, the box asks exactly as before", async () => {
    tillWith(() => anOrder());
    fireEvent.click(within(await more()).getByRole("menuitem", { name: "Close unpaid" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText("Ready-made reasons")).toBeNull();
  });

  it("are typed by the GM on Restaurant setup, one per line", async () => {
    as("gm");
    const setup: TillSetup = { restaurant: { name: "Garden Restaurant", reasons: [] }, sections: [], waiters: 1 };
    const calls = server({
      [`GET ${API}/till/setup`]: () => setup,
      [`GET ${API}/till/menu`]: () => ({ categories: [] }),
      [`POST ${API}/till/setup/reasons`]: () => ({ ok: true }),
    });
    renderAt(`/pos/${HOTEL}/setup`, "/pos/:code/setup", <SetupPage />);
    const box = await screen.findByLabelText("One reason per line");
    fireEvent.change(box, { target: { value: "Walkout\n  Duplicate bill \n\n" } });
    fireEvent.click(within(box.closest("form")!).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/setup/reasons"))?.body)
      .toEqual({ reasons: ["Walkout", "Duplicate bill"] }));
  });
});

/* ── UXO-02, UXO-32 · Tables ───────────────────────────────────────── */

const t = (id: string, state: FloorTable["state"], orderId: string | null = null): FloorTable => ({
  id, label: id, seats: 4, row: 0, col: 0, orderId, orderNo: orderId ? `bill-${orderId}` : null,
  state, minutes: orderId ? 10 : null, payable: orderId ? 725.4 : null, ready: 0, readyIds: [],
});
const floor = () => ({
  outlet: { code: "REST", name: "Fidato Restaurant", closedUntil: null, closedReason: null },
  parcels: [],
  sections: [{ id: "s-ac", name: "A/C", tables: [t("T4", "printed", "o-5"), t("T6", "blank")] }],
});

describe("Tables (UXO-02, UXO-32)", () => {
  it("settles a table in a sheet over the floor, then offers Clear there", async () => {
    as("pos");
    let now = anOrder();
    const calls = server({
      ...tillReads(() => now),
      [`GET ${API}/till/floor`]: floor,
      [`POST ${API}/till/orders/o-5/settle`]: () => {
        now = anOrder({ status: "settled", paymentMethod: "card" });
        return { ok: true, ...now };
      },
      [`POST ${API}/till/orders/o-5/clear`]: () => ({ ok: true }),
    });
    renderAt(`/pos/${HOTEL}/tables`, "/pos/:code/tables", <FloorPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open T4" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(await within(sheet).findByRole("button", { name: "Card ₹725.40" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/settle"))?.body).toMatchObject({ method: "card" }));
    fireEvent.click(await within(sheet).findByRole("button", { name: "Clear T4" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/o-5/clear"))).toBe(true));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows Close early to the GM, never to a waiter, the bar or the kitchen manager", async () => {
    for (const [role, sees] of [["gm", true], ["pos", false], ["bar", false], ["kitchen_manager", false]] as [Role, boolean][]) {
      as(role);
      server({ [`GET ${API}/till/floor`]: floor });
      const { unmount } = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`/pos/${HOTEL}/tables`]}>
            <Routes><Route path="/pos/:code/tables" element={<FloorPage />} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      await screen.findByRole("button", { name: "Open T4" });
      expect(Boolean(screen.queryByRole("button", { name: /Close early/ })), role).toBe(sees);
      unmount();
      vi.restoreAllMocks();
    }
  });
});
