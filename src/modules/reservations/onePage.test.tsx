import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { ApiError } from "@/lib/api";
import { newGuestIdRulesOn, startSignedIn } from "@/test/app";
import { useSession } from "@/lib/session";
import BookingPage from "@/modules/reservations/pages/BookingPage";

/* ══════════════════════════════════════════════════════════════════
   ONE PAGE, THREE BUTTONS (D27-158, D27-163) - what the buttons SEND

   Every door is an existing one and its rules are the server's; here, what
   the page asks of them and in what order (root MEMORY 329):
     - Check in now is greyed with its reason until it can go - the arrival
       is today, one room, a clean room picked (the speed lane's finding 6),
       the ID recorded or its skip explained
     - Check in now is the booking, then front desk's check-in with the ID;
       a check-in refused leaves the booking standing, its room kept
     - an advance goes to the bill held as the guest's credit (D27-4)
     - a section switched off in Settings is not drawn
     - a walk-in opens on its room, today and the Walk-in source
   ══════════════════════════════════════════════════════════════════ */

const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
/** Every read the page asked for, by path. */
const asked: string[] = [];
let modules: Record<string, boolean> = {};
let refuseCheckIn = false;
/** The tax card has no rule for the rate: the booking's total is not known. */
let noTaxRule = false;
/** The booked stay as the server reads it back, for the Booked card (UXF-09). */
let fullStay: Record<string, unknown> | null = null;
/** The hotel keeps ID photos (lane V): the desk's screen says so. */
let keepsIdPhotos = false;

beforeEach(() => {
  startSignedIn();
  calls.length = 0;
  asked.length = 0;
  modules = {};
  refuseCheckIn = false;
  noTaxRule = false;
  fullStay = null;
  keepsIdPhotos = false;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : {} });
      if (path.endsWith("/bookings")) {
        return {
          ok: true, groupId: null, rooms: 1, guest: "Anna Smith", status: "confirmed",
          bookings: [{ id: "r-1", reference: "FH-5EL-2608-0002", roomType: "Deluxe", rate: 3000 }],
          nightly: 3000,
        } as never;
      }
      if (path.endsWith("/check-in") && refuseCheckIn) {
        throw new ApiError(409, "That room has not been cleaned yet.");
      }
      if (path.endsWith("/assign")) {
        return { ok: true, room: "101", guest: "Anna Smith", typeChanged: false, typeName: "Deluxe" } as never;
      }
      return { ok: true } as never;
    }
    asked.push(path);
    if (path.endsWith("/online-checkin") && keepsIdPhotos) {
      return { waiting: [], requests: [], rooms: [], idPhotos: { on: true, off: null, keeper: false } } as never;
    }
    /* What the server says before anybody's first cash of the day (D27-200). */
    if (path.endsWith("/cashier-shift")) {
      return { businessDate: "2026-08-25", shift: null, waiting: 0, colleagues: [], previous: null } as never;
    }
    if (path.includes("/leads/tok-good/booking")) {
      return { name: "Meera Joshi", phone: "9812345678", bookingSourceId: "src-1",
               campaign: "Diwali 2026", channel: "Meta Ads" } as never;
    }
    if (path.includes("/leads/tok-gone/booking")) {
      throw new ApiError(404, "This lead has expired or was erased. Book it by hand.");
    }
    if (path.includes("/booking-sources")) {
      return [
        { id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
        { id: "src-w", name: "Walk-in", kind: "walk_in", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
      ] as never;
    }
    if (path.includes("/inventory")) {
      return { from: "2026-08-25", to: "2026-08-26", restrictions: [],
               cells: [{ roomTypeId: "rt-1", roomType: "Deluxe", date: "2026-08-25",
                         sellable: 5, occupied: 0, sold: 0, available: 5 }] } as never;
    }
    /* A company picked asks its contract's price (D27-184); none here, so the
       calendar's, as the route answers. */
    if (path.includes("/contract-price")) {
      return { roomType: "Deluxe", total: 3000, unpriced: null, contract: null, note: null,
               nights: [{ night: "2026-08-25", total: 3000, unpriced: null }] } as never;
    }
    if (path.includes("/tariff")) {
      return { roomType: "Deluxe", total: 3000, unpriced: null,
               nights: [{ night: "2026-08-25", total: 3000, unpriced: null }] } as never;
    }
    if (path.includes("/tax/room/rate")) return { kind: "room", rate: noTaxRule ? null : 5, scheme: "gst" } as never;
    if (path.endsWith("/rooms")) {
      return [
        { number: "101", type: "Deluxe", floor: 1, status: "clean", maxOccupancy: 3, rackRate: 3000 },
        { number: "102", type: "Deluxe", floor: 1, status: "dirty", maxOccupancy: 3, rackRate: 3000 },
      ] as never;
    }
    if (path.endsWith("/modules")) {
      return { modules: Object.entries(modules).map(([module, enabled]) => ({ module, enabled })) } as never;
    }
    if (path.includes("/early-arrival")) {
      return { isEarly: false, checkInTime: "12:00", checkOutTime: "11:00", charge: null,
               lateCharge: null, mayWaive: false } as never;
    }
    if (path.includes("/tax/room/before-gst")) {
      const gross = Number(new URL(path, "http://x").searchParams.get("gross"));
      return (gross === 4000 ? { ok: true, pre: 3809.52, rate: 5, total: 4000 }
        : gross === 3000 ? { ok: true, pre: 2857.14, rate: 5, total: 3000 }
        : gross === 502 ? { ok: true, pre: 478.09, rate: 5, total: 501.99 }
        : { ok: false, reason: "An inclusive rate between ₹7,875 and ₹8,850 can't be split under the GST slab: type ₹7,875 or less, or more than ₹8,850." }) as never;
    }
    /* The accounts report keys a row by a slug of its name, and two names can
       share one: the demo had "Walk-In" and "Walk-in", both `walk-in`. */
    if (path.endsWith("/companies")) {
      return [
        { id: "walk-in", name: "Walk-In", kind: "Corporate", bookings: 117, roomNights: 0, revenue: 0, openBalance: 0, commissionPct: null },
        { id: "walk-in", name: "Walk-in", kind: "Corporate", bookings: 18, roomNights: 0, revenue: 0, openBalance: 0, commissionPct: null },
      ] as never;
    }
    if (path.endsWith("/billing-companies")) {
      return [{ id: "co-1", name: "Tata Motors", gstin: "27AAACT2727Q1ZW" }] as never;
    }
    if (path.endsWith("/stays/r-1/postings")) return [] as never;
    if (path.includes("/guest-messages")) {
      return { messages: [], connected: false, notConnected: "Sending is not switched on." } as never;
    }
    if (path.endsWith("/stays/r-1")) return (fullStay ?? { id: "r-1", guest: "Kavya Rao", roomNumber: "101" }) as never;
    if (path.includes("/stays/r-1")) return null as never;
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = (entry = "/") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}><BookingPage /></MemoryRouter>
    </QueryClientProvider>,
  );
};
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value } });
const pick = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { selector: "select" }), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const reasons = () => document.querySelector("[data-booking-reasons]")?.textContent ?? "";

