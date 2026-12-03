import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { dateLong } from "@/lib/format";
import { startSignedIn, withDemoHotel } from "@/test/app";
import CashDepositsPage from "@/modules/finance/pages/CashDeposits";
import type { CashDeposits, Deposit, DepositDay } from "@/modules/finance/data/deposits";

/* ══════════════════════════════════════════════════════════════════
   CASH DEPOSITS AFTER A BANK HOLIDAY, AND THE CASH RECONCILIATION
   (the owner, 2 December)

   Day by day, or several days on one slip: each ticked day offers the cash
   still to bank, a day with no known figure is typed, and the days must add
   up to the slip's total. A collective slip lists as one row that opens to
   its days, and prints on A4. The figures are the server's:
   api/test/modules/finance/cashDeposits.test.ts; the report's screen is
   src/modules/reports/cashReconciliation.test.tsx.
   ══════════════════════════════════════════════════════════════════ */

const day = (date: string, toDeposit: number | null, deposited: number): DepositDay => ({
  date, points: [{ point: "Front desk", amount: toDeposit }], toDeposit, deposited,
  difference: toDeposit === null ? null : toDeposit - deposited, explanation: null, red: toDeposit !== deposited,
});
const line = (id: string, businessDate: string, amount: number, slipNo: string, batch: string): Deposit => ({
  id, businessDate, amount, depositedOn: "2026-08-22", bank: "SBI Akkalkot", slipNo, reversesId: null, reason: null,
  recordedBy: "Ravi", recordedAt: "22 Aug, 10:15", verifiedBy: null, verifiedAt: null, reversed: false, slipId: null, batch,
});

const VIEW: CashDeposits = {
  businessDate: "2026-08-25", canRecord: true, canVerify: false,
  days: [
    day("2026-08-24", null, 0),            // a close kept no figure: typed
    day("2026-08-23", 1200, 200),          // 1,000 still to bank
    day("2026-08-22", 1000, 0),
    day("2026-08-21", 900, 900),           // banked in full: not offered
  ],
  deposits: [
    line("a", "2026-08-21", 900, "4460", "b2"),
    line("c", "2026-08-20", 1400, "4471", "b1"),
    line("b", "2026-08-19", 1200, "4471", "b1"),
    line("x", "2026-08-18", 1000, "4471", "b1"),
  ],
  page: 1, pageSize: 10, slips: 2,
};

let posted: { url: string; body: unknown }[] = [];
let read: string[] = [];
beforeEach(() => {
  startSignedIn();
  withDemoHotel();
  posted = []; read = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: true, id: "new" } as never;
    }
    read.push(url);
    /* The server picks one slip number's lines (3 December). */
    const slip = new URL(url, "http://x").searchParams.get("slip");
    return (slip ? { ...VIEW, deposits: VIEW.deposits.filter((x) => x.slipNo === slip), slips: 1 } : VIEW) as never;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = (path = "/h/5EL/cash-deposits") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/h/:code/cash-deposits" element={<CashDepositsPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

/** The Deposited on calendar, the 15th of the month it opens on. */
function pickDate(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByLabelText("Deposited on"));
  fireEvent.click(screen.getAllByRole("button", { name: "15" })[0]!);
}
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

describe("the slips, ten a page (the owner, 3 December)", () => {
  it("asks the server for one page at a time, and says how many slips there are", async () => {
    VIEW.slips = 25;
    try {
      open();
      expect(await screen.findByText("1–10 of 25")).toBeTruthy();
      expect(read.at(-1)).toBe("/api/hotels/5EL/cash-deposits?page=1");
      fireEvent.click(screen.getByRole("button", { name: "3" }));
      await waitFor(() => expect(read.at(-1)).toBe("/api/hotels/5EL/cash-deposits?page=3"));
    } finally { VIEW.slips = 2; }
  });
});

