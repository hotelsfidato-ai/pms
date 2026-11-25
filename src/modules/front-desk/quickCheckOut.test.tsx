import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import App from "@/App";
import * as folios from "@/modules/finance/data/folios";
import * as frontDesk from "@/modules/front-desk";
import { HOTEL, go, startSignedIn } from "@/test/app";

/* ══════════════════════════════════════════════════════════════════
   QUICK CHECK-OUT ON DUE OUT (PAT-16, the owner's D27-400 (11))

   A guest leaving today who owes nothing has Check out on their row. It
   opens the same confirmation as the bill's (the leaving-early question
   with it) and sends the same check-out; the server's checks stand. A row
   that owes money has no such button: it goes through Settle.
   ══════════════════════════════════════════════════════════════════ */

beforeEach(() => {
  startSignedIn();
  vi.spyOn(frontDesk, "leavingEarly").mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const rowsShown = () => screen.findAllByRole("row", {}, { timeout: 10000 });

describe("Check out on a Due out row", () => {
  it("is offered for a guest who owes nothing, asks first, and sends the check-out", async () => {
    vi.spyOn(folios, "getFolioBalances").mockImplementation(async (_h, ids) => new Map(ids.map((id) => [id, 0])));
    const sent: unknown[][] = [];
    vi.spyOn(frontDesk, "checkOut").mockImplementation(async (...a) => {
      sent.push(a);
      return { ok: true, data: undefined as never };
    });
    go(`/h/${HOTEL}/in-house/due-out`);
    render(<App />);
    await rowsShown();
    const table = document.querySelector("table")!;
    const buttons = await within(table).findAllByRole("button", { name: "Check out" });
    expect(buttons.length).toBeGreaterThan(0);

    fireEvent.click(buttons[0]!);
    const confirm = await waitFor(() => {
      const b = document.querySelector("[data-checkout-confirm]") as HTMLButtonElement | null;
      expect(b).toBeTruthy();
      return b!;
    });
    /* The row's own click did not open the guest's panel behind it. */
    expect(new URLSearchParams(window.location.search).get("res")).toBeNull();
    expect(sent, "checked out on one tap, without asking").toEqual([]);
    fireEvent.click(confirm);
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]![2]).toBeUndefined();
  }, 30000);

  it("is not offered while the guest owes money", async () => {
    vi.spyOn(folios, "getFolioBalances").mockImplementation(async (_h, ids) => new Map(ids.map((id) => [id, 500])));
    go(`/h/${HOTEL}/in-house/due-out`);
    render(<App />);
    await rowsShown();
    await screen.findAllByText("₹500", {}, { timeout: 10000 });
    expect(within(document.querySelector("table")!).queryByRole("button", { name: "Check out" })).toBeNull();
  }, 30000);
});