describe("the reason under the buttons (2 December)", () => {
  it("counts the things to fix and names the first; one left, just its words", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    await waitFor(() => expect(reasons()).toMatch(/^\d+ things to fix · Type the guest's name\.$/));
    type(/^Full name/, "Anna Smith");
    await waitFor(() => expect(reasons()).toBe("Choose the booking source."));
  });
});

describe("Check in now", () => {
  it("is greyed with its reason until it can go: today, a clean room, the ID", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));

    expect(button("Check in now").disabled).toBe(true);
    expect(reasons()).toContain("Check in now: Pick a room.");
    /* One Save (UXF-08): "Save and assign room" did the same; Save booking
       names the room it gives. */
    expect(screen.queryByRole("button", { name: "Save and assign room" })).toBeNull();

    pick(/^Room$/, "102");
    await waitFor(() => expect(reasons()).toContain("Room 102: Not cleaned yet."));
    expect(button("Save booking and give room 102").disabled).toBe(false);

    pick(/^Room$/, "101");
    await waitFor(() => expect(reasons()).toContain("Record the ID document"));
    expect(button("Check in now").disabled).toBe(true);

    pick(/^Document/, "aadhaar");
    type(/^Number/, "12ab");
    expect(reasons()).toMatch(/12 digits/);
    type(/^Number/, "234567890124");
    await waitFor(() => expect(button("Check in now").disabled).toBe(false));

    /* Not today: the document is taken at check-in, and the button says so. */
    type(/^Arrival/, "2026-09-01");
    await waitFor(() => expect(reasons()).toContain("Check in now: Check in now is for an arrival today."));
    expect(button("Check in now").disabled).toBe(true);
  });

  it("books, then checks in through front desk's door with the ID; refused, the booking stands and its room is kept", async () => {
    refuseCheckIn = true;
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    pick(/^Room$/, "101");
    await waitFor(() => expect(reasons()).toContain("Record the ID document"));
    type(/^Reason for skipping/, "Scanner offline");
    await waitFor(() => expect(button("Check in now").disabled).toBe(false));
    fireEvent.click(button("Check in now"));

    await screen.findByText(/Not checked in: That room has not been cleaned yet\./);
    expect(calls.map((c) => c.path.split("/").slice(-1)[0])).toEqual(["bookings", "check-in", "assign"]);
    expect(calls[1]!.path).toContain("/stays/r-1/check-in");
    expect(calls[1]!.body).toMatchObject({
      roomNumber: "101", adults: 2, children: 0, ratePlan: "EP", businessDate: "2026-08-25",
      identity: { nationality: "IN" }, idSkipReason: "Scanner offline",
    });
    expect(calls[2]!.body).toEqual({ roomNumber: "101" });
  });
});

