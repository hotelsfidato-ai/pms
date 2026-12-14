import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Role } from "@/lib/permissions";
import { HOTEL, AGRA_HOTEL, startSignedIn, withDemoHotel } from "@/test/app";
import type { DayEnd, Order } from "@/modules/pos/data/till";
import { BillSlip } from "@/modules/pos/components/BillSlip";
import TillPage from "@/modules/pos/pages/Till";
import DayEndPage from "@/modules/pos/pages/DayEnd";

/* ══════════════════════════════════════════════════════════════════
   NC, A BILL GIVEN FREE, ON THE SCREENS (the owner's D27-351)

   The owner, an administrator or the GM gives an open bill NC with a
   reason; nobody else sees the button. It prints at once: the dishes with
   their prices, the Bill total, "NC - No charge: ₹0.00 to pay" and no tax
   (D27-394), the reason and who approved it. Close restaurant day lists it
   with its value, apart from the sales. The server's half:
   api/test/modules/pos/noCharge.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const { ApiError } = apiModule;
const API = `/api/hotels/${HOTEL}`;
type Call = { path: string; method: string; body: unknown };

/** Signed in at the demo hotel as `role`. */
function as(role: Role) {
  startSignedIn();
  const s = useSession.getState();
  useSession.setState({ scope: { ...s.scope!, hotels: [{ hotelId: AGRA_HOTEL, role }] } });
  withDemoHotel();
}

beforeEach(() => { vi.stubGlobal("fetch", () => new Promise(() => {})); });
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

const open = (over: Partial<Order> = {}): Order => ({
  id: "o-5", orderNo: "20260825-5", outlet: "REST", outletName: "Fidato Restaurant",
  hotelName: "5 Elements Akkalkot", hotelCity: null, hotelGstin: null,
  table: "4", status: "open", businessDate: "2026-08-25", paymentMethod: null,
  openedBy: "Owner", settledBy: null, settledAt: null, abandonedReason: null,
  ticketId: null, eventId: null, eventTitle: null,
  lines: [{
    id: "l-1", name: "Paneer Tikka", qty: 2, unitPrice: 320, taxRate: 5,
    note: null, voided: false, kotStatus: "sent", addedBy: "Owner",
    parentLineId: null, isAddon: false, variationId: null,
  }],
  net: 640, discount: 0, discountType: null, discountValue: null,
  discountReason: null, promotionId: null, promotionName: null,
  taxable: 640, tax: 32, taxes: [{ scheme: "gst", rate: 5, tax: 32 }], gross: 672, roundOff: 0, payable: 672,
  tenders: [],
  covers: null, waiter: null, orderType: "dine_in", customerName: null,
  customerPhone: null, customerAddress: null, customerLocality: null, heldAt: null,
  ...over,
});

const given = (over: Partial<Order> = {}) => open({
  status: "no_charge", ncBy: "Hotel Manager GM", ncAt: "21:05", ncReason: "Owner's guests", ...over,
});

function tillWith(order: () => Order, extra: Record<string, (body: unknown) => unknown> = {}) {
  const calls = server({
    [`GET ${API}/till/orders`]: () => ({ businessDate: "2026-08-25", orders: [] }),
    [`GET ${API}/till/menu`]: () => ({ categories: [] }),
    [`GET ${API}/till/orders/o-5`]: order,
    [`GET ${API}/till/rooms`]: () => ({ rooms: [] }),
    [`GET ${API}/till/promotions`]: () => ({ freehandCapPercent: 10, promotions: [] }),
    ...extra,
  });
  renderAt(`/pos/${HOTEL}/till?order=o-5`, "/pos/:code/till", <TillPage />);
  return calls;
}

/** The open bill's More menu (UXO-04): NC, the discount and the allowance live there. */
const more = async () => {
  fireEvent.keyDown(await screen.findByRole("button", { name: /^More/ }), { key: "Enter" });
  return screen.findByRole("menu");
};

