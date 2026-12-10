import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import BtcPage from "./pages/Btc";

/* ══════════════════════════════════════════════════════════════════
   BTC BILLS (BT-1, BT-2, the owner 10 December)

   Each bill sent to a company, one row: what is left, its state; filtered
   by company and state, with the total left of what is shown. A company's
   payment is recorded against its bills: ticking one pays what is left,
   less the TDS typed; the server's refusal is shown in its own words.
   ══════════════════════════════════════════════════════════════════ */

const bill = (id: string, account: string, companyId: string, amount: number, left: number, state: string, date: string) => ({
  id, date, guest: `Guest ${id}`, room: "402", reference: `R-${id}`, account, companyId, bookingSourceId: null,
  invoice: `FXVM/2026-27/000${id}`, amount, received: amount - left, tds: 0, left, age: 3, state, payments: [],
});
const VIEW = {
  businessDate: "2026-12-10",
  methods: { bank_transfer: "Bank transfer", cheque: "Cheque", upi: "UPI", card: "Card" },
  sections: ["194C", "194H", "194I", "194J"],
  bills: [
    bill("41", "Raana Hospitality", "c-raana", 8925, 8925, "open", "2026-12-07"),
    bill("44", "Raana Hospitality", "c-raana", 1785, 1785, "open", "2026-12-08"),
    bill("45", "Other Travels", "c-other", 500, 200, "part", "2026-12-08"),
    bill("46", "Other Travels", "c-other", 300, 0, "paid", "2026-12-09"),
  ],
  unmatched: [{ id: "p-1", account: "Raana Hospitality", companyId: "c-raana", bookingSourceId: null,
    receivedOn: "2026-12-09", method: "Cheque", reference: "CHQ 7", amount: 1000, left: 1000 }],
};

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/h/5EL/btc"]}>
      <Routes><Route path="/h/:code/btc" element={<BtcPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe("BTC bills", () => {
  it("lists every bill with what is left, filters by company and state, and totals what is shown", async () => {
    vi.spyOn(apiModule, "api").mockResolvedValue(VIEW as never);
    open();
    expect((await screen.findAllByText("Guest 41")).length).toBeGreaterThan(0);
    expect(document.querySelector("[data-btc-left]")!.textContent).toBe("₹10,910.00 left");
    expect(screen.getAllByText("Part paid").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Other Travels" } });
    expect(screen.queryAllByText("Guest 41")).toHaveLength(0);
    expect(document.querySelector("[data-btc-left]")!.textContent).toBe("₹200.00 left");
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "paid" } });
    expect(screen.queryAllByText("Guest 45")).toHaveLength(0);
    expect(screen.getAllByText("Guest 46").length).toBeGreaterThan(0);
    /* The payment from before, waiting to be matched. */
    expect(document.querySelector("[data-btc-unmatched]")!.textContent).toContain("₹1,000.00 not matched");
  });

  it("records a payment against chosen bills: ticked pays what is left less its TDS", async () => {
    const asked = vi.spyOn(apiModule, "api").mockImplementation(async (_path: string, init?: RequestInit) =>
      (init?.method === "POST" ? { ok: true } : VIEW) as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Record payment/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Who paid"), { target: { value: "c:c-raana" } });
    const second = dialog.querySelector('[data-btc-pay-bill="44"]') as HTMLElement;
    fireEvent.change(within(second).getByLabelText("TDS section"), { target: { value: "194J" } });
    fireEvent.change(within(second).getByLabelText("TDS"), { target: { value: "35.70" } });
    fireEvent.click(within(second).getByRole("checkbox"));
    const first = dialog.querySelector('[data-btc-pay-bill="41"]') as HTMLElement;
    fireEvent.change(within(first).getByLabelText("Paid"), { target: { value: "4000" } });
    expect(dialog.querySelector("[data-btc-pay-total]")!.textContent).toBe("Paid ₹5,749.30 · TDS ₹35.70");

    /* Not without the date and the way. */
    fireEvent.click(within(dialog).getByRole("button", { name: "Record payment" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("how it came");
    fireEvent.change(within(dialog).getByLabelText("How"), { target: { value: "bank_transfer" } });
    fireEvent.change(within(dialog).getByLabelText("Reference"), { target: { value: "UTR 99" } });
    fireEvent.change(within(dialog).getByLabelText(/Received on/), { target: { value: "2026-12-10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record payment" }));

    await vi.waitFor(() => expect(asked.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const [path, init] = asked.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(path).toBe("/api/hotels/5EL/btc/payments");
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ companyId: "c-raana", method: "bank_transfer", reference: "UTR 99" });
    expect(body.bills).toEqual([
      { id: "41", amount: 4000 },
      { id: "44", amount: 1749.3, tdsSection: "194J", tdsAmount: 35.7 },
    ]);
  });

  it("shows the server's refusal in its own words", async () => {
    vi.spyOn(apiModule, "api").mockImplementation(async (_path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        /* As api.ts hands it over: the server's reason is the message. */
        throw new apiModule.ApiError(409, "This payment has ₹1,000.00 not matched to a bill; the bills chosen take more.");
      }
      return VIEW as never;
    });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Match to bills" }));
    const dialog = await screen.findByRole("dialog");
    const first = dialog.querySelector('[data-btc-pay-bill="41"]') as HTMLElement;
    fireEvent.change(within(first).getByLabelText("Paid"), { target: { value: "1500" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Match" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("not matched to a bill");
  });
});