describe("the advance", () => {
  /* THE OWNER'S D27-328 (3): Check in now ran before the advance was taken,
     so with "Advance before check-in" on the check-in was refused and the
     booking left due in with the money paid. The advance goes first. */
  it("is taken before Check in now checks the guest in", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    pick(/^Room$/, "101");
    await waitFor(() => expect(reasons()).toContain("Record the ID document"));
    type(/^Reason for skipping/, "Scanner offline");
    type(/^Amount/, "3150");
    pick(/^Paid by/, "UPI");
    await waitFor(() => expect(button("Check in now").disabled).toBe(false));
    fireEvent.click(button("Check in now"));

    /* ₹3,150 is the booking's whole total (₹3,000 + 5% GST): paid in full. */
    await screen.findByText(/Paid in full: ₹3,150.00/);
    expect(calls.map((c) => c.path.split("/").slice(-1)[0])).toEqual(["bookings", "payments", "check-in"]);
    expect(calls[1]!.body).toMatchObject({ method: "UPI", amount: 3150, heldAsCredit: true });
  });

  it("goes to the bill after the booking, held as the guest's credit", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    type(/^Amount/, "2000");
    pick(/^Paid by/, "UPI");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));

    await screen.findByText(/Advance of ₹2,000.00 taken/);
    /* D27-266: hidden while the hotel's "Online check-in" switch is off, as it is by default. */
    expect(screen.queryByRole("button", { name: /Send check-in link/ })).toBeNull();
    const paid = calls.find((c) => c.path.endsWith("/stays/r-1/payments"));
    expect(paid?.body).toMatchObject({ method: "UPI", amount: 2000, heldAsCredit: true });
  });

  it("View voucher on the Booked card opens the voucher PDF in a new tab, and sends nothing (D27-187)", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      { ok: true, blob: async () => new Blob(["%PDF-"], { type: "application/pdf" }) } as Response);
    URL.createObjectURL = vi.fn(() => "blob:voucher");
    /* The voucher's link is freed 60 s later (api.ts): this environment has no
       revokeObjectURL, and left alone it threw in whatever test ran then. */
    URL.revokeObjectURL = vi.fn();
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));

    fireEvent.click(await screen.findByRole("button", { name: /View voucher/ }));
    await waitFor(() => expect(tab.location.href).toBe("blob:voucher"));
    expect(String(fetched.mock.calls[0]![0])).toMatch(/\/api\/hotels\/5EL\/stays\/r-1\/voucher\.pdf$/);
    expect(calls.filter((c) => c.path.endsWith("/confirmation"))).toEqual([]);
  });

  /* D27-200: the hold of D27-193 went. A receptionist's drawer opens by itself
     on the first cash, so a cash advance with no drawer open is simply taken. */
  it("in cash with no drawer open, is taken and reaches the bill", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    type(/^Amount/, "2000");
    /* The summary has taken the advance in: the page has settled. It neither
       asks whether a drawer is open nor holds the buttons when none is. */
    await screen.findByText("- ₹2,000.00");
    await new Promise((r) => setTimeout(r, 50));
    expect(asked.filter((path) => path.endsWith("/cashier-shift"))).toEqual([]);
    expect(document.body.textContent).not.toContain("Cash goes into your open drawer");
    expect(button("Save booking").disabled).toBe(false);
    fireEvent.click(button("Save booking"));

    await screen.findByText(/Advance of ₹2,000.00 taken/);
    expect(screen.queryByText(/Advance not taken/)).toBeNull();
    const paid = calls.find((c) => c.path.endsWith("/stays/r-1/payments"));
    expect(paid?.body).toMatchObject({ method: "Cash", amount: 2000, heldAsCredit: true });
  });

  /* THE OWNER, 2 DECEMBER: Advance or Full payment, and one payment in
     several ways (Cash ₹500 + UPI ₹500). */
  it("Full payment fills the booking's total, tax in, and the Booked card says Paid in full", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await screen.findByText("₹3,150.00");
    fireEvent.click(screen.getByRole("tab", { name: "Full payment" }));
    expect((screen.getByLabelText("Amount", { selector: "input" }) as HTMLInputElement).value).toBe("3150");
    expect(document.querySelector("[data-full-payment]")!.textContent).toContain("₹3,150.00");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await screen.findByText(/Paid in full: ₹3,150.00, held as the guest's credit/);
  });

  it("Full payment fills in nothing when the total is not known, and says why", async () => {
    noTaxRule = true;
    open();
    await screen.findByRole("heading", { name: "Guest" });
    await screen.findByText(/The tax card has no rule for this rate/);
    fireEvent.click(screen.getByRole("tab", { name: "Full payment" }));
    expect((screen.getByLabelText("Amount", { selector: "input" }) as HTMLInputElement).value).toBe("");
    expect(document.querySelector("[data-full-payment]")!.textContent).toContain("total is not known yet");
  });

  it("takes one payment in two ways: the lines add up, are sent together, and the card names both", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await screen.findByText("₹3,150.00");
    fireEvent.click(screen.getByRole("tab", { name: "Full payment" }));
    type("Amount", "2000");
    fireEvent.click(screen.getByRole("button", { name: /Another way of paying/ }));
    /* The rest of the total is offered on the new line, in the next way. */
    expect((screen.getByLabelText("Amount 2", { selector: "input" }) as HTMLInputElement).value).toBe("1150");
    pick(/^Method 2/, "UPI");
    expect(document.querySelector("[data-ways-total]")!.textContent)
      .toBe("₹3,150.00 in all: Cash ₹2,000.00, UPI ₹1,150.00");
    /* The same way twice is refused, and Save says why. */
    pick(/^Method 2/, "Cash");
    expect(document.querySelector("[data-ways-total]")!.textContent).toContain("Each way of paying once");
    await waitFor(() => expect(button("Save booking").disabled).toBe(true));
    pick(/^Method 2/, "UPI");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));

    await screen.findByText(/Paid in full: ₹3,150.00 \(Cash ₹2,000.00, UPI ₹1,150.00\)/);
    const paid = calls.find((c) => c.path.endsWith("/stays/r-1/payments"));
    expect(paid?.body).toEqual({
      amount: 3150, businessDate: "2026-08-25", heldAsCredit: true,
      lines: [{ method: "Cash", amount: 2000 }, { method: "UPI", amount: 1150 }],
    });
  });

  it("says an advance's balance from the booking's total", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await screen.findByText("₹3,150.00");
    type("Amount", "1000");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await screen.findByText(/Advance of ₹1,000.00 taken, held as the guest's credit\. Balance ₹2,150.00\./);
  });
});

