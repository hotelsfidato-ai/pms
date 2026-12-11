import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import * as postings from "@/modules/finance/data/postings";
import { startSignedIn } from "@/test/app";
import { TooltipProvider } from "@/components/ui";
import type { Stay } from "@/data/repositories";
import { FolioPanel } from "./flows/FolioPanel";

/* D27-187 (the owner, 30 September): after check-in the bill looked empty
   until the night audit posted. It shows the nights to come - not posted -
   at the agreed rate with GST, and the balance due once they are, the
   advance counted. Display only: nothing is posted. */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "A Guest",
  roomNumber: "204", roomType: "Deluxe", source: null, ratePlan: "EP",
  arrival: "2026-09-21", departure: "2026-09-24", nights: 3, adults: 1, children: 0,
  status: "in-house", isDayUse: false, isComplimentary: false,
  rackTariff: 3699, offeredTariff: 3699, isVip: false, isSingleLady: false,
} as unknown as Stay;

const line = (over: Partial<postings.BillLine>) => ({
  id: "p", folioId: "f-1", stayId: "stay-1", billTo: "guest", company: null,
  businessDate: "2026-09-21", category: "room", description: "Room charge", amount: 3699,
  tax: 184.95, kind: "charge", reversed: false, createdAt: "2026-09-21T23:00:00", ...over,
}) as postings.BillLine;

/* How many nights are to come is the SERVER's answer, by the night audit's
   own rule (`nightsToCome` on the bill; the review of 1 October, FIN-24). */
let nightsToCome = 2;
/* Each night at its own price (313): the server's list; one price unless a test sets its own. */
let prices: number[] | null = null;
const toCome = () => (prices ?? Array.from({ length: nightsToCome }, () => 3699))
  .map((rate, i) => ({ date: `2026-09-2${2 + i}`, rate, pct: 5, tax: Math.round(rate * 5) / 100 }));

beforeEach(() => {
  startSignedIn();
  nightsToCome = 2;
  prices = null;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string) =>
    (path.includes("/tax/room/rate") ? { rate: 5, scheme: "gst" }
      : path.endsWith("/stays/stay-1/bill") ? { lines: [], taxes: [], nightsToCome, toCome: toCome() }
      : new Promise(() => {})) as never);
  vi.spyOn(postings, "getFolioPostings").mockResolvedValue([
    line({ id: "p1" }),
    line({ id: "p2", category: "payment", description: "Received - UPI", amount: -1000, tax: 0, kind: "payment" }),
  ]);
  /* 3,699 + 184.95 for the first night, less the 1,000 advance. */
  vi.spyOn(postings, "getFolioBalance").mockResolvedValue(2883.95 as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the bill's charges to come", () => {
  it("shows the nights not posted, their GST and the balance due once they are", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider>
          <MemoryRouter><FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-22" /></MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    /* In the box, as the headline (D27-199) and as the closing row under the
       sections (D27-200): one figure, three places. */
    expect(await screen.findAllByText("₹10,651.85")).toHaveLength(3);
    const block = document.querySelector("[data-charges-to-come]")!;
    expect(block.closest("[data-bill-section]")!.getAttribute("data-bill-section"), "under Room").toBe("room");
    expect(block.textContent).toContain("not posted yet");
    expect(block.textContent).toContain("2 nights × ₹3,699.00₹7,398.00");
    expect(block.textContent).toContain("GST 5%₹369.90");
  });

  /* D27-199, the owner's own bill: ₹3,699 a night, ₹1,001 UPI received, checked
     in, nothing posted yet. The headline said "₹1,001 Overpaid" above a box
     saying ₹2,882.95 was due. The headline is what is due, the night counted. */
  it("heads the bill with what is due and what was received, never Overpaid while a due is to come", async () => {
    nightsToCome = 1;
    vi.mocked(postings.getFolioPostings).mockResolvedValue([
      line({ id: "p2", category: "payment", description: "Received - UPI", amount: -1001, tax: 0, kind: "payment" }),
    ]);
    vi.mocked(postings.getFolioBalance).mockResolvedValue(-1001 as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider>
          <MemoryRouter>
            <FolioPanel hotelId="5EL" stay={{ ...STAY, departure: "2026-09-22", nights: 1 } as Stay}
              businessDate="2026-09-21" />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    const head = await screen.findByText("₹2,882.95", { selector: "[data-bill-headline] *" });
    expect(head.closest("[data-bill-headline]")!.textContent).toContain("Due");
    expect(head.closest("[data-bill-headline]")!.textContent).toContain("Received ₹1,001.00");
    expect(screen.queryByText("Overpaid")).toBeNull();
  });

  /* THE REVIEW OF 1 OCTOBER. The page counted the nights from the room lines
     on the stay's own bills: a room billed to its group - its nights on the
     master - showed all three as to come, and a Due the company pays; and a
     night somebody reversed came back as to come (FIN-24). */
  const panel = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter><FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-22" /></MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );

  it("shows nothing to come for a room billed to its group, and no Due for it", async () => {
    nightsToCome = 0;
    vi.mocked(postings.getFolioPostings).mockResolvedValue([]);
    vi.mocked(postings.getFolioBalance).mockResolvedValue(0 as never);
    panel();
    expect((await screen.findAllByText("Settled")).length).toBeGreaterThan(0);
    expect(document.querySelector("[data-charges-to-come]")).toBeNull();
    expect(screen.queryByText("Due")).toBeNull();
  });

  it("does not count a reversed night as to come", async () => {
    nightsToCome = 2;
    vi.mocked(postings.getFolioPostings).mockResolvedValue([
      line({ id: "p1", reversed: true }),
      line({ id: "p1r", amount: -3699, tax: -184.95, kind: "reversal", reversalOf: "p1" } as Partial<postings.BillLine>),
    ]);
    vi.mocked(postings.getFolioBalance).mockResolvedValue(0 as never);
    panel();
    await screen.findByText(/nights × ₹3,699.00/);
    expect(document.querySelector("[data-charges-to-come]")!.textContent).toContain("2 nights × ₹3,699.00");
  });

  /* RELEASE 42 (313, lane FIN): a stay priced night by night. Three nights to
     come, the Saturday dearer: the Due is the sum of each night's own price and
     its own GST, never the arrival night's price times three. */
  it("adds each night at its own price, a dearer Saturday included", async () => {
    prices = [3999, 4499, 3999];
    nightsToCome = 3;
    vi.mocked(postings.getFolioPostings).mockResolvedValue([]);
    vi.mocked(postings.getFolioBalance).mockResolvedValue(0 as never);
    panel();
    /* 3,999 + 4,499 + 3,999 = 12,497; GST 5% on each: 199.95 + 224.95 + 199.95 = 624.85. */
    expect(await screen.findAllByText("₹13,121.85")).toHaveLength(3);
    const block = document.querySelector("[data-charges-to-come]")!.textContent!;
    expect(block).toContain("3 nights, each at its own price₹12,497.00");
    expect(block).toContain("GST 5%₹624.85");
  });
});
