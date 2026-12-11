import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { BUSINESS_DATE } from "@/data/repositories";
import { GuestLedgerPage, GstSalesPage, CashierShiftPage } from "@/modules/reports/pages/Compliance";
import NightAuditReportPage from "@/modules/reports/pages/NightAudit";
import BusinessActivityPage from "@/modules/reports/pages/BusinessActivity";

/* ══════════════════════════════════════════════════════════════════
   A CHOSEN DAY, NOT ONLY TODAY (release 42, lane REP, builds 9 and 11)

   The Night audit report for any day up to the business date; the Guest
   ledger, GST sales and Cashier shift over a From and To; Business activity
   over a From and To, by tab and by day or month. Each asks the server for
   exactly the days chosen.
   ══════════════════════════════════════════════════════════════════ */

let asked: string[] = [];
const doc = { report: "x", title: "x", property: { code: "5EL", name: "5 Elements", address: null, gstin: null },
  orientation: "portrait", facts: [], sections: [], footnotes: [] };

beforeEach(() => {
  startSignedIn();
  asked = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => {
    asked.push(url);
    return (url.includes("/reports/guest-ledger") || url.includes("/reports/gst-sales") || url.includes("/reports/cashier-shift")
      ? { from: "", to: "", rows: [] } : doc) as never;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const show = (page: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/reports/5EL/x"]}>
      <Routes><Route path="/reports/:code/x" element={page} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const wasAsked = (...parts: string[]) => waitFor(() => expect(asked.some((u) => parts.every((p) => u.includes(p))), parts.join(" ")).toBe(true));

describe("the reports' chosen days", () => {
  it("Night audit report: any day up to the business date", async () => {
    show(<NightAuditReportPage />);
    const picker = screen.getByLabelText("As on") as HTMLInputElement;
    expect(picker.max).toBe(BUSINESS_DATE);
    pick("As on", "2026-01-15");
    await wasAsked("/reports/night-audit?", "asOn=2026-01-15");
  });

  it.each([
    ["Guest ledger", <GuestLedgerPage />, "/reports/guest-ledger"],
    ["GST sales", <GstSalesPage />, "/reports/gst-sales"],
    ["Cashier shift", <CashierShiftPage />, "/reports/cashier-shift"],
  ])("%s: over the From and To chosen", async (_name, page, path) => {
    show(page);
    pick("From", "2026-01-01");
    pick("To", "2026-01-31");
    await wasAsked(path, "from=2026-01-01", "to=2026-01-31");
  });

  it("says a From after the To in words, and asks nothing for it", async () => {
    show(<GuestLedgerPage />);
    pick("To", "2026-02-01");
    pick("From", "2026-02-10");
    await screen.findByText("The first day is after the last.");
    expect(asked.some((u) => u.includes("to=2026-02-01"))).toBe(false);
  });

  it("Business activity: its tab, its days and day or month", async () => {
    show(<BusinessActivityPage />);
    await wasAsked("/reports/business-activity?", "by=business", "per=day", `asOn=${BUSINESS_DATE}`);
    fireEvent.click(screen.getByRole("tab", { name: "Settlement" }));
    fireEvent.click(screen.getByRole("tab", { name: "Month-wise" }));
    pick("From", "2026-04-01");
    await wasAsked("/reports/business-activity?", "by=settlement", "per=month", "from=2026-04-01");
    fireEvent.click(screen.getByRole("tab", { name: "Collection" }));
    await wasAsked("by=collection");
  });
});