describe("the Settings switches", () => {
  it("draw no section that is switched off, and the rest as they are", async () => {
    modules = { booking_notes: false, booking_company: true };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    const folds = () => [...document.querySelectorAll("summary")].map((s) => s.textContent);
    await waitFor(() => expect(folds()).not.toContain("Notes"));
    /* GST folded into Company and Extras left the page (D27-187, D27-193). */
    /* D27-347: the special request, a box of its own, never switched off.
       292: the Company section went into Payment, as Bill to company. */
    expect(folds()).toEqual(["More about the guest", "Booking details", "Special request"]);
  });

  it("show a company's GSTIN under the company picked, and call the tax GST", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    fireEvent.click(screen.getByRole("tab", { name: "Bill to company" }));
    /* A searchable picker since PAT-05 (D27-400): typed, then Enter. */
    fireEvent.click(screen.getByLabelText(/^Company/, { selector: "button" }));
    await screen.findByRole("option", { name: /^Tata Motors/ });
    const search = screen.getByRole("combobox", { name: "Search companies" });
    fireEvent.change(search, { target: { value: "tata" } });
    fireEvent.keyDown(search, { key: "Enter" });
    const gstin = await screen.findByText("27AAACT2727Q1ZW");
    expect(gstin.closest("[data-gstin]")).toBeTruthy();
    expect(screen.getByText("GST", { selector: "dt" })).toBeTruthy();
  });
});

