import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Role } from "@/lib/permissions";
import { HOTEL, AGRA_HOTEL, startSignedIn, withDemoHotel } from "@/test/app";
import type { Order, OrderLine } from "@/modules/pos/data/till";
import { BillPaper, BillSlip } from "@/modules/pos/components/BillSlip";
import { oneLinePerDish } from "@/modules/pos/lib/oneLinePerDish";
import TillPage from "@/modules/pos/pages/Till";
import TerminalPage from "@/modules/pos/pages/Terminal";

/* ══════════════════════════════════════════════════════════════════
   A DISCOUNT ON ONE ITEM, ON THE SCREENS (the owner, 28 December; 353)

   Chosen by its item, by a percentage or rupees, with a reason; the GM gives
   it, anybody else sends it. It prints under its item and the paper still
   adds up. The figures are the server's (api: itemDiscount.test.ts).
   ══════════════════════════════════════════════════════════════════ */

const API = `/api/hotels/${HOTEL}`;
const { ApiError } = apiModule;
const ten = { type: "percent", value: 10, amount: 40, reason: "Late", by: "Asha" } as const;

const line = (over: Partial<OrderLine>): OrderLine => ({
  id: "1", name: "Kofta", qty: 2, unitPrice: 200, taxRate: 5, taxScheme: "gst", note: null, voided: false,
  kotStatus: "sent", kotNo: 3, addedBy: "Owner", parentLineId: null, isAddon: false, variationId: null, ...over,
});
/** 400 + 100, 10% off the Kofta, then 10% off the bill: the api test's own figures. */
const bill = (over: Partial<Order> = {}): Order => ({
  id: "o-5", orderNo: "20261228-5", outlet: "REST", outletName: "Restaurant", hotelName: "5 Elements Akkalkot",
  hotelCity: null, hotelGstin: null, table: "4", status: "open", businessDate: "2026-12-28", paymentMethod: null,
  openedBy: "Owner", settledBy: null, settledAt: null, abandonedReason: null, ticketId: null, eventId: null, eventTitle: null,
  lines: [line({ discount: ten }), line({ id: "2", name: "Roti", qty: 1, unitPrice: 100 })],
  net: 500, discount: 86, discountType: "percent", discountValue: 10, discountReason: "Regular",
  promotionId: null, promotionName: null, taxable: 414, tax: 20.7, taxes: [{ scheme: "gst", rate: 5, tax: 20.7 }],
  gross: 434.7, roundOff: 0.3, payable: 435, tenders: [], covers: null, waiter: null, orderType: "dine_in",
  customerName: null, customerPhone: null, customerAddress: null, customerLocality: null, heldAt: null, ...over,
});

const rowsOf = (el: Element) => [...el.querySelectorAll("dl > div")]
  .map((d) => [d.querySelector("dt")?.textContent, d.querySelector("dd")?.textContent] as const);
const figure = (s: string | null | undefined) => Number((s ?? "").replace(/[₹,+]/g, ""));
const adds = (rows: ReturnType<typeof rowsOf>) =>
  Math.round(rows.slice(0, -1).reduce((a, [, v]) => a + figure(v), 0) * 100) / 100 === figure(rows.at(-1)?.[1]);

