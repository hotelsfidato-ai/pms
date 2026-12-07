import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { useSession } from "@/lib/session";
import BookingPage from "@/modules/reservations/pages/BookingPage";

/* ══════════════════════════════════════════════════════════════════
   A BOOKING NAMING A COMPANY IS PRICED BY ITS CONTRACT (D27-184)

   The calendar says 3,000; the company's contract says 2,500. Once the
   company is chosen, the line's price is the contract's, asked of
   contract-price with the company, and the desk reads the contract's name.
   Without the change the page keeps asking /tariff and shows 3,000.
   ══════════════════════════════════════════════════════════════════ */

const asked: string[] = [];

/** Payment: Bill to company, then the company, once its option has loaded. */
const nameTheCompany = async () => {
  fireEvent.click(screen.getByRole("tab", { name: "Bill to company" }));
  /* A searchable picker since PAT-05 (D27-400). */
  fireEvent.click(screen.getByLabelText(/^Company/, { selector: "button" }));
  fireEvent.click(await screen.findByRole("option", { name: /^Tata Motors/ }));
};

beforeEach(() => {
  startSignedIn();
  asked.length = 0;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string) => {
    asked.push(path);
    if (path.includes("/booking-sources")) {
      return [{ id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true,
                commissionPct: null, bookings: 0 }] as never;
    }
    if (path.includes("/inventory")) {
      return { from: "2026-08-25", to: "2026-08-26", restrictions: [],
               cells: [{ roomTypeId: "rt-1", roomType: "Deluxe", date: "2026-08-25",
                         sellable: 5, occupied: 0, sold: 0, available: 5 }] } as never;
    }
    if (path.includes("/contract-price")) {
      return { total: 2500, unpriced: null, note: null,
               nights: [{ night: "2026-08-25", total: 2500, unpriced: null }],
               contract: { id: "k-1", name: "Tata Motors 2026-27" } } as never;
    }
    if (path.includes("/tariff")) {
      return { roomType: "Deluxe", total: 3000, unpriced: null,
               nights: [{ night: "2026-08-25", total: 3000, unpriced: null }] } as never;
    }
    if (path.includes("/billing-companies")) return [{ id: "co-1", name: "Tata Motors", gstin: null }] as never;
    if (path.includes("/tax/room/rate")) return { kind: "room", rate: 5, scheme: "gst" } as never;
    if (path.includes("/tax/room/before-gst")) return { ok: true, pre: 3000, rate: 5, total: 3150 } as never;
    if (path.endsWith("/modules")) return { modules: [] } as never;
    if (path.endsWith("/inclusions")) return { inclusions: [] } as never;
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the company's contract prices the booking", () => {
  it("asks contract-price with the company and shows the contract's name and price", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><BookingPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/₹3,000\.00 a night/);
    expect(document.querySelector("[data-contract-line]")).toBeNull();

    await nameTheCompany();

    await screen.findByText(/₹2,500\.00 a night/);
    expect(document.querySelector("[data-contract-line]")?.textContent)
      .toBe("Contract: Tata Motors 2026-27");
    await waitFor(() =>
      expect(asked.some((p) => p.includes("/contract-price?") && p.includes("companyId=co-1"))).toBe(true));
  });

  /* D27-233: contract rates are before GST. On a line the contract prices the
     tick is greyed and says so; a typed rate takes it again, and is split. */
  it("greys Rate includes GST on a contract-priced line, and keeps it for a typed rate", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><BookingPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/₹3,000\.00 a night/);
    const tick = () => screen.getByRole("checkbox", { name: "Rate includes GST" }) as HTMLButtonElement;
    expect(tick().disabled).toBe(false);

    await nameTheCompany();
    await screen.findByText(/₹2,500\.00 a night/);
    expect(tick().disabled).toBe(true);
    expect(screen.getByText("Contract rates are before GST")).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/^Rate$/, { selector: "input" }), { target: { value: "3150" } });
    await waitFor(() => expect(tick().disabled).toBe(false));
    expect(screen.queryByText("Contract rates are before GST")).toBeNull();
    fireEvent.click(tick());
    await screen.findByText(/₹3,000\.00 a night/);
    expect(asked.some((p) => p.includes("/tax/room/before-gst?gross=3150"))).toBe(true);
  });

  /* D27-229 meets D27-184: a day use's price is typed every time, so with a
     company named the contract is not asked for it either, and the typed
     price stands. */
  it("never prices a day use: the contract and the tariff are not asked", async () => {
    /* Where the hotel offers day use (D7-1, 301). */
    useSession.setState((s) => ({ hotels: s.hotels.map((h) =>
      ({ ...h, deskRules: { ...h.deskRules, dayUseOn: true } as never })) }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><BookingPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/₹3,000\.00 a night/);
    await nameTheCompany();
    await screen.findByText(/₹2,500\.00 a night/);

    asked.length = 0;
    fireEvent.click(screen.getByRole("tab", { name: "Day use" }));
    await screen.findByText(/^In and out the same day\./);
    fireEvent.change(screen.getByLabelText(/^Rate/, { selector: "input" }), { target: { value: "1500" } });
    await screen.findByText(/₹1,500\.00 for the day/);
    expect(document.querySelector("[data-contract-line]")).toBeNull();
    expect(asked.filter((p) => p.includes("/contract-price") || p.includes("/tariff"))).toEqual([]);
  });
});
