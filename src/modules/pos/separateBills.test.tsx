import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import BillPage from "@/modules/pos/pages/Bill";

/* ══════════════════════════════════════════════════════════════════
   FOOD AND LIQUOR ON SEPARATE BILLS (the owner, 25 November 2026)

   Ticked, the bill prints as two slips: the Food bill (GST lines, its
   share of the discount, CGST/SGST, the round off) and the Liquor bill (VAT
   lines, one VAT line, its VAT bill number). The two GRAND TOTALs add up to
   what the guest pays once. Figures are this file's, shaped as the server's
   split sends them.
   ══════════════════════════════════════════════════════════════════ */

const line = (id: string, name: string, qty: number, unitPrice: number, taxRate: number, taxScheme: "gst" | "vat",
               onLiquorBill = taxScheme === "vat") => ({
  id, name, qty, unitPrice, taxRate, taxScheme, onLiquorBill, note: null, voided: false,
  kotStatus: "served", addedBy: "Waiter", parentLineId: null, isAddon: false, variationId: null,
});

/* Food 1,000 and liquor 600, 10% off: food 900 + 45 GST, liquor 540 + 54 VAT.
   1,539.00 to pay after a round off of 0.00; here a round off of +0.40 on a
   payable of 1,539.40 is the Food bill's alone. */
const ORDER = {
  id: "o-1", orderNo: "12", outlet: "REST", outletName: "Restaurant", hotelName: "Test Hotel",
  hotelCity: null, hotelGstin: "27AAAAA0000A1Z5", table: "T1", status: "settled", businessDate: "2026-11-25",
  paymentMethod: "card", openedBy: "Waiter", settledBy: null, eventTitle: null, billsPrinted: 0,
  vatBill: "VAT/5EL/2026-27/0007",
  lines: [line("l-1", "Paneer Tikka", 2, 500, 5, "gst"), line("l-2", "Whisky 30 ml", 2, 300, 10, "vat")],
  net: 1600, discount: 160, discountType: "percent", discountValue: 10, gross: 1539, roundOff: 0.4, payable: 1539.4,
  taxable: 1440, tax: 99,
  taxes: [{ scheme: "gst", rate: 5, tax: 45 }, { scheme: "vat", rate: 10, tax: 54 }],
  separateBills: true,
  parts: {
    food: { net: 1000, discount: 100, service: 0, taxable: 900, tax: 45, taxes: [{ scheme: "gst", rate: 5, tax: 45 }] },
    liquor: { net: 600, discount: 60, service: 0, taxable: 540, tax: 54, taxes: [{ scheme: "vat", rate: 10, tax: 54 }] },
  },
  tenders: [],
};

afterEach(() => { vi.restoreAllMocks(); });