describe("on the bill paper", () => {
  it("is under its item, and the rows add up to the GRAND TOTAL", () => {
    const { container } = render(<BillSlip order={bill()} heading="interim" />);
    const kofta = [...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("Kofta"))!;
    expect(kofta.textContent).toContain("Discount 10%: -₹40.00");
    const rows = rowsOf(container);
    expect(rows.map(([l]) => l)).toEqual(["Sub total", "Item discounts", "Discount 10%", "CGST 2.5%", "SGST 2.5%", "Round off", "GRAND TOTAL"]);
    expect([figure(rows[1]![1]), figure(rows[2]![1])]).toEqual([-40, -46]);
    expect(adds(rows)).toBe(true);
  });

  it("with no item discount the paper has no such row", () => {
    const { container } = render(<BillSlip order={bill({ lines: [line({})] })} heading="interim" />);
    expect(container.textContent).not.toContain("Item discounts");
  });

  it("food and liquor apart: each paper its own items', and both add up", () => {
    const whisky = line({ id: "3", name: "Whisky", qty: 1, unitPrice: 300, taxRate: 10, taxScheme: "vat", onLiquorBill: true,
      discount: { type: "fixed", value: 50, amount: 50, reason: "Late", by: null } });
    const { container } = render(<BillPaper heading="interim" order={bill({
      separateBills: true, lines: [...bill().lines, whisky], net: 800, discount: 161, gross: 703.94, roundOff: 0, payable: 703.94,
      serviceChargePct: 5, serviceCharge: 20.7,
      parts: {
        food: { net: 500, discount: 86, service: 20.7, taxable: 434.7, tax: 21.74, taxes: [{ scheme: "gst", rate: 5, tax: 21.74 }] },
        liquor: { net: 300, discount: 75, service: 0, taxable: 225, tax: 22.5, taxes: [{ scheme: "vat", rate: 10, tax: 22.5 }] },
      },
    })} />);
    const [foodPaper, liquor] = [...container.querySelectorAll("article")].map((a) => rowsOf(a));
    expect(figure(foodPaper!.find(([l]) => l === "Item discounts")![1])).toBe(-40);
    expect(figure(liquor!.find(([l]) => l === "Item discounts")![1])).toBe(-50);
    expect(figure(liquor!.find(([l]) => l === "Discount 10%")![1])).toBe(-25);
    expect(adds(foodPaper!) && adds(liquor!)).toBe(true);
  });

  it("an NC bill keeps its menu prices and says nothing of it", () => {
    const { container } = render(<BillSlip order={bill({ status: "no_charge", ncReason: "Guest" })} heading="nc" />);
    expect(container.textContent).not.toContain("Discount");
    expect(container.textContent).toContain("500.00");
  });
});

it("a discounted dish is never folded into the same dish of another round", () => {
  const two = [line({ qty: 1, discount: ten }), line({ id: "9", qty: 1 }), line({ id: "10", qty: 1 })];
  expect(oneLinePerDish(two).map((l) => [l.id, l.qty])).toEqual([["1", 1], ["10", 2]]);
});

it("a charge is a line of the bill paper, and it adds up (353)", () => {
  const lines = [line({}), line({ id: "7", name: "Decoration", qty: 1, unitPrice: 500, kotStatus: "pending", kotNo: null, packing: true })];
  const { container } = render(<BillSlip order={bill({ lines, net: 900, discount: 0, taxable: 900, tax: 45,
    taxes: [{ scheme: "gst", rate: 5, tax: 45 }], gross: 945, roundOff: 0, payable: 945, discountType: null, discountValue: null })} heading="interim" />);
  expect([...container.querySelectorAll("tbody tr")].map((r) => r.textContent)).toContain("Decoration1500.00500.00");
  expect(adds(rowsOf(container))).toBe(true);
});

