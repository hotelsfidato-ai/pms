import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import GroupPanelPage from "@/modules/reservations/pages/GroupPanel";
import type { GroupDetail, GroupRoom } from "@/modules/reservations/data/groups";
import type { RoomingList } from "@/modules/reservations/data/roomingList";

/* ══════════════════════════════════════════════════════════════════
   ONE GROUP PAGE (the owner, 8 December, D8-2, D8-3)

     - a room with no guest's name yet reads "Guest 2 · Sharma Wedding",
       greyed in its row's name box; the organiser is said in the header
     - names typed in the rows go through the rooming list's own PUT
     - ticked rooms are checked in one after the other in check-in's own
       window, the name asked first for an unnamed room
     - Check out all leaves out a room that owes, and says what it owes
   ══════════════════════════════════════════════════════════════════ */

const room = (reservationId: string, guest: string, status: string, balance: number, number: string | null): GroupRoom => ({
  reservationId, reference: `FH-${reservationId}`, guest, room: number, roomType: "Deluxe",
  checkIn: "2026-08-25", checkOut: "2026-08-27", nights: 2, status,
  agreedRate: 3000, routed: false, balance, adults: 2, children: 0,
});

const GROUP: GroupDetail = {
  id: "grp-1", name: "Sharma Wedding", blockCode: null, company: null, notes: null, leadId: "a",
  rooms: [
    room("a", "Rahul Sharma", "confirmed", 0, null),
    room("b", "Guest 2 · Sharma Wedding", "confirmed", 0, null),
    room("c", "Asha Rao", "checked_in", 0, "201"),
    room("d", "Ravi Iyer", "checked_in", 1250, "202"),
  ],
  master: null, guestBalance: 1250,
};

const row = (r: GroupRoom, awaitingName = false) => ({
  reservationId: r.reservationId, reference: r.reference, guest: r.guest, phone: null, roomType: "Deluxe",
  room: r.room, checkIn: r.checkIn, checkOut: r.checkOut, mealPlan: "EP", whoPays: "guest" as const,
  status: r.status, editable: r.status === "confirmed", awaitingName,
});

const LIST: RoomingList = {
  group: { id: "grp-1", name: "Sharma Wedding", blockCode: null, company: null,
           organiser: { name: "Planner Joshi", phone: "91234 56789", email: "planner@example.com" } },
  rows: GROUP.rooms.map((r) => row(r, r.reservationId === "b")),
};

const STAY = {
  id: "b", hotelId: "5EL", reference: "FH-b", guest: "Guest 2 · Sharma Wedding", roomNumber: "",
  roomType: "Deluxe", source: null, ratePlan: "EP", arrival: "2026-08-25", departure: "2026-08-27",
  nights: 2, adults: 2, children: 0, status: "due-in", isDayUse: false, isComplimentary: false,
  rackTariff: 3000, offeredTariff: 3000, group: { id: "grp-1", name: "Sharma Wedding", rooms: 4 },
  isVip: false, isSingleLady: false, businessSource: null, marketSegment: null, salesPerson: null,
};

const sent: Array<{ method: string; path: string; body: unknown }> = [];

beforeEach(() => {
  startSignedIn();
  sent.length = 0;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : {} });
      return (path.endsWith("/rooming-list") ? { ok: true, changed: 1 } : { ok: true }) as never;
    }
    if (path.endsWith("/rooming-list")) return LIST as never;
    if (path.endsWith("/groups/grp-1")) return GROUP as never;
    if (path.endsWith("/stays/b")) return STAY as never;
    if (path.includes("/express-check-in")) return { express: false, awaitingName: true } as never;
    if (path.endsWith("/online-checkin")) return { waiting: [], requests: [], rooms: [], idPhotos: null } as never;
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/h/5EL/groups/grp-1"]}>
        <Routes><Route path="/h/:code/groups/:id" element={<GroupPanelPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("the one group page", () => {
  it("shows an unnamed room as Guest 2 · the group, and saves a typed name through the rooming list", async () => {
    open();
    const box = await screen.findByLabelText("Guest name, FH-b");
    expect((box as HTMLInputElement).value).toBe("");
    expect(box.getAttribute("placeholder")).toBe("Guest 2 · Sharma Wedding");
    expect(screen.getByText(/Organiser Planner Joshi, 91234 56789, planner@example.com/)).toBeTruthy();

    fireEvent.change(box, { target: { value: "Meera Joshi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save names" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ method: "PUT", path: "/api/hotels/5EL/groups/grp-1/rooming-list",
      body: { rows: [{ reservationId: "b", guestName: "Meera Joshi", phone: "" }] } });
  });

  it("checks ticked rooms in one after the other, asking the unnamed room's name first", async () => {
    open();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Check in Guest 2 · Sharma Wedding" }));
    fireEvent.click(screen.getByRole("button", { name: "Check in 1" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Room 1 of 1/)).toBeTruthy();
    await within(dialog).findByLabelText(/Guest's name/);
    expect(dialog.querySelector("[data-checkin-blocked]")?.textContent).toBe("Type the guest's name.");
  });

  it("checks out every settled room in house, and lists the one that owes", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Check out all" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/1 room checks out: 201\./)).toBeTruthy();
    expect(within(dialog).getByText(/Ravi Iyer, room 202/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /Check out 1/ }));
    await waitFor(() => expect(sent.map((s) => s.path)).toEqual(["/api/hotels/5EL/stays/c/check-out"]));
  });
});