describe("Bill to company, three ways (292, the owner 3 December)", () => {
  it("sits on the payment row: the company, then what it pays, and the booking sends both", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    const row = () => screen.getAllByRole("tab").map((t) => t.textContent)
      .filter((t) => ["Advance", "Full payment", "Bill to company"].includes(t ?? ""));
    expect(row()).toEqual(["Advance", "Full payment", "Bill to company"]);
    fireEvent.click(screen.getByRole("tab", { name: "Bill to company" }));
    await waitFor(() => expect(reasons()).toBe("2 things to fix · Choose the company."));
    fireEvent.click(screen.getByLabelText(/^Company/, { selector: "button" }));
    fireEvent.click(await screen.findByRole("option", { name: /^Tata Motors/ }));
    await waitFor(() => expect(reasons()).toBe("Choose what the company pays."));
    /* No way chosen for the desk; the three, in the owner's words. */
    const ways = within(document.querySelector("[data-btc-type]") as HTMLElement).getAllByRole("tab");
    expect(ways.map((t) => t.textContent)).toEqual(["Room + taxes", "Room + taxes + travel", "Entire bill"]);
    expect(ways.some((t) => t.getAttribute("aria-selected") === "true")).toBe(false);

    fireEvent.click(screen.getByRole("tab", { name: "Room + taxes" }));
    /* The guest may still pay an advance for their own bill. */
    expect(screen.getByLabelText("Guest's own advance", { selector: "input" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Entire bill" }));
    expect(screen.queryByLabelText("Guest's own advance", { selector: "input" })).toBeNull();
    expect(document.querySelector("[data-btc-words]")!.textContent).toMatch(/^One bill, the company's/);

    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/bookings"))).toBe(true));
    expect(calls.find((c) => c.path.endsWith("/bookings"))!.body).toMatchObject({ companyId: "co-1", btcType: "all" });
    expect(calls.some((c) => c.path.endsWith("/payments"))).toBe(false);
  });

  /* QB-1 (D14-30): the Balance counts the guest's own share only, never the company's part. */
  it("says no balance against the company's part after a guest's own advance", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    fireEvent.click(screen.getByRole("tab", { name: "Bill to company" }));
    fireEvent.click(screen.getByLabelText(/^Company/, { selector: "button" }));
    fireEvent.click(await screen.findByRole("option", { name: /^Tata Motors/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Room + taxes" }));
    type("Guest's own advance", "1000");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    const said = await screen.findByText(/Advance of ₹1,000.00 taken, held as the guest's credit\./);
    expect(said.textContent).not.toContain("Balance");
  });

  it("is not offered where the hotel's Company section is off", async () => {
    modules = { booking_company: false };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    await waitFor(() => expect(screen.queryByRole("tab", { name: "Bill to company" })).toBeNull());
    expect(screen.getByRole("tab", { name: "Full payment" })).toBeTruthy();
  });
});

/* D8-2: Group booking, only where the hotel turned Group bookings on. */
describe("a group booking", () => {
  it("is not offered while the switch is off, nor when the switches cannot be read", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    await waitFor(() => expect(asked.some((p) => p.endsWith("/modules"))).toBe(true));
    expect(screen.queryByRole("switch", { name: /Group booking/ })).toBeNull();
  });

  it("sends the rooms unnamed, the organiser and Host pays all, with no advance", async () => {
    modules = { group_bookings: true };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    fireEvent.click(await screen.findByRole("switch", { name: /Group booking/ }));
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    await waitFor(() => expect(reasons()).toBe("A group booking is two rooms or more."));
    type(/^Rooms/, "16");
    type(/^Group name/, "Sharma Wedding");
    type(/^Organiser or leader/, "Rahul Sharma");
    type(/^Organiser's phone/, "91234 56789");
    /* D14-34: the organiser's email, checked as the booking's own. */
    type(/^Organiser's email/, "rahul at home");
    await waitFor(() => expect(reasons()).toMatch(/"rahul at home" is not an email address/));
    type(/^Organiser's email/, "rahul@example.com");
    fireEvent.click(within(document.querySelector("[data-group-pays]")!).getByRole("tab", { name: "Host pays all" }));
    expect(document.querySelector("[data-host-pays]")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Full payment" })).toBeNull();
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/bookings"))).toBe(true));
    const sent = calls.find((c) => c.path.endsWith("/bookings"))!.body;
    expect(sent).toMatchObject({
      unnamedRooms: true, organiserName: "Rahul Sharma", organiserPhone: "91234 56789",
      organiserEmail: "rahul@example.com", hostPays: true,
      groupName: "Sharma Wedding",
    });
    expect((sent["lines"] as { rooms: number }[])[0]!.rooms).toBe(16);
    expect(calls.some((c) => c.path.includes("/payments"))).toBe(false);
  });

  /* A hidden advance box takes no advance, as Quick booking (lane small-fixes-dec14). */
  const saveTakesNoAdvance = async () => {
    expect(screen.queryByLabelText(/^Amount/, { selector: "input" })).toBeNull();
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/bookings"))).toBe(true));
    await screen.findByText(/FH-5EL-2608-0002/);
    expect(calls.some((c) => c.path.includes("/payments"))).toBe(false);
  };

  it("takes no advance typed before Host pays all hid the box", async () => {
    modules = { group_bookings: true };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    const groupSwitch = await screen.findByRole("switch", { name: /Group booking/ });
    fireEvent.click(groupSwitch);
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    type(/^Rooms/, "2");
    fireEvent.click(within(document.querySelector("[data-group-pays]")!).getByRole("tab", { name: "Host pays all" }));
    fireEvent.click(groupSwitch);
    type(/^Amount/, "1000");
    fireEvent.click(groupSwitch);
    expect(document.querySelector("[data-host-pays]")).toBeTruthy();
    await saveTakesNoAdvance();
  });

  it("takes no advance typed before the entire bill went to the company", async () => {
    modules = { group_bookings: true };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    fireEvent.click(await screen.findByRole("switch", { name: /Group booking/ }));
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    type(/^Rooms/, "2");
    fireEvent.click(screen.getAllByRole("tab", { name: "Bill to company" })[0]!);
    fireEvent.click(screen.getByLabelText(/^Company/, { selector: "button" }));
    fireEvent.click(await screen.findByRole("option", { name: /^Tata Motors/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Entire bill" }));
    fireEvent.click(screen.getByRole("tab", { name: "Advance" }));
    type(/^Amount/, "1000");
    fireEvent.click(within(document.querySelector("[data-group-pays]")!).getByRole("tab", { name: "Bill to company" }));
    expect(document.querySelector("[data-btc-words]")!.textContent).toMatch(/^One bill, the company's/);
    await saveTakesNoAdvance();
  });
});

/* "Book this lead" (D27-170): the leads view's token fills the guest, the
   channel and the campaign; an expired or erased one says so and leaves the
   page blank. */
/* D27-187, D27-195: Rate inclusive of GST, per room line, off by default. The
   split is the server's; the page shows it and sends the typed figure with the
   flag, and says what the server says of a figure it cannot split exactly. */
describe("a rate that includes GST", () => {
  /* A tick box beside the rate, not a sliding switch (D27-199). */
  const typeRate = async (rate: string | null) => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    const tick = screen.getByRole("checkbox", { name: /Rate includes GST/ });
    expect(tick.getAttribute("aria-checked")).toBe("false");
    expect(tick.closest("[data-inclusive]")!.querySelector("input[type=number]"), "beside the rate").toBeTruthy();
    fireEvent.click(tick);
    if (rate !== null) type(/^Rate/, rate);
  };

  /* D27-199: with no rate typed, the list price is the all-in figure. The flag
     went only with a typed rate, so the tick was silently ignored. */
  it("splits the list price when no rate is typed, and sends the flag without a rate", async () => {
    await typeRate(null);
    await screen.findByText(/₹2,857\.14 a night/);
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith("/bookings"))?.body)
      .toMatchObject({ lines: [expect.objectContaining({ rateIncludesGst: true })] }));
    const sent = (calls.find((c) => c.path.endsWith("/bookings"))!.body as { lines: object[] }).lines[0]!;
    expect(sent).not.toHaveProperty("agreedRate");
  });

  it("prices the line before GST and books the typed figure with the flag", async () => {
    await typeRate("4000");
    await screen.findByText(/₹3,809\.52 a night/);
    /* D27-347: the guest's special request goes with it, for the voucher. */
    fireEvent.change(document.querySelector("[data-special-request]")!, { target: { value: " A quiet room " } });
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith("/bookings"))?.body)
      .toMatchObject({ specialRequest: "A quiet room", lines: [expect.objectContaining({ agreedRate: 4000, rateIncludesGst: true })] }));
  });

  it("says a figure cannot split exactly, and holds the buttons in the slab gap", async () => {
    await typeRate("502");
    await screen.findByText("₹502.00 can't split exactly: the bill will say ₹501.99 a night.",
      { selector: "[data-inclusive-note]" });
    type(/^Rate/, "8000");
    await screen.findByText(/can't be split under the GST slab/, { selector: "[data-inclusive-note]" });
    expect(button("Save booking").disabled).toBe(true);
  });
});

describe("the Business source list", () => {
  it("draws two accounts whose ids are the same slug without React's duplicate-key warning", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    open();
    await screen.findByRole("heading", { name: "Guest" });
    /* D27-392: a company guest's only. */
    fireEvent.click(screen.getByRole("tab", { name: /^Company guest/ }));
    const list = screen.getByLabelText(/^Business source/, { selector: "select" }) as HTMLSelectElement;
    await waitFor(() => expect([...list.options].map((o) => o.text)).toEqual(["None", "Walk-In", "Walk-in"]));
    /* React logs it as a format string: "...the same key, `%s`". */
    const said = logged.mock.calls.map(([f, ...args]) =>
      args.reduce<string>((t, x) => t.replace("%s", String(x)), String(f)));
    expect(said.filter((m) => m.includes("two children with the same key"))).toEqual([]);
  });
});

describe("a lead", () => {
  it("fills the name, phone and source, and the booking keeps its campaign", async () => {
    open("/?lead=tok-good");
    await waitFor(() =>
      expect((screen.getByLabelText(/^Full name/, { selector: "input" }) as HTMLInputElement).value).toBe("Meera Joshi"));
    expect((screen.getByLabelText(/^Phone/, { selector: "input" }) as HTMLInputElement).value).toBe("9812345678");
    expect((screen.getByLabelText(/^Booking source/, { selector: "select" }) as HTMLSelectElement).value).toBe("src-1");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith("/bookings"))?.body)
      .toMatchObject({ guestName: "Meera Joshi", phone: "9812345678", campaign: "Diwali 2026" }));
  });

  it("gone: its sentence, and a blank page", async () => {
    open("/?lead=tok-gone");
    expect((await screen.findByText(/This lead has expired or was erased/)).closest("[data-lead-gone]")).toBeTruthy();
    expect((screen.getByLabelText(/^Full name/, { selector: "input" }) as HTMLInputElement).value).toBe("");
  });
});

describe("a walk-in", () => {
  it("opens on its room, today and the Walk-in source, and checks them in with the single-lady tick", async () => {
    open("/?room=101&date=2026-08-25");
    await screen.findByText(/A walk-in into room 101/);
    await waitFor(() =>
      expect((screen.getByLabelText(/^Room$/, { selector: "select" }) as HTMLSelectElement).value).toBe("101"));
    expect((screen.getByLabelText(/^Booking source/, { selector: "select" }) as HTMLSelectElement).value).toBe("src-w");
    expect(button("Check in now").className).toContain("bg-brand-orange");

    type(/^Full name/, "Kavya Rao");
    fireEvent.click(screen.getByRole("switch", { name: /Woman travelling alone/ }));
    type(/^Reason for skipping/, "Scanner offline");
    await waitFor(() => expect(button("Check in now").disabled).toBe(false));
    fireEvent.click(button("Check in now"));
    await screen.findByText(/In house, room 101/);
    expect(screen.queryByRole("button", { name: /Send check-in link/ })).toBeNull();
    expect(calls[0]!.body).toMatchObject({ bookingSourceId: "src-w", isSingleLady: true, checkIn: "2026-08-25" });
    expect(calls[1]!.path).toContain("/stays/r-1/check-in");
  });

  /* UXF-16 (D27-400): Walk-ins' New walk-in - tonight, the Walk-in source,
     Check in now the one filled button, the room picked here. */
  it("opens from New walk-in on tonight and the Walk-in source, with no room yet", async () => {
    open("/?walkin=1");
    await screen.findByText(/A walk-in, tonight/);
    await waitFor(() =>
      expect((screen.getByLabelText(/^Booking source/, { selector: "select" }) as HTMLSelectElement).value).toBe("src-w"));
    expect((screen.getByLabelText(/^Arrival/, { selector: "input" }) as HTMLInputElement).value).toBe("2026-08-25");
    expect((screen.getByLabelText(/^Room$/, { selector: "select" }) as HTMLSelectElement).value).toBe("");
    expect(button("Check in now").className).toContain("bg-brand-orange");
    expect((screen.getByLabelText(/^Full name/, { selector: "input" }) as HTMLInputElement).maxLength).toBe(120);
  });

  it("a later night of an empty room is a booking of that room, with no source chosen", async () => {
    open("/?room=101&date=2026-08-30");
    await waitFor(() =>
      expect((screen.getByLabelText(/^Room$/, { selector: "select" }) as HTMLSelectElement).value).toBe("101"));
    expect((screen.getByLabelText(/^Arrival/, { selector: "input" }) as HTMLInputElement).value).toBe("2026-08-30");
    expect((screen.getByLabelText(/^Booking source/, { selector: "select" }) as HTMLSelectElement).value).toBe("");
    expect(screen.queryByText(/A walk-in into room/)).toBeNull();
    expect(button("Save booking and give room 101").className).toContain("bg-brand-orange");
  });
});

/* THE OWNER'S D27-227, D27-229 (1 October): New booking makes a day use - out
   the day it comes - and its price is typed on every booking: the night's
   tariff is never asked for it, and the page will not save without the price. */
/* THE OWNER'S D7-1 (7 December, 301): only where the hotel switched day use
   on, booked from an hour to an hour. */
const dayUseOn = (on: boolean) => useSession.setState((s) => ({ hotels: s.hotels.map((h) =>
  ({ ...h, deskRules: { ...h.deskRules, dayUseOn: on } as never })) }));

describe("a day use", () => {
  it("is out the day it comes, from an hour to an hour: its price is typed, the tariff never asked", async () => {
    dayUseOn(true);
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    const arrival = (screen.getByLabelText(/^Arrival/, { selector: "input" }) as HTMLInputElement).value;
    asked.length = 0;
    fireEvent.click(screen.getByRole("tab", { name: "Day use" }));
    await screen.findByText("In and out the same day. Type the day's price; it is charged at check-in.");
    expect(screen.queryByLabelText(/^Departure/, { selector: "input" }), "no departure date for a day use").toBeNull();
    await waitFor(() => expect(reasons()).toContain("Type the day use's hours, from and to."));

    type(/^From\*?$/, "17:00");
    type(/^To\*?$/, "11:00");
    await waitFor(() => expect(reasons()).toContain("The day use ends after it starts: 11:00 is not after 17:00."));
    type(/^To\*?$/, "18:00");
    await waitFor(() => expect(reasons()).toContain("Type the day-use price."));
    expect(button("Save booking").disabled).toBe(true);

    type(/^Rate/, "1500");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    expect(screen.getByText(/₹1,500\.00 for the day/)).toBeTruthy();
    expect(screen.getAllByText("Day use").length).toBeGreaterThan(0);
    expect(asked.filter((p) => p.includes("/tariff")), "the night's tariff is never asked").toEqual([]);

    fireEvent.click(button("Save booking"));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith("/bookings"))?.body).toMatchObject({
      checkIn: arrival, checkOut: arrival, expectedArrival: "17:00", expectedDeparture: "18:00",
      lines: [expect.objectContaining({ agreedRate: 1500 })],
    }));
  });

  it("is not offered where the hotel has not switched it on", async () => {
    dayUseOn(false);
    open();
    await screen.findByRole("heading", { name: "Guest" });
    expect(screen.queryByRole("tab", { name: "Day use" })).toBeNull();
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    const arrival = (screen.getByLabelText(/^Arrival/, { selector: "input" }) as HTMLInputElement).value;
    const departure = screen.getByLabelText(/^Departure/, { selector: "input" }) as HTMLInputElement;
    expect(departure.min > arrival, "the departure starts the day after").toBe(true);
    type(/^Departure/, arrival);
    await waitFor(() => expect(reasons()).toContain("Day use is off at this hotel: the departure is after the arrival."));
  });
});

