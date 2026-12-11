import { describe, it, expect } from "vitest";
import { bookingBill, newLine, type Quote } from "./flows/bookingPrice";

/* D17-82 (release 42, lane STAY): a line priced from the calendar is billed
   night by night, each at its own price and its own GST - not the first
   night's price times the nights. */
describe("New booking's total, each night at its own price", () => {
  const line = { ...newLine("t", 1), rooms: 2 };

  it("adds each night's price and tax, for every room", () => {
    const quote: Quote = {
      nightly: 2000, unpriced: null, differs: true, taxRate: 5, taxPerNight: 100,
      perNight: [{ night: "2026-08-27", rate: 2000 }, { night: "2026-08-28", rate: 3000 }],
      taxNights: 250,
    };
    expect(bookingBill(2, false, [line], [quote])).toMatchObject({ charges: 10000, tax: 500, bill: 10500 });
  });

  it("shows no total while a night's tax is unknown", () => {
    const quote: Quote = {
      nightly: 2000, unpriced: null, differs: true, taxRate: 5, taxPerNight: 100,
      perNight: [{ night: "2026-08-27", rate: 2000 }, { night: "2026-08-28", rate: 3000 }],
      taxNights: null,
    };
    expect(bookingBill(2, false, [line], [quote])).toMatchObject({ charges: 10000, tax: null, bill: null });
  });

  it("a typed rate is still that rate times the nights", () => {
    const quote: Quote = { nightly: 4000, unpriced: null, differs: false, taxRate: 5, taxPerNight: 200 };
    expect(bookingBill(2, false, [line], [quote])).toMatchObject({ charges: 16000, tax: 800 });
  });
});
