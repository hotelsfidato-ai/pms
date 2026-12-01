import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import * as postings from "@/modules/finance/data/postings";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import type { Stay } from "@/data/repositories";
import { FolioPanel } from "./flows/FolioPanel";

/* ══════════════════════════════════════════════════════════════════
   ONE PAYMENT, SEVERAL WAYS AT SETTLE (the owner, 2 December)

   Settle's Method and Amount are the first line; "Another way of paying"
   adds lines with the rest of the bill on them. The lines go to the server
   together, adding up to the amount; the same way twice is refused here as
   there. On the bill, each line says the one payment it was part of.
   ══════════════════════════════════════════════════════════════════ */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "A Guest",
  roomNumber: "204", roomType: "Deluxe", source: null, ratePlan: "EP",
  arrival: "2026-09-21", departure: "2026-09-23", nights: 2, adults: 1, children: 0,
  status: "in-house", isDayUse: false, isComplimentary: false,
  rackTariff: null, offeredTariff: 0, isVip: false, isSingleLady: false,
} as unknown as Stay;

let sent: Parameters<typeof postings.settle>[2] | null = null;

beforeEach(() => {
  startSignedIn();
  sent = null;
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  vi.spyOn(postings, "getFolioBalance").mockResolvedValue(1000 as never);
  vi.spyOn(postings, "settle").mockImplementation(async (_h, _s, input) => {
    sent = input;
    return { ok: true };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function panel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider><MemoryRouter>
        <FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-22" />
      </MemoryRouter></TooltipProvider>
    </QueryClientProvider>,
  );
}

async function openSettle() {
  panel();
  const button = await screen.findByRole("button", { name: /Settle/ });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
  await screen.findByLabelText("Amount");
}
const take = () => screen.getByRole("button", { name: "Take payment" }) as HTMLButtonElement;

describe("Settle in several ways", () => {
  it("adds a line with what is left, and sends the lines together", async () => {
    await openSettle();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /Another way of paying/ }));
    expect((screen.getByLabelText("Amount 2") as HTMLInputElement).value).toBe("500");
    fireEvent.change(screen.getByLabelText("Method 2"), { target: { value: "UPI" } });
    expect(document.querySelector("[data-ways-total]")!.textContent)
      .toBe("₹1,000.00 in all: Cash ₹500.00, UPI ₹500.00");
    fireEvent.click(take());
    await waitFor(() => expect(sent).toEqual({
      amount: 1000, businessDate: "2026-09-22",
      lines: [{ method: "Cash", amount: 500 }, { method: "UPI", amount: 500 }],
    }));
  });

  it("will not take the same way twice, nor a line with no amount", async () => {
    await openSettle();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /Another way of paying/ }));
    fireEvent.change(screen.getByLabelText("Method 2"), { target: { value: "Cash" } });
    expect(document.querySelector("[data-ways-total]")!.textContent).toContain("Each way of paying once");
    expect(take().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Method 2"), { target: { value: "UPI" } });
    fireEvent.change(screen.getByLabelText("Amount 2"), { target: { value: "" } });
    expect(document.querySelector("[data-ways-total]")!.textContent).toContain("an amount above 0");
    expect(take().disabled).toBe(true);
  });

  it("is the one-way payment it always was until a line is added", async () => {
    await openSettle();
    fireEvent.click(take());
    await waitFor(() => expect(sent).toEqual({ method: "Cash", amount: 1000, businessDate: "2026-09-22" }));
  });

  it("names, on each line of the bill, the one payment it was part of", async () => {
    const line = (id: string, description: string, amount: number) => ({
      id, folioId: "f-1", stayId: "stay-1", billTo: "guest", company: null, businessDate: "2026-09-22",
      category: "payment", description, amount, tax: 0, kind: "payment", reversed: false,
      createdAt: "2026-09-22T10:00:00Z", user: "Asha", receiptId: "r-1",
    });
    vi.spyOn(postings, "getFolioPostings").mockResolvedValue([
      line("1", "Received - Cash", -500), line("2", "Received - UPI", -500),
    ] as never);
    panel();
    expect(await screen.findAllByText(/part of one payment of ₹1,000\.00/)).toHaveLength(2);
  });
});
