import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, render, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { useToastStore } from "@/components/ui/Toast";
import { useInvoicePrinter } from "@/modules/finance/pages/Invoice";
import type { InvoiceDetail } from "@/modules/finance/data/billing";
import { printPage } from "@/lib/printPage";

/* ══════════════════════════════════════════════════════════════════
   A DESK DOCUMENT'S PRINT (the owner, 2 December: "when the app is
   connected, it just needs to work - if I click Print in the app, it just
   prints"). In the Fidato Printer app (1.2.0) it goes silently to the A4
   printer and says so; in a browser, the browser's print screen, as before.
   ══════════════════════════════════════════════════════════════════ */

const toasts = () => useToastStore.getState().toasts.map((t) => [t.tone, t.title, t.description ?? null]);

afterEach(() => {
  cleanup();
  delete window.fidatoPrinter;
  useToastStore.setState({ toasts: [] });
  vi.restoreAllMocks();
});

describe("printPage", () => {
  it("in a browser, opens the browser's print and says nothing", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await printPage();
    expect(print).toHaveBeenCalledOnce();
    expect(toasts()).toEqual([]);
  });

  it("in the app before 1.2.0 (no printPage), still the browser's print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    window.fidatoPrinter = { print: vi.fn() };
    await printPage();
    expect(print).toHaveBeenCalledOnce();
  });

  it("in the app, prints through it with no print screen, and says Printed", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const app = vi.fn().mockResolvedValue({ ok: true, reason: null });
    window.fidatoPrinter = { print: vi.fn(), printPage: app };
    await printPage();
    expect(app).toHaveBeenCalledOnce();
    expect(print).not.toHaveBeenCalled();
    expect(toasts()).toEqual([["info", "Printing…", null], ["success", "Printed", null]]);
  });

  it("says why when the printer did not take it", async () => {
    window.fidatoPrinter = { print: vi.fn(), printPage: vi.fn().mockResolvedValue({ ok: false, reason: "Printer offline." }) };
    await printPage();
    expect(toasts().at(-1)).toEqual(["error", "Not printed", "Printer offline."]);
  });
});

/* Every desk document's Print goes through it: none calls the browser's own. */
describe("the desk documents' Print", () => {
  const files = [
    "modules/front-desk/pages/RegistrationCard.tsx",
    "modules/finance/pages/InterimBill.tsx",
    "modules/finance/pages/Invoice.tsx",
    "modules/finance/pages/RefundReceipt.tsx",
    "modules/finance/pages/VatBill.tsx",
    "modules/guests/pages/FormC.tsx",
    "modules/laundry/pages/Docket.tsx",
    "modules/reports/components/ReportShell.tsx",
    "modules/admin/pages/property/Documents.tsx",
    "modules/online-checkin/HotelCard.tsx",
    "modules/online-checkin/pages/Desk.tsx",
    "modules/stores/pages/Stores.tsx",
  ];
  it.each(files)("%s prints through printPage", (file) => {
    const source = readFileSync(`src/${file}`, "utf8");
    expect(source).toContain('from "@/lib/printPage"');
    expect(source).not.toMatch(/window\.print\(\)\s*[;}]/);
  });

  /* The tax invoice's copies are drawn for the print and stay drawn until the
     app has printed them. */
  it("the tax invoice's copies stay on the page until the app has printed them", async () => {
    startSignedIn();
    vi.spyOn(apiModule, "api").mockImplementation(async () => ({ name: null, logo: null }) as never);
    let drawn = -1;
    let done: (r: { ok: boolean; reason: null }) => void = () => {};
    window.fidatoPrinter = {
      print: vi.fn(),
      printPage: vi.fn(() => {
        drawn = document.querySelectorAll("[data-invoice-print] [data-invoice-sheet]").length;
        return new Promise<{ ok: boolean; reason: string | null }>((resolve) => { done = resolve; });
      }),
    };
    let printer: ReturnType<typeof useInvoicePrinter> | null = null;
    function Harness() {
      printer = useInvoicePrinter("5EL");
      return <>{printer.node}</>;
    }
    render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
    const doc = {
      number: "5EL/2026-27/00001", finYear: "2026-27", issuedAt: "", issuedBy: null, businessDate: null,
      supplier: { name: "5 Elements", address: null, city: null, state: null, gstin: null },
      recipient: { name: "A Guest", gstin: null, address: null }, placeOfSupply: null, sacCode: "996311",
      lines: [], taxableValue: 0, cgst: { rate: null, amount: 0 }, sgst: { rate: null, amount: 0 },
      taxTotal: 0, total: 0, creditsInvoiceId: null, creditsNumber: null, reason: null, creditedBy: null,
    } as InvoiceDetail;
    let printing: Promise<void> = Promise.resolve();
    act(() => { printing = printer!.print([doc]); });
    /* The print is recorded first (299), then drawn. */
    await vi.waitFor(() => expect(drawn).not.toBe(-1));
    expect(drawn, "the check-out copy (one, the default since 291), drawn when the app prints").toBe(1);
    expect(document.querySelector("[data-invoice-print]")).not.toBeNull();
    await act(async () => { done({ ok: true, reason: null }); await printing; });
    expect(document.querySelector("[data-invoice-print]")).toBeNull();
  });
});
