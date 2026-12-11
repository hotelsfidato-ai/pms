import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import AdvanceReceiptPage from "./pages/AdvanceReceipt";
import BtcPage from "./pages/Btc";
import { DiscountDialog } from "./flows/DiscountDialog";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 42, LANE FIN: the advance receipt as printed, the desk's
   discount (it says before the press that above the cap the GM decides),
   and a company's opening bill on BTC bills.
   ══════════════════════════════════════════════════════════════════ */

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const wrap = (ui: React.ReactNode, at = "/") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);

describe("the advance receipt", () => {
  it("prints the number, the hotel's GSTIN, the amount in words and each way with its reference", async () => {
    vi.spyOn(apiModule, "api").mockResolvedValue({
      number: "ADV/5EL/2026-27/0007", date: "2026-12-11", at: "2026-12-11T10:15", takenBy: "Asha Desk",
      guest: "Ravi Kumar", booking: "5EL-1042", room: "204", checkIn: "2026-12-11", checkOut: "2026-12-13",
      amount: 2500, takenBack: false,
      lines: [{ method: "Cash", amount: 500, reference: null, roundOff: 0, takenBack: false },
              { method: "UPI", amount: 2000, reference: "UPI 4471", roundOff: 0, takenBack: false }],
      hotel: { name: "Five Elements", address: "1 Road", city: "Pune", state: "Maharashtra", phone: null,
               gstin: "27AAPFU0939F1ZV", legalName: null },
    } as never);
    wrap(<Routes><Route path="/h/:code/stays/:id/receipts/:postingId" element={<AdvanceReceiptPage />} /></Routes>,
      "/h/5EL/stays/s-1/receipts/77");
    expect(await screen.findByText("ADV/5EL/2026-27/0007")).toBeTruthy();
    const sheet = document.querySelector("[data-advance-receipt]")!.textContent!;
    expect(sheet).toContain("GSTIN 27AAPFU0939F1ZV");
    expect(sheet).toContain("Two Thousand Five Hundred");
    expect(sheet).toContain("UPI 4471");
    expect(sheet).toContain("Asha Desk");
  });
});

describe("the desk's discount at check-out", () => {
  it("gives up to the cap, and says before the press that above it the GM approves", async () => {
    vi.spyOn(apiModule, "api").mockResolvedValue({
      cap: 10, reasons: ["Regular guest", "Complaint"], roomCharges: 4000, given: 0, pending: null, invoice: null, anyAmount: false,
    } as never);
    wrap(<DiscountDialog hotelId="5EL" stayId="s-1" onDone={() => {}} onClose={() => {}} />);
    const percent = await screen.findByLabelText(/Percent off the room charges/);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Complaint" } });
    fireEvent.change(percent, { target: { value: "10" } });
    expect(screen.getByText("Give discount")).toBeTruthy();
    expect(document.querySelector("[data-discount-preview]")!.textContent).toContain("₹400.00");
    fireEvent.change(percent, { target: { value: "12.5" } });
    expect(screen.getByText("Ask the GM")).toBeTruthy();
    expect(document.querySelector("[data-discount-to-gm]")).toBeTruthy();
  });

  it("is closed once a tax invoice stands", async () => {
    vi.spyOn(apiModule, "api").mockResolvedValue({
      cap: 10, reasons: ["Complaint"], roomCharges: 4000, given: 0, pending: null, invoice: "5EL/2026-27/00009", anyAmount: true,
    } as never);
    wrap(<DiscountDialog hotelId="5EL" stayId="s-1" onDone={() => {}} onClose={() => {}} />);
    expect((await screen.findByText(/This stay has tax invoice 5EL\/2026-27\/00009/))).toBeTruthy();
  });
});

describe("a company's opening bill on BTC bills", () => {
  it("is listed by its old number, from before Fidato", async () => {
    vi.spyOn(apiModule, "api").mockResolvedValue({
      businessDate: "2026-12-11", methods: { bank_transfer: "Bank transfer" }, sections: ["194J"], unmatched: [],
      bills: [{ id: "6c1b8f0e-0000-4000-8000-000000000001", opening: true, date: "2026-10-15", guest: null, room: null,
        reference: "HM/1042", account: "Sharma Engineering", companyId: "c-1", bookingSourceId: null, invoice: null,
        amount: 8400, received: 0, tds: 0, left: 8400, age: 57, state: "open", payments: [] }],
    } as never);
    wrap(<Routes><Route path="/h/:code/btc" element={<BtcPage />} /></Routes>, "/h/5EL/btc");
    expect((await screen.findAllByText("Opening bill HM/1042")).length).toBeGreaterThan(0);
    expect(document.querySelector("[data-btc-left]")!.textContent).toBe("₹8,400.00 left");
  });
});
