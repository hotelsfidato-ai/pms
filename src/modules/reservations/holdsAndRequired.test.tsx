import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import { useSession } from "@/lib/session";
import BookingPage from "@/modules/reservations/pages/BookingPage";
import { HoldMark } from "@/modules/reservations";

/* ══════════════════════════════════════════════════════════════════
   HOLDS' RELEASE DATES (D22D-6) AND THE WALK-IN LIST (D22D-7), 347

   The owner: "don't make it default right now. Don't break the current
   system." So: with the switch off New booking draws and sends exactly
   what it did; on, the release is asked and sent. A walk-in reads its own
   list (its Settings page: front-desk/deskSettings.test.tsx). The rules are the server's (api/test/.../holdsAndRequired.test.ts).
   ══════════════════════════════════════════════════════════════════ */

const posted: Array<{ path: string; body: Record<string, unknown> }> = [];
let sources = [{ id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true, commissionPct: null, bookings: 0 }];

const rules = (extra: Record<string, unknown>) => useSession.setState((s) => ({
  hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...(h.deskRules ?? {}), ...extra } as never })),
}));

beforeEach(() => {
  startSignedIn();
  posted.length = 0;
  sources = [{ id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true, commissionPct: null, bookings: 0 }];
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ path, body: JSON.parse(String(init.body)) });
      return {
        ok: true, groupId: null, rooms: 1, guest: "Anna Smith", status: "tentative",
        bookings: [{ id: "r-1", reference: "FH-5EL-2608-0002", roomType: "Deluxe", rate: 3000 }], nightly: 3000,
      } as never;
    }
    if (path.includes("/booking-sources")) return sources as never;
    if (path.includes("/inventory")) {
      return { from: "2026-08-25", to: "2026-08-26", restrictions: [],
               cells: [{ roomTypeId: "rt-1", roomType: "Deluxe", date: "2026-08-25",
                         sellable: 5, occupied: 0, sold: 0, available: 5 }] } as never;
    }
    if (path.includes("/tariff")) {
      return { roomType: "Deluxe", total: 3000, unpriced: null,
               nights: [{ night: "2026-08-25", total: 3000, unpriced: null }] } as never;
    }
    if (path.includes("/tax/room/rate")) return { kind: "room", rate: 5, scheme: "gst" } as never;
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const page = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><BookingPage /></MemoryRouter>
  </QueryClientProvider>,
);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText((t) => t === label || t === `${label}*`, { selector: "input" }), { target: { value } });
const fill = async () => {
  await screen.findByRole("heading", { name: "Guest" });
  type("Full name", "Anna Smith");
  fireEvent.change(screen.getByLabelText(/Booking source/, { selector: "select" }), { target: { value: "src-1" } });
  fireEvent.click(screen.getByRole("tab", { name: "Waiting for the hotel" }));
};
const save = async () => {
  const button = await screen.findByRole("button", { name: "Save booking" });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(posted).toHaveLength(1));
  return posted[0]!.body;
};

describe("a Waiting booking's release on New booking", () => {
  it("switched off (every hotel today): no Release on, and nothing new is sent", async () => {
    page();
    await fill();
    expect(screen.queryByLabelText("Release on")).toBeNull();
    expect(document.querySelector("[data-hold-fields]")).toBeNull();
    const body = await save();
    expect(body).toMatchObject({ tentative: true });
    expect(body).not.toHaveProperty("holdReleaseAt");
    expect(body).not.toHaveProperty("holdRemindDays");
  }, 60_000);

  it("switched on: asked on a Waiting booking only, and sent", async () => {
    rules({ holdsReleaseOn: true });
    page();
    await screen.findByRole("heading", { name: "Guest" });
    expect(screen.queryByLabelText("Release on")).toBeNull();
    await fill();
    fireEvent.change(await screen.findByLabelText("Release on"), { target: { value: "2026-08-25T18:00" } });
    fireEvent.change(screen.getByLabelText("Remind the guest, days before"), { target: { value: "2" } });
    expect(await save()).toMatchObject({ tentative: true, holdReleaseAt: "2026-08-25T18:00", holdRemindDays: 2 });
  }, 60_000);
});

describe("the walk-in list", () => {
  it("a walk-in's source reads the walk-in list, any other the booking list", async () => {
    sources = [
      { id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
      { id: "src-w", name: "Walk-in", kind: "walk_in", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
    ];
    rules({ requiredBookingFields: [], requiredWalkInFields: ["email"] });
    page();
    await fill();
    fireEvent.change(screen.getByLabelText(/Booking source/, { selector: "select" }), { target: { value: "src-w" } });
    expect(await screen.findByText(/The email is needed for a booking at this hotel/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Booking source/, { selector: "select" }), { target: { value: "src-1" } });
    await waitFor(() => expect(screen.queryByText(/The email is needed for a booking at this hotel/)).toBeNull());
  }, 60_000);
});

describe("the release's words, for the lists and the calendar", () => {
  it("say nothing without a hold, the time with one, and past it in red", () => {
    const { container, rerender } = render(<HoldMark stay={{}} />);
    expect(container.textContent).toBe("");
    rerender(<HoldMark stay={{ hold: { releaseAt: "2026-12-24T14:00", remindDays: null, past: false, soon: true } }} />);
    expect(container.textContent).toBe("Release 24 Dec, 14:00");
    rerender(<HoldMark stay={{ hold: { releaseAt: "2026-12-24T14:00", remindDays: null, past: true, soon: true } }} />);
    expect(container.textContent).toBe("Past its release, 24 Dec, 14:00");
  });
});
