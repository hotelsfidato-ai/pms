import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import * as lists from "@/modules/front-desk/data/lists";
import { useSession } from "@/lib/session";
import { useUi } from "@/lib/ui";
import { startSignedIn } from "@/test/app";
import { registered, problems, addressOf } from "@/components/app/settingsConsole";
import { ReadyReasons } from "@/modules/front-desk";
import { GuestIdFields, noGuestId } from "@/modules/guests";
import FrontDeskPage from "@/modules/front-desk/settings/FrontDeskPage";
import { HolidaysPage, IdTypesPage } from "@/modules/front-desk/settings/ListPages";
import type { DeskRules } from "@/lib/api";

/* ══════════════════════════════════════════════════════════════════
   PHASE 5 OF THE SETTINGS PLAN (the owner's D27-260)
   The front desk's pages in the console, the ready reasons, the IDs a
   hotel does not take, and the Front desk page's switches.
   ══════════════════════════════════════════════════════════════════ */

const RULES = {
  defaultPaymentMethod: "Cash", deskMayOverbook: true, advanceBeforeCheckIn: "none",
  weekendDays: [0, 6], defaultIdType: null, defaultNationality: "IN", defaultTitle: null,
  defaultGuarantee: "confirmed", defaultBillTo: "guest", requiredBookingFields: [],
  hkDirtyAfterMove: true, hkDirtyAfterUnblock: true, hkStayoverDirtyAtAudit: false,
  idTypesOff: ["voter"], statusColours: null, posRoundOff: "manual",
  kpiDayUseHalf: false, kpiCompAsSold: true, holidays: [],
} as DeskRules;

const wrap = (node: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
};

beforeEach(() => {
  startSignedIn();
  useUi.setState({ hotelId: "AGR" });
  useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h, deskRules: RULES })) }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the front desk's pages in the Settings console", () => {
  it("takes over front-desk/front-desk and adds the six lists, as the contract asks", () => {
    const mine = registered().filter((p) => p.group === "front-desk" || p.group === "lists")
      .filter((p) => !p.standIn).map(addressOf);
    expect(mine).toEqual(expect.arrayContaining([
      "/settings/front-desk/front-desk", "/settings/lists/market-segments",
      "/settings/lists/reservation-types", "/settings/lists/reasons", "/settings/lists/holidays",
      "/settings/lists/id-types", "/settings/lists/vip",
    ]));
    expect(problems(registered())).toEqual([]);
  });
});

describe("the ready reasons", () => {
  it("offers the hotel's reasons that are On, and a tap fills the box", async () => {
    vi.spyOn(lists, "listOf").mockResolvedValue([
      { id: "1", label: "Guest changed plans", colour: null, sort: 10, active: true },
      { id: "2", label: "Old reason", colour: null, sort: 20, active: false },
    ]);
    const pick = vi.fn();
    wrap(<ReadyReasons kind="reason_cancel" onPick={pick} />);
    fireEvent.click(await screen.findByRole("button", { name: "Guest changed plans" }));
    expect(pick).toHaveBeenCalledWith("Guest changed plans");
    expect(screen.queryByRole("button", { name: "Old reason" })).toBeNull();
  });
});

describe("the IDs a hotel does not take", () => {
  it("leaves them off the desk's ID choice", () => {
    wrap(<GuestIdFields value={noGuestId("IN")} onChange={() => {}} today="2026-08-25" />);
    const options = [...(screen.getByLabelText("Document") as HTMLSelectElement).options].map((o) => o.text);
    expect(options).toContain("Aadhaar");
    expect(options).not.toContain("Voter ID");
  });

  /* K-7 (the owner's D14-30): never an Aadhaar by photo or scan. */
  it("offers no Aadhaar by photo, and says where to go instead", () => {
    const photo = { on: true, off: null, kept: false, boxes: <div /> };
    /* D18-2: off (as at release 44), an Aadhaar may still be the photo's document. */
    wrap(<GuestIdFields value={{ ...noGuestId("IN"), way: "photo" }} onChange={() => {}} today="2026-08-25" photo={photo} />);
    expect([...(screen.getByLabelText("Document") as HTMLSelectElement).options].map((o) => o.text))
      .toEqual(["Not recorded", "Passport", "Aadhaar", "Driving licence", "Other"]);
    cleanup();
    useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...RULES, newGuestIdRules: true } })) }));
    wrap(<GuestIdFields value={{ ...noGuestId("IN"), way: "photo" }} onChange={() => {}} today="2026-08-25" photo={photo} />);
    const options = [...(screen.getByLabelText("Document") as HTMLSelectElement).options].map((o) => o.text);
    expect(options).toEqual(["Not recorded", "Passport", "Driving licence", "Other"]);
    cleanup();
    wrap(<GuestIdFields value={{ ...noGuestId("IN"), way: "photo", idType: "aadhaar" }} onChange={() => {}}
      today="2026-08-25" photo={photo} />);
    expect(screen.getByText(/^An Aadhaar is not kept as a photo: verify it with the Aadhaar QR or type its number/))
      .toBeTruthy();
  });

  /* K-8 (the owner's D14-30): Aadhaar is never the only choice. */
  it("keeps the last of passport, driving licence and voter ID on, and says why", async () => {
    useSession.setState((s) => ({
      hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...RULES, idTypesOff: ["voter", "driving_licence"] } })),
    }));
    wrap(<IdTypesPage />);
    expect((screen.getByLabelText("Passport on") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Aadhaar on") as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText("Voter ID on") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText(/^Stays on: a guest is always offered a passport/)).toBeTruthy();
  });
});

