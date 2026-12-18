import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import * as operations from "@/modules/front-desk/data/operations";
import { newGuestIdRulesOn, startSignedIn } from "@/test/app";
import { CheckInFlow } from "@/modules/front-desk/flows/CheckInFlow";
import { guestIdState, noGuestId } from "@/modules/guests";
import { idAtCheckInProblem } from "../../../api/src/validate.ts";
import type { Stay } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   AN ID BY PHOTO OR SCAN, OR THE NUMBER (lane V, the owner, 2 December)

   "For the ID there needs to be the option to upload each photo or scan -
   not take the number." The check-in's ID offers the two ways for an
   Indian guest - "Photo or scan" first where the hotel keeps ID photos -
   and the booker's photo or scan kept on the stay stands in for the
   number. A foreign guest's numbers are still typed (Form C, Form III),
   their scan beside them. Where the hotel keeps none, the photo way says
   why and the number is asked. The server's half, and the same rule held
   in step, is api/test/idScanCheckIn.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const STAY = {
  id: "stay-1", hotelId: "5EL", reference: "FH-2612-0001", guest: "Asha Rao",
  roomNumber: "204", roomType: "Superior", ratePlan: "CP", arrival: "2026-12-02",
  departure: "2026-12-03", nights: 1, adults: 2, children: 0, status: "due-in",
  nationality: "IN",
} as unknown as Stay;
const OFF = "ID photos are off for this hotel: its password, or the photo store, is not in the server's settings.";

let sent: Parameters<typeof operations.checkIn>[2] | null = null;

function arrive(stay: Stay, idPhotos: { on: boolean; off: string | null }, kept = false) {
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string) =>
    (url.endsWith("/online-checkin") ? { waiting: [], requests: [], rooms: [], idPhotos: { ...idPhotos, keeper: false } } : []) as never);
  vi.spyOn(operations, "expressCheckIn").mockResolvedValue({ express: false, idPhoto: kept });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/h/5EL/arrivals"]}>
        <Routes><Route path="/h/:code/arrivals" element={
          <CheckInFlow hotelId="5EL" stay={stay} businessDate="2026-12-02" />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const go = () => screen.getAllByRole("button", { name: /Check in/ }).at(-1) as HTMLButtonElement;
const blockedSays = () => document.querySelector("[data-checkin-blocked]")?.textContent ?? "";
const opened = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Check in/ }));
  await screen.findByText("Room 204");
};

