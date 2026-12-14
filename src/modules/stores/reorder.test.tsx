import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import ReorderPage from "@/modules/stores/pages/Reorder";

/* The reorder sheet counts what is already asked for (an Ask to buy not yet
   ordered or refused) apart from what is on order, and takes both off the
   suggestion. The server's half: api/test/modules/stores/doors.test.ts. */

vi.mock("@/modules/stores/data/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/stores/data/stores")>()),
  getStore: async () => ({
    stores: [{ id: "main", name: "Main store", isActive: true, isMain: true }],
    items: [{
      id: "soap", name: "Soap bar", unit: "piece", isActive: true,
      byStore: { main: 5 }, levels: { main: 10 }, pars: { main: 100 },
      onOrder: { main: 20 }, requested: { main: 30 }, lastCost: null,
    }],
  }),
}));

describe("the reorder sheet", () => {
  it("shows asked for apart from on order, and suggests neither again", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/h/5EL/stores/reorder"]}>
          <Routes><Route path="/h/:code/stores/reorder" element={<ReorderPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const row = (await screen.findByText("Soap bar")).closest("li")!;
    expect(within(row).getByText("Asked for").nextSibling?.textContent).toBe("30");
    expect(within(row).getByText("On order").nextSibling?.textContent).toBe("20");
    /* Fill up to 100, holds 5, asked for 30, on order 20: 45 to buy. */
    expect(within(row).getByText(/To buy, 45 suggested/)).toBeTruthy();
  });
});