describe("on the Till and the Terminal", () => {
  beforeEach(() => { vi.stubGlobal("fetch", () => new Promise(() => {})); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  function open(role: Role, screenAt: "till" | "terminal", now: Order = bill()) {
    startSignedIn();
    const s = useSession.getState();
    useSession.setState({ scope: { ...s.scope!, hotels: [{ hotelId: AGRA_HOTEL, role }] } });
    withDemoHotel();
    const calls: { path: string; body: unknown }[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      const path = url.split("?")[0]!;
      if (init?.method === "POST") {
        calls.push({ path, body: JSON.parse(String(init.body ?? "{}")) });
        return { ok: true, ...now } as never;
      }
      if (path === `${API}/till/orders/o-5`) return now as never;
      if (path === `${API}/till/orders`) return { businessDate: "2026-12-28", orders: [
        { id: "o-5", orderNo: "20261228-5", outlet: "REST", table: "4", status: "open", total: 435 }] } as never;
      if (path === `${API}/till/menu`) return { categories: [] } as never;
      if (path === `${API}/till/rooms`) return { rooms: [] } as never;
      if (path === `${API}/pos/outlets`) return [{ code: "REST", name: "Restaurant", category: "food", hasKey: false, isActive: true, bills: 0 }] as never;
      throw new ApiError(500, "Request failed (500).");
    });
    if (screenAt === "terminal") localStorage.setItem("fidato.terminal-outlet", "REST");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
        <MemoryRouter initialEntries={[`/pos/${HOTEL}/${screenAt}?order=o-5`]}>
          <Routes>
            <Route path="/pos/:code/till" element={<TillPage />} />
            <Route path="/pos/:code/terminal" element={<TerminalPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>);
    return calls;
  }
  const choose = async (item: string) => {
    fireEvent.keyDown(await screen.findByRole("button", { name: /^More/ }), { key: "Enter" });
    fireEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: item }));
    return screen.findByRole("dialog");
  };

  it("the GM chooses the item, sees what it takes off, and gives it", async () => {
    const calls = open("gm", "till");
    expect((await screen.findByText("Discount 10%: -₹40.00")).parentElement!.textContent).toBe("Discount 10%: -₹40.00 - Late");
    const d = await choose("Discount on one item");
    const apply = within(d).getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(within(d).queryByLabelText("Coupon code")).toBeNull();
    fireEvent.change(within(d).getByLabelText(/^Item/), { target: { value: "2" } });
    fireEvent.change(within(d).getByLabelText(/^Percent off/), { target: { value: "25" } });
    expect(apply.disabled, "no reason yet").toBe(true);
    fireEvent.change(within(d).getByLabelText(/^Why/), { target: { value: "Cold" } });
    expect(d.textContent).toContain("Takes ₹25 off ₹100");
    fireEvent.click(apply);
    await waitFor(() => expect(calls).toEqual([
      { path: `${API}/till/orders/o-5/lines/2/discount`, body: { type: "percent", value: 25, reason: "Cold" } }]));
  });

  it("never more than the item, and one that is on is taken off again", async () => {
    const calls = open("gm", "till");
    const d = await choose("Discount on one item");
    expect(within(d).queryByRole("button", { name: "Remove" })).toBeNull();
    fireEvent.change(within(d).getByLabelText(/^Item/), { target: { value: "1" } });
    fireEvent.click(within(d).getByRole("button", { name: "Fixed amount" }));
    fireEvent.change(within(d).getByLabelText(/^Amount off/), { target: { value: "401" } });
    expect(d.textContent).toContain("That is more than the item.");
    expect((within(d).getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(d).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual([`${API}/till/orders/o-5/lines/1/discount/clear`]));
  });

  it("a waiter sends it to the GM, naming the item", async () => {
    const calls = open("pos", "till");
    const d = await choose("Ask for a discount on one item");
    fireEvent.change(within(d).getByLabelText(/^Item/), { target: { value: "2" } });
    fireEvent.change(within(d).getByLabelText(/^Percent off/), { target: { value: "10" } });
    fireEvent.change(within(d).getByLabelText(/^Why/), { target: { value: "Cold" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send to the GM" }));
    await waitFor(() => expect(calls).toEqual([{ path: `${API}/till/orders/o-5/requests`,
      body: { kind: "discount", type: "percent", value: 10, reason: "Cold", lineId: "2" } }]));
  });

  it("the Terminal has it too, with what is on each item", async () => {
    const calls = open("gm", "terminal");
    fireEvent.click(await screen.findByRole("button", { name: /20261228-5/ }));
    expect((await screen.findByText("Discount 10%: -₹40.00")).parentElement!.textContent).toBe("Discount 10%: -₹40.00 - Late");
    expect(screen.getByText("Discount").parentElement!.textContent).toBe("Discount-₹86.00");
    const d = await choose("Discount on one item");
    fireEvent.change(within(d).getByLabelText(/^Item/), { target: { value: "2" } });
    fireEvent.click(within(d).getByRole("button", { name: "Fixed amount" }));
    fireEvent.change(within(d).getByLabelText(/^Amount off/), { target: { value: "30" } });
    fireEvent.change(within(d).getByLabelText(/^Why/), { target: { value: "Cold" } });
    fireEvent.click(within(d).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(calls).toEqual([
      { path: `${API}/till/orders/o-5/lines/2/discount`, body: { type: "fixed", value: 30, reason: "Cold" } }]));
  });

  const charged = bill({ lines: [...bill().lines,
    line({ id: "7", name: "Decoration", qty: 1, unitPrice: 500, kotStatus: "pending", kotNo: null, packing: true })] });
  for (const at of ["till", "terminal"] as const) {
    it(`Add a charge on the ${at}: its words and rupees; on the bill it is nothing to send, and comes off at one tap`, async () => {
      const calls = open("pos", at, charged);
      if (at === "terminal") fireEvent.click(await screen.findByRole("button", { name: /20261228-5/ }));
      expect(await screen.findByText("Decoration")).toBeTruthy();
      expect((screen.getByRole("button", { name: /Kitchen has it all/ }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole("button", { name: "One more Decoration" })).toBeNull();
      const d = await choose("Add a charge");
      const add = within(d).getByRole("button", { name: "Add" }) as HTMLButtonElement;
      fireEvent.change(within(d).getByLabelText(/^What for/), { target: { value: "Cake cutting" } });
      expect(add.disabled, "no amount yet").toBe(true);
      fireEvent.change(within(d).getByLabelText(/^Amount/), { target: { value: "250.50" } });
      fireEvent.click(add);
      await waitFor(() => expect(calls).toEqual([
        { path: `${API}/till/orders/o-5/charges`, body: { name: "Cake cutting", amount: 250.5, taxed: false } }]));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: /^Strike Decoration/ }));
      await waitFor(() => expect(calls.at(-1)!.path).toBe(`${API}/till/orders/o-5/lines/7/void`));
    });
  }

  it("a service charge waits for the guest's yes; GST is a choice; both reach the server (354)", async () => {
    const calls = open("pos", "till", charged);
    const d = await choose("Add a charge");
    const add = within(d).getByRole("button", { name: "Add" }) as HTMLButtonElement;
    fireEvent.click(within(d).getByRole("button", { name: "Service charge" }));
    fireEvent.change(within(d).getByLabelText(/^Amount/), { target: { value: "50" } });
    expect((within(d).getByLabelText("Tax on this charge") as HTMLSelectElement).value).toBe("none");
    expect(add.disabled, "the guest has not agreed").toBe(true);
    fireEvent.click(within(d).getByRole("checkbox", { name: /The guest agreed/ }));
    fireEvent.change(within(d).getByLabelText("Tax on this charge"), { target: { value: "gst" } });
    fireEvent.click(add);
    await waitFor(() => expect(calls).toEqual([
      { path: `${API}/till/orders/o-5/charges`, body: { name: "Service charge", amount: 50, taxed: true, agreed: true } }]));
  });

  it("a charge with no tax says so on the till, apart from Taxable, and on the paper, which still adds up (354)", async () => {
    const permit = bill({ net: 600, taxable: 514, gross: 534.7, payable: 535, lines: [...bill().lines,
      line({ id: "8", name: "One day liquor permit", qty: 1, unitPrice: 100, taxRate: 0, taxScheme: "none", kotStatus: "pending", kotNo: null, packing: true })] });
    open("pos", "till", permit);
    expect(await screen.findByText("No tax")).toBeTruthy();
    const row = (label: string) => screen.getByText(label).parentElement!.textContent;
    expect(row("Taxable")).toContain("414");
    expect(row("Not taxed")).toContain("100");
    const { container } = render(<BillSlip order={permit} heading="interim" />);
    expect([...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("liquor permit"))!.textContent).toContain("No tax");
    expect(adds(rowsOf(container))).toBe(true);
  });
});
