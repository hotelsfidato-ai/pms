import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { toast } from "@/components/ui";
import { HOTEL, startSignedIn, withDemoHotel, waitLong } from "@/test/app";
import { UnsettledBills } from "@/modules/pos/components/UnsettledBills";
import BillHistoryPage from "@/modules/pos/pages/BillHistory";
import { onPriceList } from "@/modules/pos/lib/pricing";
import type { MenuItem } from "@/modules/pos/data/till";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 44, LANE POS2 - bills ticked and done together

   Tables' Unsettled bills: the ticked ones settled one way, each through
   the Till's own settle - one refused does not stop the others, and the
   screen names it. Bill history: the ticked ones printed again with ONE
   reason picked from the hotel's list (328). And the pad's Home delivery
   list (329): the delivery price stands in, a dish with none is not offered.
   ══════════════════════════════════════════════════════════════════ */

const API = `/api/hotels/${HOTEL}`;
const asked: { url: string; body: unknown }[] = [];

beforeEach(() => {
  startSignedIn();
  withDemoHotel();
  asked.length = 0;
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("settling ticked bills together", () => {
  it("settles each ticked bill by the way chosen; one refused is named and the others still go", async () => {
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      asked.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === `${API}/till/orders/o-2/settle`) {
        throw new apiModule.ApiError(409, "This order is on Wedding's bill.", { reason: "This order is on Wedding's bill." });
      }
      return { ok: true } as never;
    });
    const settled = vi.spyOn(toast, "success");
    const refused = vi.spyOn(toast, "error");
    const done = vi.fn();
    render(
      <QueryClientProvider client={client()}>
        <UnsettledBills hotelId={HOTEL} onDone={done} bills={[
          { orderId: "o-1", orderNo: "R-1", label: "T1", payable: 236.5 },
          { orderId: "o-2", orderNo: "R-2", label: "T2", payable: 100 },
          { orderId: "o-3", orderNo: "R-3", label: "T3", payable: 50.25 },
        ]} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("All open: ₹386.75")).toBeTruthy();
    const cash = screen.getByRole("button", { name: "Settle by Cash" }) as HTMLButtonElement;
    expect(cash.disabled, "nothing ticked, nothing to settle").toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: "Tick T1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick T2" }));
    expect(screen.getByText("2 ticked: ₹336.50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settle by UPI" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("UPI reference"), { target: { value: "UTR 77" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Settle by UPI" }));

    await waitLong(() => expect(done).toHaveBeenCalled());
    expect(asked.filter((a) => a.url.endsWith("/settle")).map((a) => [a.url.replace(API, ""), a.body])).toEqual([
      ["/till/orders/o-1/settle", { method: "upi", reference: "UTR 77" }],
      ["/till/orders/o-2/settle", { method: "upi", reference: "UTR 77" }],
    ]);
    expect(settled).toHaveBeenCalledWith("1 bill settled");
    expect(refused).toHaveBeenCalledWith("1 not settled", expect.stringContaining("T2:"));
  });


  it("settled by card, each bill names the card machine picked (330)", async () => {
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === `${API}/card-machines`) return ({ machines: [{ id: "m-1", name: "HDFC counter", bank: "HDFC Bank", commissionPct: 1.8, isActive: true, used: false },
      { id: "m-2", name: "Old one", bank: null, commissionPct: null, isActive: false, used: true }], required: true }) as never;
      asked.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return { ok: true } as never;
    });
    const done = vi.fn();
    render(
      <QueryClientProvider client={client()}>
        <UnsettledBills hotelId={HOTEL} onDone={done} bills={[
          { orderId: "o-1", orderNo: "R-1", label: "T1", payable: 236.5 },
          { orderId: "o-2", orderNo: "R-2", label: "T2", payable: 100 },
        ]} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick all" }));
    fireEvent.change(await screen.findByLabelText(/Card machine/), { target: { value: "m-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Settle by Card" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Settle by Card" }));
    await waitLong(() => expect(done).toHaveBeenCalled());
    expect(asked.map((a) => [a.url.replace(API, ""), a.body])).toEqual([
      ["/till/orders/o-1/settle", { method: "card", cardMachineId: "m-1" }],
      ["/till/orders/o-2/settle", { method: "card", cardMachineId: "m-1" }],
    ]);
  });
});

describe("printing ticked bills again (Bill history)", () => {
  it("asks the reason once, from the hotel's list, and sends it with every ticked bill", async () => {
    const row = (id: string, no: string) => ({
      id, orderNo: no, outlet: "REST", table: "T2", status: "settled", businessDate: "2026-08-22",
      gross: 336, payable: 336, net: 320, paymentMethod: "upi", modes: ["upi"], openedAt: "20:15",
      settledAt: "21:40", lines: 1, waiter: null, guest: null, phone: null, stayGuest: null, room: null,
    });
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      asked.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const path = url.split("?")[0] ?? "";
      if (path === `${API}/till/bills`) {
        return { bills: [row("o-9", "R-9"), row("o-8", "R-8"), row("o-7", "R-7")], capped: false, cap: 500,
                 outlets: [{ code: "REST", name: "Restaurant" }] } as never;
      }
      if (path === `${API}/till/reprints`) {
        return { reprints: [{ id: "1", orderId: "o-5", orderNo: "R-5", businessDate: "2026-08-21", outlet: "Restaurant",
          table: "T4", amount: 540, printedOn: "2026-08-22", printedAt: "13:05", by: "Ravi", reason: "Lost copy",
          where: null }] } as never;
      }
      if (path === `${API}/till/waiters`) return { waiters: [] } as never;
      if (path === `${API}/till/kot-setup`) return { kinds: [], stations: [], billPrinter: { name: "Bar PC" } } as never;
      if (path === `${API}/till/orders/o-9`) return { id: "o-9", reprintReasons: ["Guest asked", "Printer jam", "Lost copy"] } as never;
      if (path.endsWith("/bill-print")) return { ok: true, heading: "duplicate", sentTo: { name: "Bar PC", online: true } } as never;
      return new Promise(() => {}) as never;
    });
    const sent = vi.spyOn(toast, "success");
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={[`/pos/${HOTEL}/bill-history`]}>
          <Routes><Route path="/pos/:code/bill-history" element={<BillHistoryPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    /* The Duplicate prints report, under the bills: who, when and why. */
    const report = await waitLong(() => {
      const el = document.querySelector("[data-duplicate-prints]") as HTMLElement | null;
      expect(el?.textContent).toContain("Lost copy");
      return el!;
    });
    expect(report.textContent).toContain("Ravi");

    /* The table draws each row twice - a card for a phone, a row for a desk. */
    fireEvent.click((await screen.findAllByRole("checkbox", { name: "Tick bill R-9" }))[0]!);
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Tick bill R-7" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Print 2 bills" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Why are the 2 bills printed again?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Printer jam" }));

    await waitLong(() => expect(sent).toHaveBeenCalledWith("2 bills sent to Bar PC"));
    expect(asked.filter((a) => a.url.endsWith("/bill-print")).map((a) => [a.url.replace(API, ""), a.body])).toEqual([
      ["/till/orders/o-9/bill-print", { reason: "Printer jam" }],
      ["/till/orders/o-7/bill-print", { reason: "Printer jam" }],
    ]);
  });
});

