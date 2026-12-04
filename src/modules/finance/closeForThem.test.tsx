import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import CashieringPage from "./pages/Cashiering";

/* ══════════════════════════════════════════════════════════════════
   THE GM CLOSES A DRAWER LEFT OPEN (the owner, 4 December)

   Cashiering at ?drawer=<id> is another person's drawer: counted and
   closed on the normal close's rules, with a reason always written, and
   no money in or out recorded on it. The server's refusals are tried in
   api/test/modules/finance/cashOpens.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const THEIRS = {
  businessDate: "2026-12-04", colleagues: [{ id: "c1", name: "Asha Rao" }], previous: null,
  holder: "Ravi Kumar", others: [],
  shift: {
    id: "d1", openedAt: "18:03", opening: 0, receipts: [{ method: "cash", count: 1, amount: 2000 }],
    movements: [], expected: 2000, counted: 2000, variance: 0, waiting: 0, varianceReason: null,
    denominations: [{ value: 500, count: 4 }],
  },
};

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Cashiering: closing another person's drawer for them", () => {
  it("names whose it is, records no money on it, and closes only with the reason", async () => {
    const sent: { url: string; body: unknown }[] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        expect(url).toContain("/cashier-shift?shift=d1");
        return THEIRS as never;
      }
      sent.push({ url, body: JSON.parse(String(init!.body)) });
      return null as never;
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/h/5EL/cashiering?drawer=d1"]}>
          <Routes><Route path="/h/:code/cashiering" element={<CashieringPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Ravi Kumar's drawer · you are closing it for them")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Record/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close it for Ravi Kumar" }));
    fireEvent.change(await screen.findByLabelText(/Float kept/), { target: { value: "0" } });
    const close = screen.getByRole("button", { name: /Close the shift/ }) as HTMLButtonElement;
    expect(close.disabled, "closed without a reason").toBe(true);
    fireEvent.change(screen.getByLabelText(/Why you are closing it for Ravi Kumar/), { target: { value: "Went home" } });
    expect(close.disabled).toBe(false);
    fireEvent.click(close);

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toContain("/cashier-shift/close");
    expect(sent[0]!.body).toMatchObject({ shiftId: "d1", closeReason: "Went home", keptCash: 0 });
  });
});