describe("the Till - NC, no charge", () => {
  it("the GM gives an open bill NC with a reason, and the NC bill is printed at once", async () => {
    as("gm");
    let now = open();
    const calls = tillWith(() => now, {
      [`POST ${API}/till/orders/o-5/no-charge`]: () => { now = given(); return { ok: true, ...now }; },
      [`POST ${API}/till/orders/o-5/bill-print`]: () => ({ ok: true, heading: "nc", jobId: "j-1",
        sentTo: { name: "BAR PC", online: true } }),
    });

    fireEvent.click(within(await more()).getByRole("menuitem", { name: "No charge (NC)" }));
    expect(await screen.findByText(/prints the dishes and their prices, marked NC with nothing to pay/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Why is it no charge?"), { target: { value: "Owner's guests" } });
    fireEvent.click(screen.getByRole("button", { name: "Give NC" }));

    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/no-charge")))
      .toMatchObject({ method: "POST", body: { reason: "Owner's guests" } }));
    expect(await screen.findByText("NC · No charge - Owner's guests. Approved by Hotel Manager GM at 21:05."))
      .toBeTruthy();
    await vi.waitFor(() => expect(calls.some((c) => c.path.endsWith("/bill-print"))).toBe(true));
    /* The screen as the paper (D27-394): the Bill total, then nothing to pay. */
    expect(screen.getByText("Bill total").parentElement!.textContent).toMatch(/640/);
    expect(screen.getByText("NC · No charge").parentElement!.textContent).toMatch(/₹0 to pay/);
    expect(screen.queryByRole("button", { name: /^More/ }), "NC for good: nothing more on it").toBeNull();
    const line = screen.getAllByText("Paneer Tikka").map((e) => e.closest("li")).find((li) => li?.textContent?.includes("×"));
    expect(line, "the order's line").toBeTruthy();
    expect(line!.textContent, "the line's price on an NC bill").toMatch(/640/);
  });

  it("a waiter, reception or the hotel manager never sees it", async () => {
    for (const role of ["pos", "front_desk", "hotel_manager"] as Role[]) {
      as(role);
      tillWith(() => open());
      const menu = await more();
      within(menu).getByRole("menuitem", { name: "Close unpaid" });
      expect(within(menu).queryByRole("menuitem", { name: "No charge (NC)" }), role).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

describe("the Till - a discount is the GM's (D27-352)", () => {
  it("the GM, the owner and an administrator see Discount; a waiter, the bar and the hotel manager do not", async () => {
    for (const [role, sees] of [["gm", true], ["owner", true], ["admin", true],
                                ["pos", false], ["bar", false], ["hotel_manager", false]] as [Role, boolean][]) {
      as(role);
      tillWith(() => open());
      const menu = await more();
      within(menu).getByRole("menuitem", { name: "Close unpaid" });
      expect(Boolean(within(menu).queryByRole("menuitem", { name: "Discount" })), role).toBe(sees);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it("D27-395: the GM takes 20% off by hand, with a reason - no 10% limit", async () => {
    as("gm");
    /* The old server sent a 10% cap with the promotions; the Till must not hold to it. */
    const calls = tillWith(() => open(), {
      [`POST ${API}/till/orders/o-5/discount`]: () => ({ ok: true, ...open({ discount: 128 }) }),
    });
    fireEvent.click(within(await more()).getByRole("menuitem", { name: "Discount" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Percent off/), { target: { value: "20" } });
    fireEvent.change(within(dialog).getByLabelText(/^Why/), { target: { value: "Regular guest" } });
    expect(within(dialog).getByText(/Takes/).textContent).toMatch(/₹128/);
    const apply = within(dialog).getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled, "20% is allowed by hand").toBe(false);
    fireEvent.click(apply);
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/discount")))
      .toMatchObject({ method: "POST", body: { type: "percent", value: 20, reason: "Regular guest" } }));
  });
});

describe("the printed NC bill (D27-394)", () => {
  it("lists the dishes with their prices and the Bill total, ₹0.00 to pay, no tax; NC at its head, why and who", () => {
    const { container } = render(<BillSlip order={given()} heading="nc" />);
    expect(screen.getByText("NC · No charge")).toBeTruthy();
    expect(screen.getByText("Paneer Tikka")).toBeTruthy();
    expect(screen.getByText("NC · No charge - Owner's guests")).toBeTruthy();
    expect(screen.getByText("Approved by Hotel Manager GM at 21:05")).toBeTruthy();
    const total = container.querySelector("[data-bill-nc-total]")!.textContent ?? "";
    expect(total).toMatch(/Bill total640\.00/);
    expect(total).toMatch(/NC - No charge₹0\.00 to pay/);
    const text = container.textContent ?? "";
    expect(text, "each line's rate and amount").toMatch(/Rate.*Amount.*320\.00.*640\.00/);
    expect(text, "no tax and no grand total: nothing was sold").not.toMatch(/672|GRAND TOTAL|CGST|SGST|Paid by/);
  });
});

describe("Close restaurant day - the NC bills", () => {
  it("lists who approved, when and why, with each value and the total not in sales (D27-394)", async () => {
    as("gm");
    const day: DayEnd = {
      outlet: { code: "REST", name: "Fidato Restaurant" }, businessDate: "2026-08-25",
      /* compOrders counts 100%-discounted bills; the tile counts NC bills (D27-365 (4)). */
      summary: { settledOrders: 0, settledValue: 0, abandonedOrders: 0, abandonedValue: 0,
                 compOrders: 3, discountGiven: 0, byMethod: {} },
      blockers: [], struck: [], voided: [],
      noCharge: [{ orderNo: "20260825-5", table: "4", outlet: "Fidato Restaurant",
                   reason: "Owner's guests", by: "Hotel Manager GM", at: "21:05", value: 640 }],
      movements: [],
      cash: { opening: 0, expected: 0, counted: null, variance: null, waiting: 0,
              varianceReason: null, denominations: [] },
      opened: true, closedAt: null, closedBy: null,
    };
    server({
      [`GET ${API}/till/day-end`]: () => day,
      [`GET ${API}/till/access`]: () => ({ ok: true }),
    });
    renderAt(`/pos/${HOTEL}/day-end`, "/pos/:code/day-end", <DayEndPage />);

    expect(await screen.findByText("No charge (NC)")).toBeTruthy();
    expect(screen.getByText("20260825-5 · 4 - Owner's guests")).toBeTruthy();
    expect(screen.getByText("Approved by Hotel Manager GM · 21:05")).toBeTruthy();
    const tile = screen.getByText("Complimentary").closest("div")!.parentElement!;
    expect(within(tile).getByText("NC bill, ₹640 not in sales")).toBeTruthy();
    expect(screen.getByText("NC (not in sales)").parentElement!.textContent).toMatch(/640\.00/);
    expect(within(tile).getByText("1"), "one NC bill, not the three 100% discounts").toBeTruthy();
  });
});

describe("the Till - the owner's allowance (D27-366)", () => {
  const setting = { monthly: 500, offPct: 20, month: "2026-08", used: 336, left: 164, mayEdit: false, maySettle: true, bills: [] };

  it("is offered to the GM once it is set: what is free, the rest after the % off, the rest paid by UPI", async () => {
    as("gm");
    const calls = tillWith(() => open(), {
      [`GET ${API}/till/owner-allowance`]: () => setting,
      [`GET ${API}/till/orders/o-5/owner-allowance`]: () => ({ ok: true, monthly: 500, offPct: 20, left: 164,
        before: 672, discountNet: 96.76, after: 570.4, free: 164, rest: 406.4, reason: "Owner's allowance: 20% off" }),
      [`POST ${API}/till/orders/o-5/settle`]: () => ({ ok: true, ...open({ status: "settled", paymentMethod: "split",
        tenders: [{ id: "t1", method: "allowance", amount: 164, tendered: null, change: null, reference: null },
                  { id: "t2", method: "upi", amount: 406.4, tendered: null, change: null, reference: null }] as never }) }),
    });
    /* The allowance's own read answers after the page: More is opened once it has. */
    await vi.waitFor(() => expect(calls.some((c) => c.path.endsWith("/till/owner-allowance"))).toBe(true));
    const menu = await more();
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Owner's allowance" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Left this month")).toBeTruthy();
    expect(within(dialog).getByText("To pay, after 20% off above it")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "UPI" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/settle")))
      .toMatchObject({ method: "POST", body: { method: "allowance", rest: { method: "upi" } } }));
  });

  it("paid by card, the rest names its card machine (330)", async () => {
    as("gm");
    const calls = tillWith(() => open(), {
      [`GET ${API}/till/owner-allowance`]: () => setting,
      [`GET ${API}/card-machines`]: () => ({ machines: [{ id: "m-1", name: "HDFC counter", bank: "HDFC Bank", commissionPct: 1.8, isActive: true, used: false },
      { id: "m-2", name: "Old one", bank: null, commissionPct: null, isActive: false, used: true }], required: true }),
      [`GET ${API}/till/orders/o-5/owner-allowance`]: () => ({ ok: true, monthly: 500, offPct: 20, left: 164,
        before: 672, discountNet: 96.76, after: 570.4, free: 164, rest: 406.4, reason: "Owner's allowance: 20% off" }),
      [`POST ${API}/till/orders/o-5/settle`]: () => ({ ok: true, ...open({ status: "settled", paymentMethod: "split",
        tenders: [{ id: "t1", method: "allowance", amount: 164, tendered: null, change: null, reference: null },
                  { id: "t2", method: "card", amount: 406.4, tendered: null, change: null, reference: null }] as never }) }),
    });
    await vi.waitFor(() => expect(calls.some((c) => c.path.endsWith("/till/owner-allowance"))).toBe(true));
    const menu = await more();
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Owner's allowance" }));
    const dialog = await screen.findByRole("dialog");
    const picker = await within(dialog).findByLabelText(/Card machine/) as HTMLSelectElement;
    expect([...picker.options].map((o) => o.textContent), "only machines switched on").toEqual(["Choose", "HDFC counter · HDFC Bank"]);
    fireEvent.change(picker, { target: { value: "m-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Card" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/settle")))
      .toMatchObject({ method: "POST", body: { method: "allowance", rest: { method: "card", cardMachineId: "m-1" } } }));
  });

  it("is not offered to a waiter", async () => {
    as("pos");
    tillWith(() => open(), { [`GET ${API}/till/owner-allowance`]: () => ({ ...setting, maySettle: false }) });
    const menu = await more();
    within(menu).getByRole("menuitem", { name: /No charge|Ask the GM for NC/ });
    expect(within(menu).queryByRole("menuitem", { name: "Owner's allowance" })).toBeNull();
  });
});

describe("the Till - Change how it was paid (D27-363)", () => {
  it("a payment changed to card names its card machine (330)", async () => {
    as("gm");
    const paid = () => open({ status: "settled", paymentMethod: "cash", settledBy: "Owner", settledAt: "21:10",
      tenders: [{ id: "t1", method: "cash", amount: 672, tendered: null, change: null, reference: null }] as never });
    const calls = tillWith(paid, {
      [`GET ${API}/card-machines`]: () => ({ machines: [{ id: "m-1", name: "HDFC counter", bank: "HDFC Bank", commissionPct: 1.8, isActive: true, used: false },
      { id: "m-2", name: "Old one", bank: null, commissionPct: null, isActive: false, used: true }], required: true }),
      [`POST ${API}/till/orders/o-5/tenders/change`]: () => ({ ok: true, changed: 1, afterDayEnd: false }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Change how it was paid" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(/Card machine/), "not for cash").toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Paid by/), { target: { value: "card" } });
    const picker = await within(dialog).findByLabelText(/Card machine/) as HTMLSelectElement;
    expect([...picker.options].map((o) => o.textContent), "only machines switched on").toEqual(["Choose", "HDFC counter · HDFC Bank"]);
    fireEvent.change(picker, { target: { value: "m-1" } });
    fireEvent.change(within(dialog).getByLabelText(/Why/), { target: { value: "Paid by card, keyed as cash" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change it" }));
    await vi.waitFor(() => expect(calls.find((c) => c.path.endsWith("/tenders/change"))).toMatchObject({
      method: "POST",
      body: { changes: [{ tenderId: "t1", method: "card", cardMachineId: "m-1" }], reason: "Paid by card, keyed as cash" },
    }));
  });
});
