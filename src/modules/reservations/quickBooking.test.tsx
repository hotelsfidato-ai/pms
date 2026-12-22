import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import * as apiModule from "@/lib/api";
import { ApiError } from "@/lib/api";
import { startSignedIn, withDemoHotel, signedIn, DEMO_HOTEL_ID } from "@/test/app";
import { useSession } from "@/lib/session";
import BookingPage from "@/modules/reservations/pages/BookingPage";
import { NewBookingButton, QuickBookingProvider, useQuickBooking } from "@/modules/reservations";

/* ══════════════════════════════════════════════════════════════════
   QUICK BOOKING (lane Q; the owner, 2 December)

     the button      the page's one primary, "New booking"; N opens it, not
                     while typing; nothing for a role that may not book
     the dialog      the full page's own start (two adults, one night, EP);
                     opened from a Calendar cell, that room, type and night
     the guest       the phone finds the returning guest; "Same person"
                     fills the name and offers their company
     the price       the same calculation as the full page; unpriced is
                     "-", and Book cannot go (no default price)
     Book            the full page's POST /bookings, then the advance, then
                     the room; done: the number and "Add guest details"
     More details    the full page, carrying everything typed
   ══════════════════════════════════════════════════════════════════ */

const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
let unpriced = false;
let overLimit = false;
const SAID = "Tata Motors is over its credit limit by ₹2,150.00.";

