import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { HOTEL, startSignedIn } from "@/test/app";
import type { DayEnd, MenuItem, Order } from "@/modules/pos/data/till";
import { changeDue, toPay } from "@/modules/pos/components/CashGiven";
import TerminalPage from "@/modules/pos/pages/Terminal";
import TillPage from "@/modules/pos/pages/Till";
import DayEndPage from "@/modules/pos/pages/DayEnd";

/* ══════════════════════════════════════════════════════════════════
   WAVE 1 FOR THE RESTAURANT (the owner's D27-400, 25 November)

   UXO-01  the Terminal prints the bill before payment, and the paid bill
           stays on screen to print.
   UXO-03  each pay button says what it takes; Cash given works out the
           change - cash to the rupee, the tip out of the same notes.
   UXO-05  a dish added on the Terminal is one journey: no refetch.
   UXO-06  the Terminal listens to the kitchen, as the Till does.
   VIS-15  no order open: a dash, not ₹0.00.
   UXO-10  the Till's strike sits apart from its +.
   UXO-25  the drawer count typed survives a step change.
   UXO-26  closing the day asks first, with the figures.
   ══════════════════════════════════════════════════════════════════ */

const live = vi.hoisted(() => ({ hotels: [] as unknown[] }));
vi.mock("@/lib/useLiveOrders", () => ({
  useLiveOrders: (hotelId: unknown) => { live.hotels.push(hotelId); return { live: false }; },
}));

const { ApiError } = apiModule;
const API = `/api/hotels/${HOTEL}`;
type Call = { path: string; method: string; body: unknown };

