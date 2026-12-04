import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import InvoicePage from "./pages/Invoice";
import type { InvoiceDetail } from "./data/billing";

/* The hotel's legal name, as on its GST certificate (the owner, 4 December
   2026; migration 296): printed beside the GSTIN and over the hotel's
   signature when the invoice was issued with one; an invoice without one
   prints exactly as before. The API's half is api/test/modules/finance/legalName.test.ts. */

const invoice = (legalName?: string | null): InvoiceDetail => ({
  number: "5EL/2026-27/00012", finYear: "2026-27", issuedAt: "04 Dec 2026, 11:00", issuedBy: null,
  businessDate: "2026-12-04",
  supplier: { name: "Test Resort By Test Group", address: null, city: null, state: null,
    gstin: "27AABCL1234M1Z5", pan: "AABCL1234M", ...(legalName === undefined ? {} : { legalName }) },
  recipient: { name: "A Guest", gstin: null, address: null },
  placeOfSupply: "MH", sacCode: "996311",
  lines: [{ description: "A night", category: "room", amount: 1000, taxRate: 5, taxAmount: 50, date: "2026-12-03" }],
  taxableValue: 1000, cgst: { rate: 2.5, amount: 25 }, sgst: { rate: 2.5, amount: 25 },
  taxTotal: 50, total: 1050,
  creditsInvoiceId: null, creditsNumber: null, reason: null, creditedBy: null, vatBill: null,
});

function open(answer: InvoiceDetail) {
  vi.spyOn(apiModule, "api").mockImplementation(async () => answer as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/h/5EL/invoices/doc/x"]}>
        <Routes><Route path="/h/:code/invoices/doc/*" element={<InvoicePage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the legal name on a tax invoice", () => {
  it("is printed beside the GSTIN and over the signature when the invoice carries one", async () => {
    open(invoice("Test Resorts Private Limited"));
    const line = await screen.findByText("Test Resorts Private Limited");
    expect(line.closest("[data-bill-legal-name]")?.textContent).toBe("Legal name: Test Resorts Private Limited");
    expect(screen.getByText("For Test Resorts Private Limited · Authorised signatory")).toBeTruthy();
    /* The brand stays the heading. */
    expect(screen.getAllByText("Test Resort By Test Group").length).toBeGreaterThan(0);
  });

  it("is not printed when there is none: the invoice is as before", async () => {
    for (const none of [null, undefined]) {
      open(invoice(none));
      await screen.findByText("A Guest");
      expect(document.querySelector("[data-bill-legal-name]")).toBeNull();
      expect(screen.getByText("For Test Resort By Test Group · Authorised signatory")).toBeTruthy();
      cleanup();
      vi.restoreAllMocks();
    }
  });
});