beforeEach(() => {
  startSignedIn();
  withDemoHotel();
  calls.length = 0;
  unpriced = false;
  overLimit = false;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : {} });
      if (path.endsWith("/bookings")) {
        if (overLimit && !calls.at(-1)!.body["overLimitReason"]) {
          throw Object.assign(new ApiError(409, SAID), { body: { ok: false, reason: SAID, needs: "credit-limit" } });
        }
        return { ok: true, groupId: null, rooms: 1, guest: "Rohit Deshpande", status: "confirmed",
          bookings: [{ id: "r-1", reference: "FH-5EL-2608-0042", roomType: "Deluxe", rate: 3000 }], nightly: 3000 } as never;
      }
      if (path.endsWith("/assign")) return { ok: true, room: "102", guest: "x", typeChanged: false, typeName: "Deluxe" } as never;
      return { ok: true } as never;
    }
    if (path.includes("/booking-sources")) {
      return [
        { id: "src-1", name: "Phone", kind: "direct", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
        { id: "src-w", name: "Walk-in", kind: "walk_in", channelCode: null, isActive: true, commissionPct: null, bookings: 0 },
      ] as never;
    }
    if (path.includes("/inventory")) {
      return { from: "2026-08-25", to: "2026-08-26", restrictions: [],
               cells: [
                 { roomTypeId: "rt-1", roomType: "Deluxe", date: "2026-08-25", sellable: 5, occupied: 0, sold: 0, available: 5 },
                 { roomTypeId: "rt-2", roomType: "Suite", date: "2026-08-25", sellable: 2, occupied: 0, sold: 0, available: 2 },
               ] } as never;
    }
    if (path.includes("/contract-price")) {
      return { total: 2500, unpriced: null, note: null,
               nights: [{ night: "2026-08-25", total: 2500, unpriced: null }],
               contract: { id: "k-1", name: "Tata Motors 2026-27" } } as never;
    }
    if (path.includes("/billing-companies")) return [{ id: "co-1", name: "Tata Motors", gstin: "27AAACT2727Q1ZW" }] as never;
    if (path.includes("/tariff")) {
      return unpriced
        ? { roomType: "Deluxe", total: null, unpriced: "2 adults", nights: [{ night: "2026-08-25", total: null, unpriced: "2 adults" }] } as never
        : { roomType: "Deluxe", total: 3000, unpriced: null, nights: [{ night: "2026-08-25", total: 3000, unpriced: null }] } as never;
    }
    if (path.includes("/tax/room/rate")) return { kind: "room", rate: 5, scheme: "gst" } as never;
    if (path.endsWith("/rooms")) {
      return [
        { number: "101", type: "Deluxe", floor: 1, status: "clean", maxOccupancy: 3, rackRate: 3000 },
        { number: "102", type: "Deluxe", floor: 1, status: "clean", maxOccupancy: 3, rackRate: 3000 },
        { number: "301", type: "Suite", floor: 3, status: "clean", maxOccupancy: 3, rackRate: 9000 },
      ] as never;
    }
    if (path.endsWith("/modules")) return { modules: [] } as never;
    if (path.includes("/guests/returning")) {
      return { matches: [{ guestId: "g-rohit", visits: 2, name: "Rohit Deshpande", suggested: true,
        blacklisted: false, blacklistReason: null,
        lastCompany: { name: "Fidato Foods", gstin: "27AAPFU0939F1ZV", address: "Pune" } }] } as never;
    }
    if (path.includes("/known-gstin")) return { found: null } as never;
    if (path.endsWith("/stays/r-1")) return { id: "r-1", guest: "Rohit Deshpande", guestId: "g-rohit" } as never;
    if (path.includes("/guest-contact") || path.includes("/guests/g-rohit")) {
      return { id: "g-rohit", title: null, fullName: "Rohit Deshpande", phone: "9822012345", email: null,
        nationality: "IN", addressLine: null, city: null, state: null, pincode: null, country: null } as never;
    }
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A cell opener, as the Calendar's empty cell is. */
function Cell() {
  const quick = useQuickBooking();
  return <>
    <button type="button" onClick={() => quick?.open({ hotelId: "5EL", room: "102", date: "2026-08-27" })}>Book room 102</button>
    {/* The Calendar's drag across nights (front desk, D22D-2): the departure too. */}
    <button type="button" onClick={() => quick?.open({ hotelId: "5EL", room: "102", date: "2026-08-27", to: "2026-08-30" })}>Drag room 102</button>
  </>;
}

function show() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/h/5EL/calendar"]}>
        <QuickBookingProvider>
          <Routes>
            <Route path="/h/:code/calendar" element={<><header><NewBookingButton hotelId="5EL" /></header><Cell /><input aria-label="Search" /></>} />
            <Route path="/h/:code/book" element={<BookingPage />} />
          </Routes>
        </QuickBookingProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const box = (label: string) => screen.getByLabelText((t) => t === label || t === `${label}*`, { selector: "input,select" });
const set = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const dialog = () => screen.findByRole("dialog", { name: "Quick booking" });

describe("the New booking button", () => {
  it("is one primary button with N in its title, and N opens Quick booking - not while typing", async () => {
    show();
    const buttons = screen.getAllByRole("button", { name: /New booking/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute("title")).toBe("New booking (N)");
    expect(buttons[0]!.className).toMatch(/bg-brand-orange/);

    fireEvent.keyDown(screen.getByLabelText("Search"), { key: "n" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, { key: "n" });
    expect(await dialog()).toBeTruthy();
  });

  it("is not drawn for a role that may not book", () => {
    signedIn({ scope: { staffId: "x", email: "hk@fidato.in", fullName: "HK", isGroupAdmin: false,
      hotels: [{ hotelId: DEMO_HOTEL_ID, role: "housekeeping" }] } });
    withDemoHotel();
    useSession.setState({ hotelId: DEMO_HOTEL_ID });
    show();
    expect(screen.queryByRole("button", { name: /New booking/ })).toBeNull();
  });
});

describe("Quick booking", () => {
  it("starts as the full page does, and from a Calendar cell on that room, type and night", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /New booking/ }));
    await dialog();
    await waitFor(() => expect((box("Adults") as HTMLInputElement).value).toBe("2"));
    expect((box("Nights") as HTMLInputElement).value).toBe("1");
    expect((box("Arrival") as HTMLInputElement).value).toBe("2026-08-25");
    expect((box("Rate plan") as HTMLSelectElement).value).toBe("EP");
    expect((box("Room") as HTMLSelectElement).value).toBe("");
    cleanup();

    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    expect((box("Arrival") as HTMLInputElement).value).toBe("2026-08-27");
    expect((box("Room type") as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("Deluxe");
  });

  it("from a drag across nights on the Calendar: that room, arrival and departure; Escape saves nothing", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Drag room 102" }));
    const d = await dialog();
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    expect((box("Arrival") as HTMLInputElement).value).toBe("2026-08-27");
    expect((box("Nights") as HTMLInputElement).value).toBe("3");
    expect(within(d).getByText("Out 30 Aug 2026")).toBeTruthy();
    fireEvent.keyDown(d, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls).toEqual([]);
  });

  it("finds the returning guest from the phone: Same person fills the name, and their company on a tap", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /New booking/ }));
    await dialog();
    await waitFor(() => box("Phone"));
    set("Phone", "9822012345");
    fireEvent.click(await screen.findByRole("button", { name: "Same person" }));
    expect((box("Full name") as HTMLInputElement).value).toBe("Rohit Deshpande");
    fireEvent.click(await screen.findByRole("button", { name: "Use this company" }));
    expect((box("GSTIN") as HTMLInputElement).value).toBe("27AAPFU0939F1ZV");
    expect((box("Company name") as HTMLInputElement).value).toBe("Fidato Foods");
    expect(document.querySelector("[data-gstin-facts]")?.textContent).toContain("Maharashtra · Firm/LLP · PAN AAPFU0939F");
    expect(screen.getByRole("link", { name: /Check on the GST portal/ }).getAttribute("href"))
      .toBe("https://services.gst.gov.in/services/searchtp");
  });

  it("shows no default price: unpriced is a dash and Book cannot go", async () => {
    unpriced = true;
    show();
    fireEvent.click(screen.getByRole("button", { name: /New booking/ }));
    await dialog();
    await waitFor(() => expect(document.querySelector("[data-quick-price]")?.textContent).toContain("No price for 2 adults"));
    set("Phone", "9822012345"); set("Full name", "Asha Rao"); set("Booking source", "src-1");
    expect(document.querySelector("[data-quick-total]")?.textContent).toBe("-");
    expect((document.querySelector("[data-quick-book]") as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector("[data-quick-reason]")?.textContent).toContain("No price for 2 adults");
  });

  it("books through the full page's door, takes the payment, gives the room, and offers Add guest details", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    set("Phone", "9822012345"); set("Full name", "Rohit Deshpande"); set("Booking source", "src-1");
    /* ₹3,000 a night + 5% = ₹3,150, the full page's own figure. */
    await waitFor(() => expect(document.querySelector("[data-quick-total]")?.textContent).toBe("₹3,150.00"));
    fireEvent.click(screen.getByRole("tab", { name: "Full payment" }));
    await waitFor(() => expect((box("Amount") as HTMLInputElement).value).toBe("3150"));
    fireEvent.click(document.querySelector("[data-quick-book]")!);

    const done = await screen.findByRole("dialog", { name: "Booked" });
    expect(within(done).getByText("FH-5EL-2608-0042")).toBeTruthy();
    expect(done.textContent).toContain("Paid in full");
    const booking = calls.find((c) => c.path.endsWith("/bookings"))!;
    expect(booking.path).toBe("/api/hotels/5EL/bookings");
    expect(booking.body).toMatchObject({
      guestName: "Rohit Deshpande", phone: "9822012345", bookingSourceId: "src-1",
      checkIn: "2026-08-27", checkOut: "2026-08-28",
      lines: [{ roomTypeId: "rt-1", mealPlan: "EP", adults: 2, children: 0, rooms: 1 }],
    });
    /* No price is sent: the server prices it (app.tariff_for). */
    expect((booking.body["lines"] as Array<Record<string, unknown>>)[0]).not.toHaveProperty("agreedRate");
    /* Record only untouched: not sent, so the hotel's default as the server
       holds it applies - not this tab's stale copy (audit 10). */
    expect(booking.body).not.toHaveProperty("messagesOff");
    const order = calls.map((c) => c.path.split("/").pop());
    expect(order.indexOf("bookings")).toBeLessThan(order.indexOf("assign"));
    expect(calls.some((c) => c.body["heldAsCredit"] === true)).toBe(true);
    await waitFor(() => expect((within(done).getByRole("button", { name: "Add guest details" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("sends record only when the clerk moved the switch (audit 10)", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    set("Phone", "9822012345"); set("Full name", "Rohit Deshpande"); set("Booking source", "src-1");
    fireEvent.click(screen.getByRole("switch", { name: /Send nothing to the guest/ }));
    await waitFor(() => expect((document.querySelector("[data-quick-book]") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(document.querySelector("[data-quick-book]")!);
    await screen.findByRole("dialog", { name: "Booked" });
    expect(calls.find((c) => c.path.endsWith("/bookings"))!.body).toMatchObject({ messagesOff: true });
  });

  it("More details opens the full page with everything typed", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    set("Phone", "9822012345"); set("Full name", "Asha Rao"); set("Email", "asha@example.com");
    set("Booking source", "src-1"); set("Nights", "2"); set("Adults", "3");
    fireEvent.click(screen.getByRole("button", { name: "More details" }));

    await screen.findByRole("heading", { name: "New booking" });
    await waitFor(() => expect((box("Full name") as HTMLInputElement).value).toBe("Asha Rao"));
    expect((box("Phone") as HTMLInputElement).value).toBe("9822012345");
    expect((box("Email") as HTMLInputElement).value).toBe("asha@example.com");
    expect((box("Arrival") as HTMLInputElement).value).toBe("2026-08-27");
    expect((box("Departure") as HTMLInputElement).value).toBe("2026-08-29");
    expect((box("Adults") as HTMLInputElement).value).toBe("3");
    expect((box("Booking source") as HTMLSelectElement).value).toBe("src-1");
    expect((box("Room") as HTMLSelectElement).value).toBe("102");
  });

  /* D8-1 (the owner, 8 December): Bill to company, as the full page has it. */
  const billTheCompany = async () => {
    await waitFor(() => expect((box("Room") as HTMLSelectElement).value).toBe("102"));
    set("Phone", "9822012345"); set("Full name", "Rohit Deshpande"); set("Booking source", "src-1");
    fireEvent.click(screen.getByRole("tab", { name: "Bill to company" }));
    fireEvent.click(screen.getByLabelText((t) => t === "Company" || t === "Company*", { selector: "button" }));
    fireEvent.click(await screen.findByRole("option", { name: /^Tata Motors/ }));
  };

  it("bills a company: its contract prices it, the guest's own advance only for the room, and the body carries it", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await waitFor(() => expect(document.querySelector("[data-quick-total]")?.textContent).toBe("₹3,150.00"));
    await billTheCompany();
    expect(document.querySelector("[data-gstin]")?.textContent).toContain("27AAACT2727Q1ZW");
    /* ₹2,500 by the contract + 5% = ₹2,625, not the calendar's ₹3,150. */
    await waitFor(() => expect(document.querySelector("[data-quick-total]")?.textContent).toBe("₹2,625.00"));
    expect(document.querySelector("[data-contract-line]")?.textContent).toContain("Contract: Tata Motors 2026-27");
    expect(document.querySelector("[data-quick-reason]")?.textContent).toContain("Choose what the company pays.");

    fireEvent.click(screen.getByRole("tab", { name: "Entire bill" }));
    expect(screen.queryByLabelText(/Guest's own advance/)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Room + taxes" }));
    expect(box("Guest's own advance")).toBeTruthy();

    await waitFor(() => expect((document.querySelector("[data-quick-book]") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(document.querySelector("[data-quick-book]")!);
    await screen.findByRole("dialog", { name: "Booked" });
    const booking = calls.find((c) => c.path.endsWith("/bookings"))!;
    expect(booking.body).toMatchObject({ companyId: "co-1", btcType: "room" });
    /* No price is sent: the server prices it by the same contract. */
    expect((booking.body["lines"] as Array<Record<string, unknown>>)[0]).not.toHaveProperty("agreedRate");
    /* No advance typed, none taken. */
    expect(calls.some((c) => c.body["heldAsCredit"] === true)).toBe(false);
  });

  /* QB-1 (D14-30): the Balance counts the guest's own share only, never the company's part. */
  it("says no balance against the company's part after a guest's own advance", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await billTheCompany();
    fireEvent.click(screen.getByRole("tab", { name: "Room + taxes" }));
    set("Guest's own advance", "1000");
    await waitFor(() => expect(document.querySelector("[data-quick-total]")?.textContent).toBe("₹2,625.00"));
    await waitFor(() => expect((document.querySelector("[data-quick-book]") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(document.querySelector("[data-quick-book]")!);
    const done = await screen.findByRole("dialog", { name: "Booked" });
    expect(done.textContent).toContain("Advance of ₹1,000.00 taken, held as the guest's credit.");
    expect(done.textContent).not.toContain("Balance");
  });

  it("starts on Bill to company where the hotel bills a company by default, without sending the clerk to More details", async () => {
    useSession.setState((s) => ({ hotels: s.hotels.map((h) =>
      ({ ...h, deskRules: { ...h.deskRules, defaultBillTo: "company" } as never })) }));
    show();
    fireEvent.click(screen.getByRole("button", { name: /New booking/ }));
    await dialog();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Bill to company" }).getAttribute("aria-selected")).toBe("true"));
    set("Phone", "9822012345"); set("Full name", "Rohit Deshpande"); set("Booking source", "src-1");
    expect(document.querySelector("[data-quick-reason]")?.textContent).toContain("Choose the company.");
    expect(document.querySelector("[data-quick-reason]")?.textContent).not.toContain("More details");
  });

  it("says the company is over its credit limit, and the GM books it with a reason", async () => {
    overLimit = true;
    useSession.setState((s) => ({ scope: { ...s.scope!, hotels: s.scope!.hotels.map((h) => ({ ...h, role: "gm" })) } }));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Book room 102" }));
    await dialog();
    await billTheCompany();
    fireEvent.click(screen.getByRole("tab", { name: "Entire bill" }));
    await waitFor(() => expect((document.querySelector("[data-quick-book]") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(document.querySelector("[data-quick-book]")!);
    await screen.findByText(SAID);
    fireEvent.change(screen.getByLabelText("Why it is allowed"), { target: { value: "Cleared by the owner" } });
    fireEvent.click(screen.getByRole("button", { name: "Allow, with reason" }));
    await screen.findByRole("dialog", { name: "Booked" });
    const posts = calls.filter((c) => c.path.endsWith("/bookings"));
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toMatchObject({ companyId: "co-1", btcType: "all", overLimitReason: "Cleared by the owner" });
  });
});