function open(order: object = ORDER) {
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => {
    if (url === "/api/hotels/5EL/till/orders/o-1") return order as never;
    throw new apiModule.ApiError(500, "Request failed (500).");
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/pos/5EL/bill/o-1"]}>
        <Routes><Route path="/pos/:code/bill/:id" element={<BillPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const slip = (part: "food" | "liquor") =>
  document.querySelector(`[data-bill-part="${part}"]`)!.closest("article")! as HTMLElement;
const grand = (el: HTMLElement) => within(el).getByText("GRAND TOTAL").parentElement!.textContent!;

describe("food and liquor on separate bills", () => {
  it("prints two slips that add up to the bill, each with its own lines and tax", async () => {
    open();
    await screen.findByText("Bill · Food");
    const food = slip("food");
    const liquor = slip("liquor");
    expect(document.querySelector("[data-bill-tear]")).toBeTruthy();

    expect(within(food).getByText("Paneer Tikka")).toBeTruthy();
    expect(within(food).queryByText("Whisky 30 ml")).toBeNull();
    expect(within(food).getByText("CGST 2.5%")).toBeTruthy();
    expect(within(food).queryByText("VAT 10%")).toBeNull();
    expect(within(food).getByText("Discount 10%").parentElement!.textContent).toMatch(/-100\.00/);
    expect(within(food).getByText("Round off").parentElement!.textContent).toMatch(/0\.40/);
    expect(grand(food)).toMatch(/945\.40/);

    expect(within(liquor).getByText("Whisky 30 ml")).toBeTruthy();
    expect(within(liquor).queryByText("Paneer Tikka")).toBeNull();
    expect(within(liquor).getByText("VAT 10%").parentElement!.textContent).toMatch(/54\.00/);
    expect(within(liquor).queryByText(/CGST/)).toBeNull();
    expect(within(liquor).queryByText("Round off")).toBeNull();
    expect(grand(liquor)).toMatch(/594\.00/);
    expect(within(liquor).getByText(/VAT\/5EL\/2026-27\/0007/)).toBeTruthy();
    /* 945.40 + 594.00 = 1,539.40, what the guest paid. */
  });

  it("puts a ticked section's cigarettes and their CGST/SGST on the Liquor bill, the cold drink on the Food bill", async () => {
    /* Amrapali, 29 November (279). 10% off: food 900 + 45 GST and cola 90 +
       25.20 GST; whisky 540 + 54 VAT and cigarettes 270 + 75.60 GST. 1,999.80,
       round off +0.20, 2,000.00 to pay: Liquor 939.60, Food 1,060.40. */
    open({
      ...ORDER,
      lines: [
        line("l-1", "Paneer Tikka", 2, 500, 5, "gst"), line("l-2", "Whisky 30 ml", 2, 300, 10, "vat"),
        line("l-3", "Cola", 2, 50, 28, "gst"), line("l-4", "Classic Milds", 1, 300, 28, "gst", true),
      ],
      net: 2000, discount: 200, taxable: 1800, tax: 199.8, gross: 1999.8, roundOff: 0.2, payable: 2000,
      taxes: [{ scheme: "gst", rate: 5, tax: 45 }, { scheme: "gst", rate: 28, tax: 100.8 }, { scheme: "vat", rate: 10, tax: 54 }],
      parts: {
        food: { net: 1100, discount: 110, service: 0, taxable: 990, tax: 70.2,
          taxes: [{ scheme: "gst", rate: 5, tax: 45 }, { scheme: "gst", rate: 28, tax: 25.2 }] },
        liquor: { net: 900, discount: 90, service: 0, taxable: 810, tax: 129.6,
          taxes: [{ scheme: "gst", rate: 28, tax: 75.6 }, { scheme: "vat", rate: 10, tax: 54 }] },
      },
    });
    await screen.findByText("Bill · Food");
    const food = slip("food");
    const liquor = slip("liquor");
    const row = (el: HTMLElement, label: string) => within(el).getByText(label).parentElement!.textContent!;

    expect(within(liquor).getByText("Classic Milds")).toBeTruthy();
    expect(within(liquor).getByText("Whisky 30 ml")).toBeTruthy();
    expect(within(liquor).queryByText("Cola")).toBeNull();
    expect(row(liquor, "CGST 14%")).toMatch(/37\.80/);
    expect(row(liquor, "SGST 14%")).toMatch(/37\.80/);
    expect(row(liquor, "VAT 10%")).toMatch(/54\.00/);
    expect(row(liquor, "Sub total")).toMatch(/900\.00/);
    expect(within(liquor).queryByText("Round off")).toBeNull();
    expect(grand(liquor)).toMatch(/939\.60/);
    expect(within(liquor).getByText(/VAT\/5EL\/2026-27\/0007/)).toBeTruthy();

    expect(within(food).getByText("Cola")).toBeTruthy();
    expect(within(food).queryByText("Classic Milds")).toBeNull();
    expect(row(food, "CGST 14%")).toMatch(/12\.60/);
    expect(row(food, "CGST 2.5%")).toMatch(/22\.50/);
    expect(within(food).queryByText("VAT 10%")).toBeNull();
    expect(row(food, "Round off")).toMatch(/0\.20/);
    expect(grand(food)).toMatch(/1,060\.40/);
  });

  it("prints one bill when not ticked, or when the bill has only food", async () => {
    open({ ...ORDER, separateBills: false });
    await screen.findByText("GRAND TOTAL");
    expect(document.querySelector("[data-bill-part]")).toBeNull();
    expect(screen.getAllByText("GRAND TOTAL").length).toBe(1);
  });
});
