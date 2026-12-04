import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { mayReach } from "@/components/app/navigation";
import { homePath } from "@/lib/homeScreen";
import MyShiftPage from "./MyShift";

/* ══════════════════════════════════════════════════════════════════
   MY SHIFT (the owner, 4 December): the page reads what others hold and
   decides no money. The server's side is api/test/myShift.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const ME = "me-1";
const drawer = (over: Record<string, unknown>) => ({
  id: "d", staffId: ME, person: "Asha Rao", openedAt: "04 Dec, 07:40", closedAt: null, opening: 0, floatFrom: [],
  cashTaken: 0, cashRefunded: 0, moneyIn: 0, moneyOut: 0, expected: 0, counted: null, difference: null,
  varianceReason: null, kept: null, handedTo: null, closedBy: null, closedForReason: null, shiftEnded: null, ...over,
});
const audit = (cash: unknown[]) => ({
  businessDate: "2026-12-04", nextBusinessDate: "2026-12-05", lastRun: null, cash,
  checks: [{ id: "arrivals", label: "", detail: "", state: "attention", count: 3 }],
  canRun: { allowed: false, reason: "x", blockers: [{ id: "front-desk-drawer", reason: "A front-desk drawer is still open.", rooms: ["Das · opened 18:03"] }] },
});
const booking = (id: string, guest: string) => ({
  id, reference: `FH-${id}`, guest, checkIn: "2026-12-04", checkOut: "2026-12-05", roomType: "Deluxe",
});
const mine = {
  businessDate: "2026-12-04", staffId: ME, shift: { starts: "07:00", ends: "15:00" },
  waiting: [{ amount: 2000, from: "Harshal", at: "04 Dec, 07:35" }], tills: [],
  todo: {
    toAssign: { count: 1, rows: [booking("a1", "Ravi Kumar")] },
    toConfirm: { count: 1, rows: [booking("c1", "Meera Joshi")] },
    vouchers: { count: 0, rows: [] },
  },
  notes: [
    { id: "n1", body: "AC in 311", by: "Das", at: "04 Dec, 06:00", done: false, doneBy: null, doneAt: null },
    { id: "n2", body: "Wake-up 204", by: "Das", at: "03 Dec, 22:00", done: true, doneBy: "Harshal", doneAt: "04 Dec, 06:10" },
  ],
};

function show(cash: unknown[], sent: { url: string; body: unknown }[] = []) {
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") { sent.push({ url, body: JSON.parse(String(init!.body)) }); return { ok: true } as never; }
    if (url.includes("/my-shift")) return mine as never;
    if (url.includes("/night-audit")) return audit(cash) as never;
    if (url.includes("/house-now")) return { rooms: [], inHouse: 7, empty: 2 } as never;
    if (url.endsWith("/stays/a1")) {
      return { id: "a1", reference: "FH-a1", guest: "Ravi Kumar", guestId: "g1", roomType: "Deluxe",
        arrival: "2026-12-04", departure: "2026-12-05", roomNumber: "", status: "due-in" } as never;
    }
    return null as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/h/5EL/my-shift"]}>
        <Routes><Route path="/h/:code/my-shift" element={<MyShiftPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/* Both reads in: my shift's and the Night audit's. */
const ready = async () => {
  await screen.findByText("Your shift 07:00 - 15:00");
  await screen.findByText("A front-desk drawer is still open.");
};

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("My shift", () => {
  it("shows the float handed to me and starts the shift in Cashiering", async () => {
    show([]);
    expect(await screen.findByText("Your shift 07:00 - 15:00")).toBeTruthy();
    expect(screen.getByText("From Harshal · 04 Dec, 07:35")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Start my shift/ }).getAttribute("href")).toBe("/h/5EL/cashiering");
    expect(screen.getByText("A front-desk drawer is still open.")).toBeTruthy();
  });

  it("refuses Start my shift while another person's drawer is open, in Cashiering's words", async () => {
    show([drawer({ id: "x", staffId: "das", person: "Das", openedAt: "03 Dec, 18:03", shiftEnded: "09:00" })]);
    expect(await screen.findByText(/Das's drawer is still open \(since 03 Dec, 18:03\)\. Das counts it/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Start my shift" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Shift ended 09:00")).toBeTruthy();
  });

  it("shows my open drawer's figures and ends the shift in Cashiering", async () => {
    show([drawer({ opening: 2000, floatFrom: ["Harshal"], cashTaken: 1500, expected: 3500 })]);
    expect(await screen.findByText("Opening float, from Harshal")).toBeTruthy();
    expect(screen.getByText("₹3,500")).toBeTruthy();
    expect(screen.getByText("You are holding")).toBeTruthy();
    expect(screen.getByRole("link", { name: /End my shift/ }).getAttribute("href")).toBe("/h/5EL/cashiering");
  });

  it("To do: each job with its count, 0 as Nothing to do, and the day's check-ins to Arrivals", async () => {
    show([]);
    await ready();
    const tile = (name: RegExp) => screen.getByRole("button", { name });
    expect(tile(/Rooms to assign/).textContent).toContain("1");
    expect(tile(/Vouchers not sent/).textContent).toContain("Nothing to do");
    expect(screen.getByRole("link", { name: /Check-ins due/ }).getAttribute("href")).toBe("/h/5EL/arrivals");
    expect(screen.getByRole("link", { name: /Check-ins due/ }).textContent).toContain("3");
    /* Not read: a dash, never 0. */
    expect(screen.getByRole("link", { name: /Check-outs due/ }).textContent).toContain("-");
  });

  it("To do: a waiting booking is confirmed through the booking's own door", async () => {
    const sent: { url: string; body: unknown }[] = [];
    show([], sent);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /Bookings to confirm/ }));
    expect(screen.getByText("Meera Joshi")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/ }));
    await waitFor(() => expect(sent.map((s) => s.url)).toContain("/api/hotels/5EL/stays/c1/confirm"));
  });

  it("To do: a room is assigned in place, in front desk's own Assign room", async () => {
    show([]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /Rooms to assign/ }));
    fireEvent.click(screen.getByRole("button", { name: /Assign room/ }));
    expect(await screen.findByText("Assign a room · Ravi Kumar")).toBeTruthy();
  });

  it("writes a note and marks one done", async () => {
    const sent: { url: string; body: unknown }[] = [];
    show([], sent);
    const notes = (await screen.findByText("AC in 311")).closest("ul")!;
    expect(within(notes).getAllByRole("button", { name: /Done/ })).toHaveLength(1);
    fireEvent.click(within(notes).getByRole("button", { name: /Done/ }));
    fireEvent.change(screen.getByLabelText("A note for the desk"), { target: { value: "Room 101 key lost" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]!.url).toContain("/my-shift/notes/n1/done");
    expect(sent[1]).toMatchObject({ url: expect.stringContaining("/my-shift/notes"), body: { body: "Room 101 key lost" } });
  });
});

describe("who has it", () => {
  it("the five who may make a booking reach it; housekeeping and the waiter do not", () => {
    for (const role of ["owner", "admin", "gm", "hotel_manager", "front_desk"] as const) {
      expect(mayReach(role, "/h/5EL/my-shift"), role).toBe(true);
    }
    for (const role of ["housekeeping", "pos", "chef", "stores", "finance", "read_only"] as const) {
      expect(mayReach(role, "/h/5EL/my-shift"), role).toBe(false);
    }
  });

  it("a first screen of My shift lands there only for whoever has it", () => {
    expect(homePath("my-shift", "5EL", "front_desk")).toBe("/h/5EL/my-shift");
    expect(homePath("my-shift", "5EL", "housekeeping")).toBe("/");
  });
});
