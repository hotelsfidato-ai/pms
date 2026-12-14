import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { ItemSalesPage } from "@/modules/reports/pages/Voids";

/* ══════════════════════════════════════════════════════════════════
   ITEM SALES' FILTERS (release 44, pan-old-soft gap 2)

   The pickers are drawn from the report's own `choices`, and a pick is
   asked of the server (api/test/modules/reports/ncAndItemSales.test.ts
   proves what the server does with it).
   ══════════════════════════════════════════════════════════════════ */

const doc = {
  report: "item-sales", title: "Item sales", orientation: "portrait", footnotes: [],
  property: { code: "5EL", name: "5 Elements", address: null, gstin: null },
  facts: [], sections: [],
  choices: {
    outlet: [{ value: "11111111-1111-1111-1111-111111111111", label: "Peshwa" }],
    takenBy: [{ value: "22222222-2222-2222-2222-222222222222", label: "Ravi" }],
    kitchen: [{ value: "33333333-3333-3333-3333-333333333333", label: "Tandoor" }],
    till: [{ value: "44444444-4444-4444-4444-444444444444", label: "Meena" }],
  },
};
let asked: string[] = [];

beforeEach(() => {
  startSignedIn();
  asked = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => { asked.push(url); return doc as never; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Item sales' filters", () => {
  it("offers the outlets, people and kitchens the report names, and asks for what is picked", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><ItemSalesPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("option", { name: "Peshwa" })).toBeTruthy();
    const kitchen = screen.getByRole("combobox", { name: "Kitchen" });
    expect(screen.getByRole("option", { name: "Ravi" })).toBeTruthy();
    fireEvent.change(kitchen, { target: { value: "33333333-3333-3333-3333-333333333333" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Bill type" }), { target: { value: "parcel" } });
    fireEvent.click(screen.getByText("By group"));
    await waitFor(() => expect(asked.at(-1)).toMatch(/kitchen=33333333-3333-3333-3333-333333333333/));
    expect(asked.at(-1)).toMatch(/billType=parcel/);
    expect(asked.at(-1)).toMatch(/mode=group/);
    /* Release 45: the till, and a time of day that is asked only when both ends are given. */
    fireEvent.change(screen.getByRole("combobox", { name: "Till" }), { target: { value: "44444444-4444-4444-4444-444444444444" } });
    fireEvent.change(screen.getByLabelText("Time from"), { target: { value: "12:00" } });
    await waitFor(() => expect(asked.at(-1)).toMatch(/till=44444444-4444-4444-4444-444444444444/));
    expect(asked.at(-1)).not.toMatch(/timeFrom/);
    fireEvent.change(screen.getByLabelText("Time to"), { target: { value: "15:00" } });
    await waitFor(() => expect(asked.at(-1)).toMatch(/timeFrom=12%3A00&timeTo=15%3A00/));
  });
});