/* ══════════════════════════════════════════════════════════════════
   WAVE 2 OF THE COUNCIL'S PLAN (D27-400, the front desk)
   ══════════════════════════════════════════════════════════════════ */
describe("problems beside the field (UXF-06, PAT-22)", () => {
  const errorOf = (label: RegExp) => {
    const box = screen.getByLabelText(label, { selector: "input,select" });
    const id = box.getAttribute("aria-describedby");
    return id && id.endsWith("-error") ? document.getElementById(id)?.textContent ?? null : null;
  };

  it("says a phone's problem beside it once the clerk has left the box, not while typing", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Phone/, "98");
    expect(errorOf(/^Phone/), "said while the digits were being typed").toBeNull();
    fireEvent.blur(screen.getByLabelText(/^Phone/, { selector: "input" }));
    expect(errorOf(/^Phone/)).toMatch(/"98" is not a phone number/);
  });

  it("pressing the reason under the buttons shows each box's own problem", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    expect(errorOf(/^Full name/)).toBeNull();
    /* "2 things to fix · Type the guest's name." (2 December). */
    fireEvent.click(screen.getByRole("button", { name: /Type the guest's name\.$/ }));
    await waitFor(() => expect(errorOf(/^Full name/)).toBe("Type the guest's name."));
    expect(errorOf(/^Booking source/)).toBe("Choose the booking source.");
  });
});

