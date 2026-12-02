import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import ManagerReportPage from "@/modules/reports/pages/ManagerReport";
import { BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   THE MANAGER REPORT, DAY BY DAY (Amrapali, 29 November 2026)

   "Need day wise manager report to download." The screen opens on the
   business date, takes any day up to it, and asks the server for that day -
   the screen and its PDF alike.
   ══════════════════════════════════════════════════════════════════ */

afterEach(() => { vi.restoreAllMocks(); });

const doc = (asOn: string) => ({
  report: "manager", title: "Manager report",
  property: { code: "5EL", name: "5 Elements Akkalkot", address: null, gstin: null, timezone: "Asia/Kolkata" },
  orientation: "portrait", facts: [{ label: "As on Date", value: asOn, kind: "date" }], sections: [], footnotes: [],
});

describe("the Manager report's day", () => {
  it("opens on the business date and shows and downloads the day chosen", async () => {
    const asked: string[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => {
      asked.push(url);
      return doc(new URL(url, "http://x").searchParams.get("asOn")!) as never;
    });
    const saved = vi.spyOn(apiModule, "downloadFile").mockResolvedValue("manager.pdf");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/reports/5EL/manager"]}>
          <Routes><Route path="/reports/:code/manager" element={<ManagerReportPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const picker = screen.getByLabelText("As on") as HTMLInputElement;
    expect(picker.value).toBe(BUSINESS_DATE);
    expect(picker.max).toBe(BUSINESS_DATE);
    await waitFor(() => expect(asked.some((u) => u.includes(`asOn=${BUSINESS_DATE}`))).toBe(true));

    const day = "2026-01-15";
    fireEvent.change(picker, { target: { value: day } });
    await waitFor(() => expect(asked.some((u) => u.includes(`/reports/manager?asOn=${day}`))).toBe(true));

    const pdf = await screen.findByRole("button", { name: /PDF/ });
    await waitFor(() => expect((pdf as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(pdf);
    await waitFor(() => expect(saved).toHaveBeenCalledWith(`/api/hotels/5EL/reports/manager.pdf?asOn=${day}`));
  });
});