beforeEach(() => {
  startSignedIn();
  live.hotels = [];
  vi.stubGlobal("fetch", () => new Promise(() => {}));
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

const dish: MenuItem = {
  id: "i-1", name: "Paneer Tikka", price: 320, taxRate: 5, isActive: true,
  shortCode: null, isVeg: true, isFavourite: false, offUntil: null, offReason: null,
  prepMinutes: null, ownPrepMinutes: null, course: null, ownCourse: null,
  variations: [], addonGroups: [],
};

/* 690.86 + 34.54 tax: 725.40 by card or UPI, 725 in cash. */
const anOrder = (over: Partial<Order> = {}): Order => ({
  id: "o-5", orderNo: "20260825-5", outlet: "REST", outletName: "Fidato Restaurant",
  hotelName: "5 Elements Akkalkot", hotelCity: null, hotelGstin: null,
  table: "4", status: "open", businessDate: "2026-08-25", paymentMethod: null,
  openedBy: "Owner", settledBy: null, settledAt: null, abandonedReason: null,
  ticketId: null, eventId: null, eventTitle: null,
  lines: [{
    id: "l-1", name: "Paneer Tikka", qty: 2, unitPrice: 345.43, taxRate: 5,
    note: null, voided: false, kotStatus: "sent", addedBy: "Owner",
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

function terminalWith(order: Order, extra: Record<string, (body: unknown) => unknown> = {}) {
  localStorage.setItem("fidato.terminal-outlet", "REST");
  const calls = server({
    [`GET ${API}/pos/outlets`]: () => [{ code: "REST", name: "Fidato Restaurant", category: "food",
      hasKey: false, isActive: true, bills: 0 }],
    [`GET ${API}/till/menu`]: () => ({ categories: [{ id: "c-1", name: "Starters", prepMinutes: null,
      course: null, items: [dish] }] }),
    [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [{
      id: "o-5", orderNo: "20260825-5", outlet: "REST", table: "4", status: "open",
      businessDate: "2026-08-25", gross: 725.4, paymentMethod: null, openedAt: "2026-08-25T19:00", lines: 1 }] }),
    [`GET ${API}/till/orders/o-5`]: () => order,
    [`GET ${API}/till/numbered-addons`]: () => ({ addons: [] }),
    ...extra,
  });
  renderAt(`/pos/${HOTEL}/terminal`, "/pos/:code/terminal", <TerminalPage />);
  return calls;
}

describe("the change, worked out (UXO-03)", () => {
  it("cash is the bill to the rupee, as the server settles it; card and UPI to the paisa", () => {
    expect([toPay("cash", 725.4), toPay("cash", 725.5), toPay("card", 725.4), toPay("upi", 725.4)])
      .toEqual([725, 726, 725.4, 725.4]);
  });

  it("cash given less the cash bill and the tip; nothing until a figure is typed", () => {
    expect(changeDue("1000", 725.4, "")).toBe(275);
    expect(changeDue("1000", 725.4, "50")).toBe(225);
    expect(changeDue("700", 725.4, "")).toBe(-25);
    expect(changeDue("", 725.4, "50")).toBeNull();
    expect(changeDue("abc", 725.4, "")).toBeNull();
  });
});

describe("the Terminal", () => {
  it("listens to the kitchen, as the Till does (UXO-06)", async () => {
    terminalWith(anOrder());
    await screen.findByRole("button", { name: /20260825-5/ });
    expect(live.hotels).toContain(HOTEL);
  });

  it("shows a dash, not ₹0.00, with no order open (VIS-15)", async () => {
    terminalWith(anOrder());
    const bar = (await screen.findByText("No order open", { selector: "span" })).closest("button")!;
    expect(bar.textContent).not.toMatch(/₹/);
    expect(bar.textContent).toMatch(/-$/);
  });

  it("says what each pay button takes, and the change for the cash given (UXO-03)", async () => {
    terminalWith(anOrder());
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    expect(await screen.findByRole("button", { name: "Cash ₹725.00" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Card ₹725.40" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "UPI ₹725.40" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cash given"), { target: { value: "1000" } });
    expect(screen.getByText("Change due ₹275.00")).toBeTruthy();
  });

  it("prints the bill before payment, and keeps the paid bill on screen to print (UXO-01)", async () => {
    const calls = terminalWith(anOrder(), {
      [`POST ${API}/till/orders/o-5/bill-print`]: () => ({ ok: true, heading: "interim",
        sentTo: { name: "Bar PC", online: true } }),
      [`POST ${API}/till/orders/o-5/settle`]: () => ({ ...anOrder({ status: "settled", paymentMethod: "cash",
        payable: 725, roundOff: -0.4 }), ok: true }),
    });
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Print the bill" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/bill-print"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Cash ₹725.00" }));
    expect(await screen.findByText(/Paid by cash/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print the bill" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next order" })).toBeTruthy();
  });

  it("adds a dish in one journey: the server's order goes on screen, not refetched (UXO-05)", async () => {
    const two = anOrder({ lines: [...anOrder().lines, {
      id: "l-2", name: "Paneer Tikka", qty: 1, unitPrice: 320, taxRate: 5, note: null, voided: false,
      kotStatus: "pending", addedBy: "Owner", parentLineId: null, isAddon: false, variationId: null }] });
    const calls = terminalWith(anOrder(), {
      [`POST ${API}/till/orders/o-5/lines`]: () => ({ ...two, ok: true }),
    });
    fireEvent.click(await screen.findByRole("button", { name: /20260825-5/ }));
    await screen.findByRole("button", { name: "Cash ₹725.00" });
    const reads = () => calls.filter((c) => c.method === "GET" && c.path === `${API}/till/orders/o-5`).length;
    const before = reads();
    fireEvent.click(screen.getByRole("button", { name: /^Paneer Tikka/ }));
    expect(await screen.findByText("Send to the kitchen")).toBeTruthy();
    expect(reads()).toBe(before);
  });
});

describe("the Till", () => {
  function tillWith(order: Order) {
    const calls = server({
      [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [] }),
      [`GET ${API}/till/menu`]: () => ({ categories: [] }),
      [`GET ${API}/till/orders/o-5`]: () => order,
      [`GET ${API}/till/rooms`]: () => ({ rooms: [] }),
      [`GET ${API}/till/promotions`]: () => ({ freehandCapPercent: 10, promotions: [] }),
    });
    renderAt(`/pos/${HOTEL}/till?order=o-5`, "/pos/:code/till", <TillPage />);
    return calls;
  }

  it("says what each pay button takes, and the change after the tip (UXO-03)", async () => {
    tillWith(anOrder());
    expect(await screen.findByRole("button", { name: "Cash ₹725.00" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Card ₹725.40" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Tip for the staff"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Cash given"), { target: { value: "700" } });
    expect(screen.getByText("Still to take ₹75.00")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cash given"), { target: { value: "1000" } });
    expect(screen.getByText("Change due ₹225.00")).toBeTruthy();
  });

  it("sets the strike apart from the + (UXO-10)", async () => {
    tillWith(anOrder({ lines: [{ ...anOrder().lines[0]!, kotStatus: "pending" }] }));
    const strike = await screen.findByRole("button", { name: "Strike Paneer Tikka" });
    expect(strike.className).toMatch(/\bml-4\b/);
  });
});

/* ── Close restaurant day ───────────────────────────────────────── */

const A_DAY: DayEnd = {
  outlet: { code: "REST", name: "Fidato Restaurant" },
  businessDate: "2026-08-25",
  summary: { settledOrders: 0, settledValue: 0, abandonedOrders: 0, abandonedValue: 0,
    compOrders: 0, discountGiven: 0, byMethod: {} },
  blockers: [],
  movements: [],
  cash: { opening: 0, expected: 5000, counted: 5000, variance: 0, varianceReason: null,
    denominations: [{ value: 500, count: 10 }] },
  closedAt: null, closedBy: null, opened: true,
};

describe("Close restaurant day", () => {
  it("keeps the notes typed in Cash across Finalize and back (UXO-25)", async () => {
    server({ [`GET ${API}/till/day-end`]: () => A_DAY });
    renderAt(`/pos/${HOTEL}/day-end`, "/pos/:code/day-end", <DayEndPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Cash/ }));
    fireEvent.change(screen.getByLabelText("Number of ₹200 notes"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Finalize/ }));
    fireEvent.click(screen.getByRole("button", { name: /^2\s*Cash/ }));
    expect((screen.getByLabelText("Number of ₹200 notes") as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText("Number of ₹500 notes") as HTMLInputElement).value).toBe("10");
  });

  it("asks before it closes, with the figures; nothing is sent until yes (UXO-26)", async () => {
    const calls = server({
      [`GET ${API}/till/day-end`]: () => A_DAY,
      [`POST ${API}/till/day-end/close`]: () => ({}),
    });
    renderAt(`/pos/${HOTEL}/day-end`, "/pos/:code/day-end", <DayEndPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Finalize/ }));
    fireEvent.change(screen.getByLabelText(/Float kept for the next day/), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: /^Close Tuesday, 25 August 2026/ }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(
      "Counted ₹5,000.00, kept ₹1,000.00, to deposit ₹4,000.00. A closed day cannot be edited.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close the day" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/day-end/close"))?.body)
      .toEqual({ varianceReason: "", keptCash: 1000 }));
  });
});
