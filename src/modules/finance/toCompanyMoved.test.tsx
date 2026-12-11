import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { useSession } from "@/lib/session";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import type { Stay } from "@/data/repositories";
import { TooltipProvider } from "@/components/ui";
import { FolioPanel } from "./flows/FolioPanel";

/* ══════════════════════════════════════════════════════════════════
   "BILL IT TO THE COMPANY INSTEAD" ONCE ONLY (release 44 FIN2): a payment
   on a closed company bill offers it; once moved - the bill lines say
   `moved` - it is offered no more (the server refuses a second move too:
   api/test/modules/finance/btc.test.ts).
   ══════════════════════════════════════════════════════════════════ */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "A Guest",
  roomNumber: "204", status: "checked-out", arrival: "2026-09-20", departure: "2026-09-22",
} as unknown as Stay;

const pay = (id: string, description: string, extra: object = {}) => ({
  id, folioId: "f-co", stayId: "stay-1", billTo: "company", company: "Raana",
  businessDate: "2026-09-21", category: "payment", description,
  amount: -1500, tax: 0, kind: "payment", reversed: false, createdAt: "2026-09-21T10:00:00Z",
  user: "Test", dayClosed: false, invoice: null, ...extra,
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Bill it to the company instead", () => {
  it("is offered on a payment not moved, and not on one already moved", async () => {
    signedIn({ scope: {
      staffId: "44444444-4444-4444-4444-444444444444", email: "gm@fidato.in",
      fullName: "gm", isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "gm" }],
    } });
    useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h, deskRules: {
      paymentMethods: [{ label: "Cash", kind: "cash" }, { label: "Bill to company", kind: "city_ledger" }],
    } as apiModule.DeskRules })) }));
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => {
      if (url === "/api/hotels/5EL/stays/stay-1/postings") {
        return [pay("p-1", "Received - Cash"), pay("p-2", "Received - UPI", { moved: true })] as never;
      }
      if (url === "/api/hotels/5EL/stays/stay-1/folios") {
        return [{ id: "f-co", billTo: "company", companyId: "c-1", company: "Raana", status: "closed", balance: 0, lines: 3 }] as never;
      }
      return new Promise(() => {}) as never;
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider>
          <MemoryRouter><FolioPanel hotelId="5EL" stay={STAY} businessDate="2026-09-22" /></MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("button", { name: "Bill it to the company instead: Received - Cash" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bill it to the company instead: Received - UPI" })).toBeNull();
  });
});
