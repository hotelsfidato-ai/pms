import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { ROLES } from "@/lib/permissions";
import { mayReach } from "@/components/app/navigation";
import { startSignedIn } from "@/test/app";
import { useSession } from "@/lib/session";
import { BUSINESS_DATE } from "@/data/repositories";
import { monthOf } from "@/modules/reports/data/statistics";
import type { ReportDoc } from "@/modules/reports/data/document";
import { CashReconciliationPage } from "@/modules/reports/pages/Ledgers";

/* ══════════════════════════════════════════════════════════════════
   THE CASH RECONCILIATION ON SCREEN (the owner, 2 December)

   The server's document drawn as every report is, for the month to the
   business date; each slip a link to it on Cash deposits; read by who reads
   Cash deposits. The figures: api/test/modules/finance/cashDeposits.test.ts.
   ══════════════════════════════════════════════════════════════════ */

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the cash reconciliation report (2 December)", () => {
  const DOC: ReportDoc = {
    report: "cash-reconciliation", title: "Cash reconciliation",
    property: { code: "5EL", name: "5 Elements Akkalkot", address: null, gstin: null },
    orientation: "landscape", facts: [],
    sections: [{
      key: "by-day", title: "By day",
      columns: [
        { key: "date", label: "Day", kind: "date" }, { key: "due", label: "Cash to deposit", kind: "money" },
        { key: "deposited", label: "Deposited", kind: "money" }, { key: "slips", label: "Slips", kind: "text" },
        { key: "difference", label: "Difference", kind: "money" }, { key: "open", label: "Not yet banked", kind: "money" },
      ],
      rows: [
        { kind: "row", cells: { date: "2026-08-23", due: 1000, deposited: 1000, slips: "C-4471", difference: 0, open: 0 },
          links: { slips: "/h/5EL/cash-deposits?slip=C-4471" } },
        { kind: "row", cells: { date: "2026-08-24", due: null, deposited: 0, slips: null, difference: null, open: null } },
      ],
    }],
    footnotes: [],
  };

  it("asks the month to the business date, links each slip, and prints a dash for an unknown figure", async () => {
    startSignedIn();
    /* The owner, who reaches Cash deposits: the slip is a link for them. */
    useSession.setState((st) => ({ scope: { ...st.scope!, isGroupAdmin: true } }));
    const asked: string[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => { asked.push(url); return DOC as never; });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/reports/cash-reconciliation"]}>
          <Routes><Route path="/reports/cash-reconciliation" element={<CashReconciliationPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const link = await screen.findByRole("link", { name: "C-4471" });
    expect(link.getAttribute("href")).toBe("/h/5EL/cash-deposits?slip=C-4471");
    expect(screen.getAllByText("-").length).toBeGreaterThan(0);
    await waitFor(() => expect(asked).toContain(
      `/api/hotels/5EL/reports/cash-reconciliation?asOn=${BUSINESS_DATE}&from=${monthOf(BUSINESS_DATE).from}`));
  });

  it("is reached by who reaches Cash deposits, not reception or the hotel manager", () => {
    for (const role of ROLES) {
      expect(mayReach(role, "/reports/cash-reconciliation"), role).toBe(mayReach(role, "/h/:code/cash-deposits"));
    }
    expect(mayReach("front_desk", "/reports/cash-reconciliation")).toBe(false);
    expect(mayReach("hotel_manager", "/reports/cash-reconciliation")).toBe(false);
    expect(mayReach("read_only", "/reports/cash-reconciliation")).toBe(true);
  });
});
