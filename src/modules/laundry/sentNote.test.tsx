import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import SentNotePage from "@/modules/laundry/pages/outside/SentNote";
import type { SentNoteDetail } from "@/modules/laundry/data/outside";

/* Close short on one note: how many and why are asked, and a note with linen
   closed short offers no Cancel. The server's half:
   api/test/modules/laundry/outside.test.ts. */

const sent = vi.hoisted(() => ({ closed: [] as unknown[] }));

const NOTE: SentNoteDetail = {
  id: "n1", number: "LS-0001", status: "open", notes: null, sentOn: "2026-12-14",
  laundryId: "l1", laundry: "Sparkle Dhobi", sent: 10, back: 0, short: 2, pending: 8,
  madeAt: null, laundryPhone: null, hotelName: "Fidato",
  lines: [{ id: "s1", itemName: "Bedsheet", sent: 10, back: 0, short: 2, pending: 8 }],
  receipts: [],
  shorts: [{ id: "x1", itemName: "Bedsheet", quantity: 2, reason: "Torn", by: "Asha", at: "2026-12-14T10:30" }],
};

vi.mock("@/modules/laundry/data/outside", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/laundry/data/outside")>()),
  getSentNote: async () => NOTE,
  closeShort: async (_code: string, _id: string, input: unknown) => { sent.closed.push(input); return { ok: true }; },
}));

describe("one note sent to the laundry", () => {
  it("closes short with how many and why, and offers no Cancel once some is closed short", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/h/5EL/laundry/outside/sent/n1"]}>
          <Routes><Route path="/h/:code/laundry/outside/sent/:id" element={<SentNotePage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Torn/)).toBeTruthy();
    expect(screen.queryByText("Cancel this note")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close short" }));
    const count = await screen.findByLabelText("Will not come back");
    expect((count as HTMLInputElement).value).toBe("8");
    fireEvent.change(count, { target: { value: "3" } });
    const close = screen.getAllByRole("button", { name: "Close short" }).at(-1)!;
    fireEvent.click(close);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Say why they will not come back.");
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Lost at the laundry" } });
    fireEvent.click(close);
    await waitFor(() => expect(sent.closed).toEqual([{ lineId: "s1", quantity: 3, reason: "Lost at the laundry" }]));
  });
});