describe("cash deposits: the two ways, the slip as one row, the slip on paper (2 December)", () => {
  it("lists a collective slip as one row that opens to its days, and a day-by-day deposit as its own", async () => {
    open();
    const row = (await screen.findByText(/Slip 4471 · 3 days/)).closest("li")!;
    expect(row.textContent).toContain("₹3,600.00");
    expect(within(row).getByText(dateLong("2026-08-18"))).toBeTruthy();
    expect(within(row).getByText(dateLong("2026-08-20"))).toBeTruthy();
    expect(screen.getByText(/slip 4460/)).toBeTruthy();
  });

  it("opens on one slip from the reconciliation's link, and back to every deposit", async () => {
    open("/h/5EL/cash-deposits?slip=4471");
    expect(await screen.findByText(/Slip 4471 · 3 days/)).toBeTruthy();
    expect(screen.queryByText(/slip 4460/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Every deposit" }));
    expect(await screen.findByText(/slip 4460/)).toBeTruthy();
  });

  it("records one day's cash on its own slip", async () => {
    open();
    await screen.findByText(/Slip 4471/);
    fireEvent.click(screen.getAllByRole("button", { name: /Record deposit/ })[2]!);   // 22 August
    const dialog = await screen.findByRole("dialog");
    type(within(dialog).getByLabelText("Amount deposited"), "1000");
    pickDate(dialog);
    type(within(dialog).getByLabelText("Bank"), "SBI Akkalkot");
    type(within(dialog).getByLabelText(/Slip number/), "4480");
    fireEvent.click(within(dialog).getByRole("button", { name: "Record deposit" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.url).toBe("/api/hotels/5EL/cash-deposits");
    expect(posted[0]!.body).toMatchObject({ businessDate: "2026-08-22", amount: 1000, bank: "SBI Akkalkot", slipNo: "4480" });
  });

  it("records several days on one slip: the cash still to bank offered, an unknown day typed, the total matched", async () => {
    open();
    await screen.findByText(/Slip 4471/);
    fireEvent.click(screen.getByRole("button", { name: /Several days, one slip/ }));
    const dialog = await screen.findByRole("dialog");
    const days = within(dialog).getAllByRole("checkbox");
    expect(days, "the day banked in full is not offered").toHaveLength(3);
    for (const d of ["2026-08-22", "2026-08-23", "2026-08-24"]) {
      fireEvent.click(within(dialog).getByRole("checkbox", { name: dateLong(d) }));
    }
    expect((within(dialog).getByLabelText(`Amount for ${dateLong("2026-08-23")}`) as HTMLInputElement).value).toBe("1000");
    expect((within(dialog).getByLabelText(`Amount for ${dateLong("2026-08-24")}`) as HTMLInputElement).value, "no default").toBe("");
    pickDate(dialog);
    type(within(dialog).getByLabelText("Bank"), "SBI Akkalkot");
    type(within(dialog).getByLabelText(/Slip number/), "4490");
    type(within(dialog).getByLabelText("The slip's total"), "2500");
    const save = within(dialog).getByRole("button", { name: "Record the slip" }) as HTMLButtonElement;
    expect(save.disabled, "a day still to type").toBe(true);
    type(within(dialog).getByLabelText(`Amount for ${dateLong("2026-08-24")}`), "600");
    expect(within(dialog).getByText(/add up to ₹2,600.00 - not the slip's total/)).toBeTruthy();
    expect(save.disabled).toBe(true);
    type(within(dialog).getByLabelText("The slip's total"), "2600");
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.url).toBe("/api/hotels/5EL/cash-deposits/slip");
    expect(posted[0]!.body).toMatchObject({
      total: 2600, bank: "SBI Akkalkot", slipNo: "4490",
      days: [{ businessDate: "2026-08-22", amount: 1000 }, { businessDate: "2026-08-23", amount: 1000 },
             { businessDate: "2026-08-24", amount: 600 }],
    });
  });

  it("prints the slip on A4: the hotel, the slip, the bank, each day, the total and two lines to sign", async () => {
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      printed = document.querySelector("[data-slip-print]")?.textContent ?? "";
    });
    open();
    const row = (await screen.findByText(/Slip 4471 · 3 days/)).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: /Print slip/ }));
    await waitFor(() => expect(printed).not.toBe(""));
    for (const text of ["5 Elements Akkalkot", "Slip 4471", "SBI Akkalkot", dateLong("2026-08-19"),
                        "₹3,600.00", "Deposited by", "Verified by"]) {
      expect(printed, text).toContain(text);
    }
    expect(document.querySelector("[data-slip-print]"), "taken down after").toBeNull();
  });
});