describe("the Front desk page", () => {
  it("saves a switch as the hotel's setting", async () => {
    const save = vi.spyOn(lists, "saveDeskSettings").mockResolvedValue({ ok: true });
    wrap(<FrontDeskPage />);
    fireEvent.click(screen.getByRole("switch", { name: /A complimentary room counts as sold/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("AGR", { kpiCompAsSold: false }));
  });

  /* D7-1 (301): off unless the hotel switches it on - absent is off. */
  it("Day use bookings starts off, and switching it on saves dayUseOn", async () => {
    const save = vi.spyOn(lists, "saveDeskSettings").mockResolvedValue({ ok: true });
    wrap(<FrontDeskPage />);
    const day = screen.getByRole("switch", { name: /Day use bookings/ });
    expect(day.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(day);
    await waitFor(() => expect(save).toHaveBeenCalledWith("AGR", { dayUseOn: true }));
  });
});

/* D22D-7, D22D-6 (347): the walk-in list, and Waiting bookings' three switches. */
describe("Required on a booking and a walk-in, and Waiting bookings", () => {
  it("the name and the source are ticked and locked; the walk-in list saves on its own", async () => {
    useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h,
      deskRules: { ...RULES, requiredBookingFields: ["phone"], requiredWalkInFields: [] } })) }));
    const saved = vi.spyOn(lists, "saveDeskSettings").mockResolvedValue({ ok: true });
    wrap(<FrontDeskPage />);
    for (const box of screen.getAllByRole("checkbox", { name: "Guest's name" })) {
      expect((box as HTMLInputElement).checked && (box as HTMLInputElement).disabled).toBe(true);
    }
    const walkInPhone = screen.getAllByRole("checkbox", { name: "Phone" })[1] as HTMLInputElement;
    expect(walkInPhone.checked).toBe(false);
    fireEvent.click(walkInPhone);
    await waitFor(() => expect(saved).toHaveBeenCalledWith("AGR", { requiredWalkInFields: ["phone"] }));
  });

  it("the three hold switches start off, and the two automatic ones wait for the first", async () => {
    const saved = vi.spyOn(lists, "saveDeskSettings").mockResolvedValue({ ok: true });
    wrap(<FrontDeskPage />);
    const first = screen.getByRole("switch", { name: /Release dates on Waiting bookings/ });
    const auto = screen.getByRole("switch", { name: /Cancel a Waiting booking by itself/ });
    const remind = screen.getByRole("switch", { name: /Email the guest the days before/ });
    expect([first, auto, remind].map((s) => s.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
    expect((auto as HTMLButtonElement).disabled && (remind as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(first);
    await waitFor(() => expect(saved).toHaveBeenCalledWith("AGR", { holdsReleaseOn: true }));
  });
});

describe("a holiday's uplift (D14-30 RM-1)", () => {
  it("is typed on Add, blank is none, and changed in place", async () => {
    vi.spyOn(lists, "holidaysOf").mockResolvedValue([
      { id: "h1", day: "2026-11-08", name: "Diwali", colour: null, upliftPct: null },
    ]);
    const add = vi.spyOn(lists, "addHoliday").mockResolvedValue({ ok: true, id: "h2" });
    const set = vi.spyOn(lists, "setHolidayUplift").mockResolvedValue({ ok: true });
    wrap(<HolidaysPage />);
    const diwali = await screen.findByLabelText("Diwali uplift %") as HTMLInputElement;
    expect(diwali.value).toBe("");
    fireEvent.change(diwali, { target: { value: "20" } });
    fireEvent.blur(diwali);
    await waitFor(() => expect(set).toHaveBeenCalledWith("AGR", "h1", 20));
    /* Refused: the box goes back to what is saved (blank). */
    set.mockResolvedValueOnce({ ok: false, reason: "An uplift is a % from 0.01 to 100, or blank for none." });
    fireEvent.change(diwali, { target: { value: "0" } });
    fireEvent.blur(diwali);
    await waitFor(() => expect(diwali.value).toBe(""));

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-12-25" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Christmas" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0]![1]).toMatchObject({ day: "2026-12-25", name: "Christmas", upliftPct: null });
  });
});