describe("a section holding a required field (UXF-07)", () => {
  it("opens by itself, and the field is marked required", async () => {
    useSession.setState((s) => ({ hotels: s.hotels.map((h) =>
      ({ ...h, deskRules: { ...h.deskRules, requiredBookingFields: ["marketSegment"] } as never })) }));
    open();
    await screen.findByRole("heading", { name: "Guest" });
    const details = screen.getByText("Booking details").closest("details")!;
    await waitFor(() => expect(details.open, "the required field was in a closed fold").toBe(true));
    expect(screen.getByText("More about the guest").closest("details")!.open).toBe(false);
    expect(screen.getByText("Market segment").textContent).toBe("Market segment*");
  });
});

describe("the advance with commas (D27-400 wave 2)", () => {
  it("reads 1,500 as 1500", async () => {
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    type(/^Amount/, "1,500");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));
    await screen.findByText(/Advance of ₹1,500.00 taken/);
    expect(calls.find((c) => c.path.endsWith("/stays/r-1/payments"))?.body).toMatchObject({ amount: 1500 });
  });
});

describe("Check in from the Booked card (UXF-09)", () => {
  it("opens the check-in in place, with the ID typed on the page", async () => {
    fullStay = {
      id: "r-1", hotelId: "5EL", reference: "FH-5EL-2608-0002", guest: "Anna Smith", roomNumber: "",
      roomType: "Deluxe", ratePlan: "EP", arrival: "2026-08-25", departure: "2026-08-26", nights: 1,
      adults: 2, children: 0, status: "due-in", nationality: "IN", rackTariff: 3000, offeredTariff: 3000,
      isComplimentary: false, isDayUse: false,
    };
    open();
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    pick(/^Document/, "aadhaar");
    type(/^Number/, "234567890124");
    await waitFor(() => expect(button("Save booking").disabled).toBe(false));
    fireEvent.click(button("Save booking"));

    const checkIn = await screen.findByRole("button", { name: "Check in" });
    await waitFor(() => expect((checkIn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(checkIn);
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/^Document/, { selector: "select" }) as HTMLSelectElement).value).toBe("aadhaar");
    expect((within(dialog).getByLabelText(/^Number/, { selector: "input" }) as HTMLInputElement).value).toBe("234567890124");
    /* Nothing of the ID went to the server before the check-in. */
    expect(calls.map((c) => c.path.split("/").slice(-1)[0])).toEqual(["bookings"]);
    expect(JSON.stringify(calls[0]!.body)).not.toContain("234567890124");
  });
});

