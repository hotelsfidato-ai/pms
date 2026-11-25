import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import * as postings from "@/modules/finance/data/postings";
import * as refunds from "@/modules/finance/data/refunds";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import type { Stay } from "@/data/repositories";
import { FolioPanel } from "./flows/FolioPanel";
import { RefundStep } from "./flows/RefundStep";

/* ══════════════════════════════════════════════════════════════════
   AMOUNTS WITH COMMAS (UXF-25, D27-400)

   "1,500" and "1,50,000" were Number() NaN, read as 0: Post charge and
   Take payment greyed with no word and the summary said Paying ₹0. Each
   money box now reads the commas, says what to type when it cannot read
   it, and a greyed button says why. The Function bill's is in
   banquet.test.tsx; the reader's own cases in lib/format.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "A Guest",
  roomNumber: "204", roomType: "Deluxe", source: null, ratePlan: "EP",
  arrival: "2026-09-21", departure: "2026-09-23", nights: 2, adults: 1, children: 0,
  status: "in-house", isDayUse: false, isComplimentary: false,
  rackTariff: null, offeredTariff: 0, isVip: false, isSingleLady: false,
} as unknown as Stay;

beforeEach(() => {
  startSignedIn();
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  vi.spyOn(postings, "getFolioBalance").mockResolvedValue(150000 as never);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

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

describe("Add charge", () => {
  it("posts 1,500 as 1500, with a dash, not a 0, in the empty box", async () => {
    const sent = vi.spyOn(postings, "postCharge").mockImplementation(() => new Promise(() => {}));
    panel();
    fireEvent.click(await screen.findByRole("button", { name: /Add charge/ }));
    const amount = (await screen.findByLabelText("Amount")) as HTMLInputElement;
    expect(amount.placeholder).toBe("-");
    const post = screen.getByRole("button", { name: "Post charge" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    /* No category until one is chosen (D27-400 wave 2): it opened on Food. */
    const category = screen.getByLabelText("Category") as HTMLSelectElement;
    expect(category.value, "the charge came classed as something").toBe("");
    expect(screen.getByText("Choose the category.")).toBeTruthy();
    fireEvent.change(category, { target: { value: "Laundry" } });
    expect(screen.getByText("Type what the charge is for.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Dinner" } });
    expect(screen.getByText("Type the amount.")).toBeTruthy();
    fireEvent.change(amount, { target: { value: "1,500" } });
    expect(post.disabled).toBe(false);
    expect(document.querySelector("[data-why-greyed]")).toBeNull();
    fireEvent.click(post);
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent.mock.calls[0]![2].amount).toBe(1500);
    expect(sent.mock.calls[0]![2].category).toBe("Laundry");
  });

  it("says what to type when it cannot read the amount", async () => {
    panel();
    fireEvent.click(await screen.findByRole("button", { name: /Add charge/ }));
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "fifteen hundred" } });
    expect(screen.getByText("Type the amount, like 1500")).toBeTruthy();
  });
});

describe("Settle", () => {
  it("takes 1,50,000 as 150000", async () => {
    const sent = vi.spyOn(postings, "settle").mockImplementation(() => new Promise(() => {}));
    panel();
    const open = await screen.findByRole("button", { name: /Settle/ });
    await waitFor(() => expect((open as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(open);
    const amount = await screen.findByLabelText("Amount");
    fireEvent.change(amount, { target: { value: "" } });
    expect(screen.getByText("Type the amount.")).toBeTruthy();
    /* Nothing typed is a dash, never "Paying ₹0". */
    expect(screen.getByText("Paying").nextElementSibling?.textContent).toBe("-");
    fireEvent.change(amount, { target: { value: "1,50,000" } });
    const take = screen.getByRole("button", { name: "Take payment" }) as HTMLButtonElement;
    expect(take.disabled).toBe(false);
    fireEvent.click(take);
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(sent.mock.calls[0])).toContain('"amount":150000');
  });
});

describe("Refund", () => {
  it("gives back 1,500 as 1500, and a greyed button says why", async () => {
    let given: refunds.RefundInput | null = null;
    vi.spyOn(refunds, "giveRefund").mockImplementation(async (_h, _s, input) => {
      given = input;
      return { ok: true, data: { id: "77" } };
    });
    vi.spyOn(refunds, "getRefundOptions").mockResolvedValue({
      may: true, ceiling: 20000,
      bills: [{ folioId: "folio-1", credit: 2000, notice: null,
                ways: [{ label: "Cash", kind: "cash", upTo: 2000 }] }],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider><MemoryRouter>
          <RefundStep hotelId="5EL" stayId="stay-1" onDone={() => {}} />
        </MemoryRouter></TooltipProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Refund/ }));
    fireEvent.change(await screen.findByLabelText("Amount"), { target: { value: "1,500" } });
    const give = screen.getByRole("button", { name: "Give refund" }) as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    expect(screen.getByText("Say why.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Left early" } });
    expect(give.disabled).toBe(false);
    fireEvent.click(give);
    await waitFor(() => expect(given).not.toBeNull());
    expect(given!.amount).toBe(1500);
  });
});
