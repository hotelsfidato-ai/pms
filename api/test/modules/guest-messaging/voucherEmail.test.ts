import { describe, it, expect } from "vitest";
import type { VoucherFacts, VoucherRoom } from "../../../src/modules/guest-messaging/voucherDocument.ts";
import { BANNER, maskEmail, maskPhone, voucherEmail } from "../../../src/modules/guest-messaging/voucherEmail.ts";

/* ══════════════════════════════════════════════════════════════════
   THE BOOKING CONFIRMATION EMAIL (the owner, 2 December) - made-up bookings

   The whole booking, laid out in eZee's order, from the voucher's own facts
   and figures: every section with the right figures, the empty ones left
   out, the guest's contact partly hidden, everything typed escaped, and a
   plain-text part saying the same.
   ══════════════════════════════════════════════════════════════════ */

const room = (over: Partial<VoucherRoom> = {}): VoucherRoom => ({
  roomType: "Superior", mealPlan: "CP · Room + breakfast", adults: 2, children: 0, nights: 2,
  rate: 2734.25, complimentary: false, gstRate: 5, ...over,
});

/* Two room types, an inclusion and a priced extra, an advance, a company. */
const full: VoucherFacts = {
  reference: "5EL-2612-0042", bookedOn: "2026-11-05", checkIn: "2026-11-29", checkOut: "2026-12-01", nights: 2,
  hotel: { name: "5 Elements By Fidato Hotels", address: "Plot 28, Station Road, Akkalkot", city: "Akkalkot",
    state: "Maharashtra", phone: "+91 93058 82513", email: "stay@example.test", gstin: "27AAAAA0000A1Z5",
    checkInTime: "12:00", checkOutTime: "11:00" },
  groupName: "Fidato Hotels", logoPng: null,
  guest: { name: "Vivek Rao", email: "vivek.rao@example.com", phone: "+91 98765 41234" },
  company: "Acme Travels Pvt Ltd", companyGstin: "27ABCDE1234F1Z5",
  rooms: [room(), room({ roomType: "Family Suite", rate: 8000, gstRate: 18, adults: 4, children: 2, extraAdults: 1 })],
  terms: { name: "Flexible", freeUntilHours: 24, cancelBasis: "first_night", cancelPercent: null, cancelAmount: null,
    noShowBasis: "full_stay", noShowPercent: null, noShowAmount: null },
  confirmedBy: "Front Desk", confirmedAt: "2026-11-05T10:00",
  payment: { received: 5000, billTo: "guest" },
  group: { name: "Fidato Hotels", address: "Office 1, Pune", phone: "+91 20 0000 0000", email: "office@example.test",
    website: null, gstin: null, instagram: null },
  housePolicies: ["No pets.", "Quiet hours <10 pm> & after."],
  checkInLink: "https://pms.example.test/g/AbC-12_xyz",
  arrivalTime: "09:00", specialRequest: "A high floor",
  promotion: { name: "Monsoon", percent: 10, amount: null },
  extras: [
    { name: "Breakfast", quantity: 2, rate: null, gstRate: null },
    { name: "Airport pickup", quantity: 1, rate: 1500, gstRate: 18 },
  ],
};

/* Nothing extra: no extras, no link, no house policies, no GST rule, no payment. */
const bare: VoucherFacts = {
  ...full, company: null, companyGstin: null, rooms: [room({ gstRate: null })], payment: null,
  housePolicies: [], checkInLink: null, extras: [], promotion: null, arrivalTime: null, specialRequest: null,
  terms: { name: null, freeUntilHours: null, cancelBasis: null, cancelPercent: null, cancelAmount: null,
    noShowBasis: null, noShowPercent: null, noShowAmount: null },
};