/* LANE V (the owner, 2 December): "the option to upload each photo or scan -
   not take the number". The walk-in has no booking to send it to until Check
   in now makes one: the photo or scan is chosen here, with the guest's yes,
   and sent as the booker's between the booking and the check-in - which then
   takes the document's type alone. */
describe("a walk-in's ID by photo or scan", () => {
  it("is chosen here, sent as the booker's after the booking, and the check-in takes the type alone", async () => {
    keepsIdPhotos = true;
    /* The hotel's new guest ID rules on (D18-2): "Which ID is this?" is held to here. */
    newGuestIdRulesOn();
    /* The form upload goes by fetch, not api(). */
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const form = init.body as FormData;
      calls.push({ method: "UPLOAD", path: new URL(url, "http://x").pathname, body: { name: form.get("name"), agreed: form.get("agreed"), document: form.get("document") } });
      return new Response(JSON.stringify({ added: true }), { status: 200 });
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/h/5EL/book"]}>
          <Routes><Route path="/h/:code/book" element={<BookingPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Guest" });
    type(/^Full name/, "Anna Smith");
    pick(/^Booking source/, "src-1");
    pick(/^Room$/, "101");
    await waitFor(() => expect(reasons()).toContain("Record the ID document - a photo or scan of it"));
    expect(screen.queryByLabelText(/^Number/), "Photo or scan, first: no number").toBeNull();

    /* K-7 (the owner's D14-30): never an Aadhaar by photo or scan. */
    pick(/^Document/, "passport");
    fireEvent.change(screen.getByLabelText("Front of the ID"),
      { target: { files: [new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "scan.pdf", { type: "application/pdf" })] } });
    expect(button("Check in now").disabled, "not without the guest's yes").toBe(true);
    fireEvent.click(screen.getByLabelText("The guest agreed to the hotel keeping this photo"));
    /* The server refuses a photo with no ID type, after the booking is made. */
    await waitFor(() => expect(reasons()).toContain("Choose which ID the photo is of."));
    expect(button("Check in now").disabled, "not before Which ID is this?").toBe(true);
    pick(/^Which ID is this\?/, "passport");
    await waitFor(() => expect(button("Check in now").disabled).toBe(false));
    fireEvent.click(button("Check in now"));

    await waitFor(() => expect(calls.map((c) => c.path.split("/").slice(-1)[0])).toEqual(["bookings", "id-photo", "check-in"]));
    expect(calls[1]).toMatchObject({ path: "/api/hotels/5EL/stays/r-1/id-photo",
      body: { name: "", agreed: "yes", document: "passport" } });
    expect(calls[2]!.body).toMatchObject({ identity: { nationality: "IN", idType: "passport" } });
  });
});