describe("the pad on the Home delivery list (329)", () => {
  const dish = (over: Partial<MenuItem>): MenuItem => ({
    id: "d", name: "Dish", price: 300, taxRate: 5, isActive: true, shortCode: null, isVeg: null, isFavourite: false,
    offUntil: null, offReason: null, prepMinutes: null, ownPrepMinutes: null, course: null, ownCourse: null,
    variations: [], addonGroups: [], ...over,
  });
  it("shows the delivery price, and a dish or a choice with none cannot be picked", () => {
    const [cat] = onPriceList([{ items: [
      dish({ id: "thali", deliveryPrice: 350 }),
      dish({ id: "lassi", deliveryPrice: null }),
      dish({ id: "biryani", variations: [
        { id: "h", label: "Half", price: 180, deliveryPrice: 210, typeNo: 1 },
        { id: "f", label: "Full", price: 320, deliveryPrice: null, typeNo: 1 },
        { id: "c", label: "Cheese", price: 40, typeNo: 2 }] }),
      dish({ id: "soup", variations: [{ id: "s", label: "Bowl", price: 90, typeNo: 1 }] }),
    ] }], "home_delivery");
    const by = Object.fromEntries(cat!.items.map((i) => [i.id, i]));
    expect([by["thali"]!.price, by["thali"]!.isActive]).toEqual([350, true]);
    expect(by["lassi"]!.isActive, "never at zero, never at the menu price").toBe(false);
    expect(by["biryani"]!.variations.map((v) => [v.label, v.price])).toEqual([["Half", 210], ["Cheese", 40]]);
    expect(by["soup"]!.isActive).toBe(false);
    const standard = [{ items: [dish({ deliveryPrice: 350 })] }];
    expect(onPriceList(standard, "standard")).toBe(standard);
  });
});
