import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import InvoicePage from "./pages/Invoice";
import type { InvoiceDetail } from "./data/billing";

/* "Sending is not set up yet" sat under Send invoice, squeezed to the button's
   width. It is a row of its own above the invoice, never on the paper. */
const INVOICE: InvoiceDetail = {
  number: "5EL/2026-27/00013", finYear: "2026-27", issuedAt: "23 Sep 2026, 11:00", issuedBy: null,
  businessDate: "2026-09-23",
  supplier: { name: "Test Hotel", address: null, city: null, state: null, gstin: null, fssai: null },
  recipient: { name: "A Guest", gstin: null, address: null },
  placeOfSupply: "MH", sacCode: "996311",
  lines: [{ description: "Room night", category: "room", amount: 1000, taxRate: 5, taxAmount: 50, date: "2026-09-23", sac: "996311" }],
  taxableValue: 1000, cgst: { rate: 2.5, amount: 25 }, sgst: { rate: 2.5, amount: 25 },
  taxTotal: 50, total: 1050,
  creditsInvoiceId: null, creditsNumber: null, reason: null, creditedBy: null, vatBill: null,
};
const SENTENCE = "Sending is not set up yet. Bills and vouchers print and download as usual.";

const open = (invoice: InvoiceDetail, connected: boolean) => {
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string) =>
    (url.includes("/guest-messages")
      ? { connected, notConnected: connected ? null : SENTENCE, messages: [], unreachable: [] }
      : invoice) as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/h/5EL/invoices/doc/x"]}>
        <Routes><Route path="/h/:code/invoices/doc/*" element={<InvoicePage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("why an invoice cannot be sent", () => {
  it("is a full row of the page's own bar, outside the buttons and the printed sheet", async () => {
    open(INVOICE, false);
    const said = await screen.findByText(SENTENCE);
    expect(said.className).toContain("basis-full");
    expect(said.parentElement!.className).toContain("no-print");
    expect(said.parentElement).toBe(screen.getByText("All invoices").closest("a")!.parentElement);
    expect((screen.getByRole("button", { name: /Send invoice/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is not there when sending works, or on a credit note, which is never sent", async () => {
    open(INVOICE, true);
    await screen.findByRole("button", { name: /Send invoice/ });
    expect(screen.queryByText(SENTENCE)).toBeNull();
    cleanup();
    open({ ...INVOICE, creditsInvoiceId: "i1", creditsNumber: "5EL/2026-27/00012" }, false);
    await screen.findByRole("button", { name: /Save PDF/ });
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });
});