/** The text a reader sees, tags gone - so a test reads "Grand total INR 26,391.92". */
const seen = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("the confirmation email's body", () => {
  it("has every section, in eZee's order, with the voucher's figures", () => {
    const { html } = voucherEmail(full);
    const t = seen(html);
    const order = ["CONFIRMED BOOKING", "Booking reference 5EL-2612-0042", "Please keep this confirmation for check-in.",
      "5 Elements By Fidato Hotels", "Dear Vivek Rao,", "your reservation is CONFIRMED", "Booking details",
      "Your details", "Rooms", "Inclusions", "Extras", "Rates", "BOOKING AMOUNT", "Booked & payable by",
      "Conditions & policies", "Check in online", "please do not reply"];
    const at = order.map((s) => t.indexOf(s));
    expect(at.every((i) => i >= 0), order.filter((_, i) => at[i]! < 0).join(" | ")).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));

    expect(t).toContain("Booking date 05/11/2026");
    expect(t).toContain("Check-in 29/11/2026, from 12:00");
    expect(t).toContain("Check-out 01/12/2026, by 11:00");
    expect(t).toContain("Nights 2");
    expect(t).toContain("Expected arrival 09:00");
    expect(t).toContain("Special request A high floor");
    /* Rooms: each with its plan, guests, one room, no package, the promotion. */
    expect(t).toContain("Superior CP · Room + breakfast 2 adults & 0 children 1 None Monsoon (10% off)");
    expect(t).toContain("Family Suite CP · Room + breakfast 1 extra adult 4 adults & 2 children 1 None Monsoon (10% off)");
    expect(t).toContain("Breakfast 2 Included");
    expect(t).toContain("Airport pickup 1 INR 1,500.00 INR 1,500.00");
    /* 5,468.50 + 16,000.00; GST 273.42 + 2,880.00; the pickup with its GST 1,770.00. */
    expect(t).toContain("Total room charges INR 21,468.50");
    expect(t).toContain("Room tax (GST) INR 3,153.42");
    expect(t).toContain("Inclusions, with tax INR 0.00");
    expect(t).toContain("Extras, with tax INR 1,770.00");
    expect(t).toContain("Round off INR 0.00");
    expect(t).toContain("Grand total INR 26,391.92");
    expect(t).toContain("Total paid INR 5,000.00");
    expect(t).toContain("Amount due at check-in INR 21,391.92");
    expect(t).toContain("₹26,391.92 (INR)");
    /* A company's booking: the company and its GSTIN pay (286). */
    expect(t).toContain("Booked & payable by Acme Travels Pvt Ltd GSTIN 27ABCDE1234F1Z5");
    expect(t).toContain("Cancellation terms: Flexible.");
    expect(t).toContain("Free cancellation until: 24 hours before arrival.");
    expect(t).toContain("Hotel policies No pets.");
    expect(t).toContain("Check-in time 12:00");
    expect(t).toContain("For any query: stay@example.test · +91 93058 82513 · Plot 28, Station Road, Akkalkot");
    expect(t).toContain("FIDATO HOTELS · Office 1, Pune · +91 20 0000 0000 · office@example.test");
    /* The only link: the PMS's own check-in page. */
    expect(html.match(/href="/g)).toHaveLength(1);
    expect(html).toContain('href="https://pms.example.test/g/AbC-12_xyz"');
    /* For every mail client: tables, inline styles, 640 px; the banner slot first. */
    expect(html).not.toMatch(/<style|<script|class="/);
    expect(html).toContain("max-width:640px");
    expect(html.indexOf(BANNER)).toBeLessThan(html.indexOf("<table"));
  });

  it("partly hides the guest's email and phone, as eZee does", () => {
    const t = seen(voucherEmail(full).html);
    expect(t).toContain("Email v***@***.com");
    expect(t).toContain("Phone ******1234");
    expect(t).not.toContain("vivek.rao@example.com");
    expect(t).not.toContain("41234");
    expect(maskEmail("a@b")).toBe("a***@***");
    expect(maskEmail(null)).toBe("-");
    expect(maskEmail("no-at-sign")).toBe("-");
    expect(maskPhone("12")).toBe("-");
    expect(maskPhone(null)).toBe("-");
  });

  it("leaves out what a booking does not have, and prints '-' for a figure the system has not got", () => {
    const { html, text } = voucherEmail(bare);
    const t = seen(html);
    expect(voucherEmail(full).html).toContain(">Inclusions<");
    for (const gone of ["Inclusions", "Extras", "Check in online", "Hotel policies"]) {
      expect(html, gone).not.toContain(`>${gone}<`);
      expect(text, gone).not.toContain(gone.toUpperCase());
    }
    expect(html).not.toContain("href=");
    /* No GST rule: no GST, no total, no round off, no amount due (D27-172). */
    expect(t).toContain("Room tax (GST) -");
    expect(t).toContain("Grand total -");
    expect(t).toContain("Round off -");
    expect(t).toContain("Total paid INR 0.00");
    expect(t).toContain("Amount due at check-in -");
    expect(t).toContain("BOOKING AMOUNT - (INR)");
    expect(t).toContain("Expected arrival -");
    expect(t).toContain("This booking carries no cancellation terms.");
    /* No company: the guest books and pays, partly hidden. */
    expect(t).toContain("Booked & payable by Vivek Rao v***@***.com");
    /* A company's bill: nothing due from the guest at check-in. */
    expect(seen(voucherEmail({ ...full, payment: { received: 0, billTo: "company" } }).html))
      .toContain("Amount due at check-in Bill to company");
  });

  it("escapes everything typed: a guest's name, a request, a policy", () => {
    const evil = `<b>Asha</b> "Rao" & 'Co' <script>alert(1)</script>`;
    const { html, text } = voucherEmail({
      ...full, guest: { ...full.guest, name: evil }, specialRequest: `<img src=x onerror=alert(1)>`,
      company: null,
    });
    expect(html).not.toContain("<b>Asha");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("Dear &lt;b&gt;Asha&lt;/b&gt; &quot;Rao&quot; &amp; &#39;Co&#39; &lt;script&gt;");
    expect(html).toContain("Quiet hours &lt;10 pm&gt; &amp; after.");
    expect(text).toContain(`Dear ${evil},`);
  });

  it("has a plain-text part saying the same", () => {
    const { text } = voucherEmail(full);
    for (const line of [
      "CONFIRMED BOOKING\nBooking reference: 5EL-2612-0042\nPlease keep this confirmation for check-in.",
      "Dear Vivek Rao,", "BOOKING DETAILS\nBooking date: 05/11/2026\nCheck-in: 29/11/2026, from 12:00",
      "YOUR DETAILS\nName: Vivek Rao\nEmail: v***@***.com\nPhone: ******1234",
      "Room 2: Family Suite - CP · Room + breakfast - 1 extra adult - 4 adults & 2 children - 1 room - package None - promotion Monsoon (10% off)",
      "INCLUSIONS\nBreakfast x 2: Included", "EXTRAS\nAirport pickup x 1 at INR 1,500.00: INR 1,500.00",
      "Grand total: INR 26,391.92\nTotal paid: INR 5,000.00\nAmount due at check-in: INR 21,391.92",
      "BOOKING AMOUNT: ₹26,391.92 (INR)\nBooked & payable by: Acme Travels Pvt Ltd, GSTIN 27ABCDE1234F1Z5",
      "Hotel policies:\nNo pets.", "CHECK IN ONLINE\nFill in your details and ID before you arrive: https://pms.example.test/g/AbC-12_xyz",
      "This email was sent by an automated system - please do not reply to it.",
    ]) expect(text).toContain(line);
    expect(text).not.toContain("<td");
  });

  it("says SAMPLE or TEST where the title is, for those", () => {
    expect(voucherEmail({ ...full, sample: true }).html).toContain("SAMPLE · NOT VALID");
    expect(voucherEmail({ ...full, test: true }).text).toMatch(/^TEST · NOT VALID/);
  });
});