beforeEach(() => {
  startSignedIn();
  /* The hotel's new guest ID rules on (D18-2): K-7 is held to here. */
  newGuestIdRulesOn();
  sent = null;
  vi.spyOn(operations, "checkInAllowed").mockResolvedValue({ allowed: true });
  vi.spyOn(operations, "earlyArrival").mockResolvedValue({
    isEarly: false, checkInTime: "14:00", checkOutTime: "11:00", charge: null, lateCharge: null, mayWaive: false,
  } as never);
  vi.spyOn(operations, "assignableRooms").mockResolvedValue([
    { number: "204", type: "Superior", status: "clean", housekeeping: "clean", allowed: true },
  ] as never);
  vi.spyOn(operations, "checkIn").mockImplementation(async (_h, _s, input) => {
    sent = input;
    return { ok: true, data: STAY };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("an Indian guest's ID, where the hotel keeps ID photos", () => {
  it("offers Photo or scan first - no number box - with each guest's ID boxes, and holds Check in for the booker's", async () => {
    arrive(STAY, { on: true, off: null });
    await opened();
    await screen.findByRole("tab", { name: "Photo or scan" });
    expect(screen.getByRole("tab", { name: "Photo or scan" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByLabelText(/^Number/), "the number is not asked").toBeNull();
    expect(screen.getByLabelText("Front of the ID")).toBeTruthy();
    expect(screen.getByLabelText("Whose ID is this?"), "each guest's, the booker first").toBeTruthy();
    expect(go().disabled).toBe(true);
    expect(blockedSays()).toBe(idAtCheckInProblem({
      idType: "", idNumber: "", skipReason: "", nationality: "IN", photoKept: false, photoOffered: true,
    }));

    /* The other way: the number, as before. */
    fireEvent.click(screen.getByRole("tab", { name: "Type the number" }));
    expect(screen.getByLabelText(/^Number/)).toBeTruthy();
    expect(screen.queryByLabelText("Front of the ID")).toBeNull();
  });

  it("checks in with the document's type alone once the booker's photo or scan is kept", async () => {
    arrive(STAY, { on: true, off: null }, true);
    await opened();
    await waitFor(() => expect(blockedSays()).toBe("Choose which document the photo or scan is."));
    /* K-7 (the owner's D14-30): never an Aadhaar by photo or scan. */
    expect([...(screen.getByLabelText("Document") as HTMLSelectElement).options].map((o) => o.value))
      .not.toContain("aadhaar");
    fireEvent.change(screen.getByLabelText("Document"), { target: { value: "driving_licence" } });
    await waitFor(() => expect(go().disabled).toBe(false));
    expect(screen.queryByLabelText(/Reason for skipping/), "nothing is skipped").toBeNull();
    fireEvent.click(go());
    await waitFor(() => expect(sent).not.toBeNull());
    expect(sent!.identity).toEqual({ nationality: "IN", idType: "driving_licence" });
  });
});

describe("a foreign guest's ID", () => {
  it("keeps the numbers typed, with their scan beside them, and no choice of way", async () => {
    arrive({ ...STAY, nationality: "GB" } as Stay, { on: true, off: null }, true);
    await opened();
    await screen.findByLabelText("Front of the ID");
    expect(document.querySelector("[data-id-way]")).toBeNull();
    expect(screen.getByLabelText(/^Number/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Document"), { target: { value: "passport" } });
    expect(go().disabled, "a scan is no passport number").toBe(true);
    expect(blockedSays()).toMatch(/A foreign guest's passport number is typed for Form C; a scan does not replace it/);
  });
});

describe("a hotel that keeps no ID photos", () => {
  it("says why under Photo or scan, and asks the number as before", async () => {
    arrive(STAY, { on: false, off: OFF });
    await opened();
    const photo = await screen.findByRole("tab", { name: "Photo or scan" });
    expect(screen.getByRole("tab", { name: "Type the number" }).getAttribute("aria-selected"), "the number first").toBe("true");
    fireEvent.click(photo);
    expect(screen.getByText(`${OFF} Type the number instead.`)).toBeTruthy();
    expect(screen.getByLabelText(/^Number/)).toBeTruthy();
    expect(screen.queryByLabelText("Front of the ID")).toBeNull();
  });
});

describe("the one rule", () => {
  it("is the server's: the screen's verdict is validate.ts's, for every way in", () => {
    for (const nationality of ["IN", "GB"]) {
      for (const idType of ["", "aadhaar"]) {
        for (const idNumber of ["", "234123412346"]) {
          for (const idSkipReason of ["", "Scanner offline"]) {
            for (const kept of [false, true]) {
              const id = { ...noGuestId(nationality), idType, idNumber, idSkipReason };
              const rule = idAtCheckInProblem({
                idType, idNumber, skipReason: idSkipReason, nationality, photoKept: kept, photoOffered: true,
              });
              const screenSays = guestIdState(id, "2026-12-02", { on: true, kept }).blocked;
              if (rule) expect(screenSays, JSON.stringify({ nationality, idType, idNumber, idSkipReason, kept })).toBe(rule);
              /* Allowed by the rule: anything still held is Form III's or the number's own. */
              else expect(screenSays === null || !/Record the ID|photo or scan/.test(screenSays)).toBe(true);
            }
          }
        }
      }
    }
  });
});
