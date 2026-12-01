import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import * as postings from "./data/postings";
import * as frontDesk from "@/modules/front-desk";
import { startSignedIn } from "@/test/app";
import { TooltipProvider, useToastStore } from "@/components/ui";
import type { Stay } from "@/data/repositories";
import { FolioPanel } from "./flows/FolioPanel";

/* ══════════════════════════════════════════════════════════════════
   TAKE PAYMENT AND CHECK OUT, ONE ACT (UXF-01 + UXF-26, the owner's D27-400)

   The whole bill, taken in the Settle window, can check the guest out in
   the same press. The payment goes first; the check-out only once it is
   taken; a refused check-out leaves the payment standing and the panel says
   so in red. Both server checks stay (the server is not mocked away: the
   two calls are the same `settle` and `checkOut` the two buttons send).
   ══════════════════════════════════════════════════════════════════ */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "Ravi Kumar",
  roomNumber: "204", roomType: "Deluxe", source: null, ratePlan: "EP",
  arrival: "2026-09-25", departure: "2026-09-27", nights: 2, adults: 1, children: 0,
  status: "in-house", isDayUse: false, isComplimentary: false, nationality: "IN",
  rackTariff: null, offeredTariff: 0, isVip: false, isSingleLady: false,
} as unknown as Stay;

let order: string[] = [];

beforeEach(() => {
  startSignedIn();
  order = [];
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  vi.spyOn(postings, "getFolioBalance").mockResolvedValue(1000 as never);
  vi.spyOn(frontDesk, "leavingEarly").mockResolvedValue(null);
  vi.spyOn(postings, "settle").mockImplementation(async () => { order.push("settle"); return { ok: true }; });
  vi.spyOn(frontDesk, "checkOut").mockImplementation(async () => {
    order.push("checkOut");
    return { ok: true, data: STAY };
  });
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openSettle() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><MemoryRouter>
        <FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-27" />
      </MemoryRouter></TooltipProvider>
    </QueryClientProvider>,
  );
  const open = await screen.findByRole("button", { name: /Settle/ });
  await waitFor(() => expect((open as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(open);
  await screen.findByRole("button", { name: "Take payment" });
}
const both = () => document.querySelector("[data-pay-and-check-out]") as HTMLButtonElement | null;

describe("Take payment and check out", () => {
  it("sits at the top of the Bill tab: Settle is the one orange button, above the lines", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider><MemoryRouter>
          <FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-27" />
        </MemoryRouter></TooltipProvider>
      </QueryClientProvider>,
    );
    const settle = await screen.findByRole("button", { name: /Settle/ });
    await waitFor(() => expect(settle.getAttribute("data-variant")).toBe("primary"));
    const out = document.querySelector("[data-checkout]")!;
    /* Check out is beside it, before the ledger, blocked with its reason. */
    expect(settle.compareDocumentPosition(out) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((out as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector("[data-checkout-reason]")?.textContent).toMatch(/still owed/);
  });

  it("takes the payment first, then checks out, in one press", async () => {
    await openSettle();
    await waitFor(() => expect(both()?.disabled).toBe(false));
    fireEvent.click(both()!);
    await waitFor(() => expect(order).toEqual(["settle", "checkOut"]));
    expect(postings.settle).toHaveBeenCalledWith("5EL", "stay-1",
      expect.objectContaining({ amount: 1000 }), expect.any(String));
    /* Checked out: the bill offers the tax invoice where Check out was. */
    await waitFor(() => expect(document.querySelector("[data-checkout]")).toBeNull());
    expect(document.querySelector("[data-not-checked-out]")).toBeNull();
  });

  it("does not check out when the payment is refused", async () => {
    vi.spyOn(postings, "settle").mockImplementation(async () => {
      order.push("settle");
      return { ok: false, reason: "The card was declined." };
    });
    await openSettle();
    await waitFor(() => expect(both()?.disabled).toBe(false));
    fireEvent.click(both()!);
    await waitFor(() => expect(order).toEqual(["settle"]));
    await new Promise((r) => setTimeout(r, 50));
    expect(order, "checked out a guest whose payment was refused").toEqual(["settle"]);
  });

  it("says in red that the payment was taken and the guest is not out, when the check-out is refused", async () => {
    vi.spyOn(frontDesk, "checkOut").mockImplementation(async () => {
      order.push("checkOut");
      return { ok: false, reason: "The balance changed: ₹500 is now due." };
    });
    await openSettle();
    await waitFor(() => expect(both()?.disabled).toBe(false));
    fireEvent.click(both()!);
    const alert = await waitFor(() => {
      const a = document.querySelector("[data-not-checked-out]");
      expect(a).toBeTruthy();
      return a!;
    });
    expect(alert.textContent).toBe(
      "₹1,000 received, but Ravi Kumar is not checked out: The balance changed: ₹500 is now due.");
    expect(order).toEqual(["settle", "checkOut"]);
  });

  it("says so too when the check-out cannot be sent at all", async () => {
    vi.spyOn(frontDesk, "checkOut").mockImplementation(async () => {
      order.push("checkOut");
      throw new Error("offline");
    });
    await openSettle();
    await waitFor(() => expect(both()?.disabled).toBe(false));
    fireEvent.click(both()!);
    expect((await screen.findByRole("alert")).textContent).toMatch(/₹1,000 received, but Ravi Kumar is not checked out/);
  });

  it("is offered only for the whole bill", async () => {
    await openSettle();
    await waitFor(() => expect(both()).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
    await waitFor(() => expect(both(), "a part payment offered the check-out").toBeNull());
    expect(screen.getByRole("button", { name: "Take payment" }).getAttribute("data-variant")).toBe("primary");
  });

  it("asks why a guest leaves early, inside the window, and sends it", async () => {
    vi.spyOn(frontDesk, "leavingEarly").mockResolvedValue({
      departure: "2026-09-29", today: "2026-09-27", newDeparture: "2026-09-27",
      nightsFreed: 2, bookingSite: false,
    });
    const sent: unknown[][] = [];
    vi.spyOn(frontDesk, "checkOut").mockImplementation(async (...a) => {
      sent.push(a);
      return { ok: true, data: STAY };
    });
    await openSettle();
    const box = await screen.findByLabelText(/Why are they leaving early/);
    expect(both()?.disabled, "checked out early with no reason").toBe(true);
    fireEvent.change(box, { target: { value: "Plans changed" } });
    await waitFor(() => expect(both()?.disabled).toBe(false));
    fireEvent.click(both()!);
    await waitFor(() => expect(sent).toEqual([["5EL", "stay-1", { earlyReason: "Plans changed" }, ""]]));
  });
});

/* Wave 3 (D27-400, UXF-21): the payment's message opens the printed bill. */
describe("the payment's message", () => {
  it("offers Open bill, which opens the stay's printed bill", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    await openSettle();
    fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
    await waitFor(() => expect(order).toEqual(["settle"]));
    const said = useToastStore.getState().toasts.find((t) => t.title.endsWith("received"));
    expect(said?.action?.label).toBe("Open bill");
    said!.action!.onClick();
    expect(opened).toHaveBeenCalledWith("/h/5EL/stays/stay-1/bill", "_blank", "noopener");
  });
});
