import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as apiModule from "@/lib/api";
import { SuggestedRates } from "@/modules/revenue-management/pages/SuggestedRates";
import type { Suggestions } from "@/modules/revenue-management/data/suggestions";

/* ══════════════════════════════════════════════════════════════════
   SUGGESTED RATES ON THE SCREEN (D7-4)

   Approve sends the figure in the box - the suggestion, or what the
   person typed over it - with the rate they were shown, to the one
   approve address and nowhere else. Without the right to approve there
   is no Approve; without a floor and ceiling there is no suggestion.
   The server's refusals are its own tests (api/test/.../suggestions).
   ══════════════════════════════════════════════════════════════════ */

const DLX = "11111111-1111-1111-1111-111111111111";
const reply = (over: Partial<Suggestions> = {}): Suggestions => ({
  from: "2029-06-01", to: "2029-08-29", mayApprove: true,
  roomTypes: [{ id: DLX, name: "Deluxe", floor: 3000, ceiling: 6000, follows: null }],
  nights: [{
    date: "2029-06-04", roomTypeId: DLX, current: 4000, suggested: 4181,
    line: "72% expected (now 40%, pace 1.5x last year); nearby middle ₹3,800; +5%", offer: null, why: null,
  }],
  rivals: [], compSet: [], history: [],
  ...over,
});

function serve(data: Suggestions) {
  return vi.spyOn(apiModule, "api").mockImplementation(async (url: string) => {
    if (url === "/api/hotels/5EL/revenue/suggestions") return data as never;
    if (url === "/api/hotels/5EL/revenue/approve") return { ok: true, from: 4000, to: 4300 } as never;
    throw new apiModule.ApiError(500, `called ${url}`);
  });
}

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <SuggestedRates code="5EL" />
  </QueryClientProvider>,
);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("suggested rates", () => {
  it("Approve sends the typed figure and the rate that was shown, to the approve address only", async () => {
    const spy = serve(reply());
    mount();
    /* The table and its narrow-screen cards: each row is drawn twice. */
    expect((await screen.findAllByText(/72% expected/)).length).toBeGreaterThan(0);
    const box = screen.getAllByLabelText("Rate for 4 Jun 2029")[0] as HTMLInputElement;
    expect(box.value).toBe("4181");
    fireEvent.change(box, { target: { value: "4300" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]!);
    await waitFor(() => expect(spy.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true));
    const writes = spy.mock.calls.filter((c) => c[1]?.method);
    expect(writes).toHaveLength(1);
    expect(writes[0]![0]).toBe("/api/hotels/5EL/revenue/approve");
    expect(JSON.parse(String(writes[0]![1]!.body))).toEqual({ roomTypeId: DLX, night: "2029-06-04", rate: 4300, seen: 4000 });
  });

  it("shows no Approve to a person who may not approve", async () => {
    serve(reply({ mayApprove: false }));
    mount();
    expect((await screen.findAllByText(/72% expected/)).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("button", { name: "Approve" })).toEqual([]);
    expect(screen.getByText("Approve is for the owner, an administrator or the GM.")).toBeTruthy();
  });

  it("shows the next 14 nights and an approved one, and opens the rest in place (lane RD)", async () => {
    const night = (i: number) => ({
      date: `2029-06-${String(i + 1).padStart(2, "0")}`, roomTypeId: DLX, current: 4000, suggested: 4100,
      line: `reason ${i}`, offer: null, why: null,
    });
    serve(reply({
      nights: Array.from({ length: 20 }, (_, i) => night(i)),
      history: [{ at: "2029-05-31T10:00:00Z", by: "Owner", night: "2029-06-19", roomType: "Deluxe", from: 4000, to: 4200, suggested: 4100 }],
    }));
    mount();
    expect(await screen.findByText("reason 13")).toBeTruthy();
    expect(screen.queryByText("reason 14")).toBeNull();
    expect(screen.getByText("reason 18")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all 20 nights" }));
    expect(screen.getByText("reason 14")).toBeTruthy();
    expect(screen.getByText("reason 19")).toBeTruthy();
  });

  it("says to set a floor and ceiling first, and suggests nothing", async () => {
    serve(reply({ roomTypes: [{ id: DLX, name: "Deluxe", floor: null, ceiling: null, follows: null }] }));
    mount();
    expect(await screen.findByText(/Set a floor and ceiling first/)).toBeTruthy();
    expect(screen.queryByText(/72% expected/)).toBeNull();
  });
});
