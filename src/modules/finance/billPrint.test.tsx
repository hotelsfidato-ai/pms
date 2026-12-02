import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn } from "@/test/app";
import type { Stay } from "@/data/repositories";
import { BillPrint } from "./flows/BillPrint";
import { FolioPanel } from "./flows/FolioPanel";
import type { StayBill } from "./data/bill";

/* The desk's printed bill, 21 September: it printed the demo's made-up
   GSTIN (27AAAAA0000A1Z5) at every hotel and "CGST 2.5% / SGST 2.5%" on
   every bill. It draws what app.stay_bill answers (migration 123) and
   computes nothing; these pin that it prints what it is given. Since the
   owner's D27-344 it is the PROFORMA BILL, drawn by the tax invoice's sheet. */

const bill = (over: Partial<StayBill> = {}): StayBill => ({
  hotel: { name: "Riverside Test Hotel", address: "1 Ghat Road", city: "Akkalkot",
           state: "Maharashtra", phone: null, gstin: "27TESTB1234F1Z5" },
  stay: { reference: "FH-TEST-0001", guest: "A Guest", checkIn: "2026-09-20",
          checkOut: "2026-09-22", room: "204" },
  lines: [
    { date: "2026-09-20", description: "Room 204", category: "room", amount: 8000,
      tax: 1440, rate: 18, billTo: "guest", company: null, sac: "996311" },
    { date: "2026-09-20", description: "Laundry", category: "laundry", amount: 200,
      tax: 10, rate: 5, billTo: "guest", company: null },
  ],
  taxes: [
    { rate: 5, taxable: 200, cgst: 5, sgst: 5 },
    { rate: 18, taxable: 8000, cgst: 720, sgst: 720 },
  ],
  vat: [],
  net: 8200, tax: 1450, total: 9650, rounded: 9650, roundOff: 0, paid: 0, balance: 9650,
  ...over,
});
const sheet = () => document.querySelector("[data-bill-print]")!.textContent!;

describe("the printed proforma bill", () => {
  it("prints the hotel's own name and GSTIN, never the demo's", () => {
    render(<BillPrint bill={bill()} />);
    expect(screen.getAllByText("Riverside Test Hotel").length).toBeGreaterThan(0);
    expect(document.querySelector("[data-bill-gstin]")?.textContent).toBe("27TESTB1234F1Z5");
    expect(document.body.textContent).not.toContain("27AAAAA0000A1Z5");
    expect(document.body.textContent).not.toContain("Fidato");
  });

  /* The owner, 2 December: a company guest's bill names the company and its
     GSTIN - the server's recipient, by the tax invoice's own rule. */
  it("is addressed to the company and its GSTIN where the server says so, else to the guest", () => {
    const { unmount } = render(<BillPrint bill={bill({
      recipient: { name: "Acme Traders", gstin: "27AAPFU0939F1ZV", address: "4 Park Street, Pune" },
    })} />);
    const row = (label: string) => screen.getByText(label).closest("tr")!.textContent;
    expect(row("Bill To")).toContain("Acme Traders");
    /* Never the same name twice (lane Z2): the company is the Bill To. */
    expect(document.querySelector("[data-bill-company]"), "no Company row repeating the Bill To").toBeNull();
    expect(sheet().split("Acme Traders").length - 1).toBe(1);
    expect(document.querySelector("[data-bill-recipient-gstin]")!.textContent).toBe("Bill To GSTIN No27AAPFU0939F1ZV");
    expect(row("Bill To Address")).toContain("4 Park Street, Pune");
    unmount();

    /* The owner, 2 December: a guest's own bill keeps Company and GSTIN as blank lines. */
    render(<BillPrint bill={bill()} />);
    expect(row("Bill To")).toContain("A Guest");
    for (const [label, r] of [["Company", "[data-bill-company]"], ["Bill To GSTIN No", "[data-bill-recipient-gstin]"]] as const) {
      const tr = document.querySelector(r)!;
      expect(tr.querySelector("[data-doc-blank]"), label).not.toBeNull();
      expect(tr.textContent!.trim()).toBe(label);
    }
    expect(sheet()).not.toContain("not registered");
  });

  it("leaves room to sign over two labelled lines, kept with the totals", () => {
    render(<BillPrint bill={bill()} />);
    const lines = [...document.querySelectorAll("[data-invoice-signatures] [data-doc-signature]")];
    expect(lines.map((l) => l.textContent)).toEqual(["Guest's signature", "For Riverside Test Hotel · Authorised signatory"]);
    expect(lines[0]!.firstElementChild!.className).toContain("h-[18mm]");
    const block = document.querySelector("[data-invoice-signatures]")!.parentElement!;
    expect(block.className).toContain("break-inside-avoid");
    expect(block.querySelector("[data-invoice-totals]")).not.toBeNull();
  });

  it("prints a dash where the hotel has set no GSTIN", () => {
    render(<BillPrint bill={bill({ hotel: { ...bill().hotel, gstin: null } })} />);
    expect(document.querySelector("[data-bill-gstin]")?.textContent).toBe("-");
  });

  it("prints one CGST and SGST pair per rate, each half of it, and each line's HSN/SAC", () => {
    render(<BillPrint bill={bill()} />);
    expect(screen.getByText("CGST @ 9.00%")).toBeDefined();
    expect(screen.getByText("SGST @ 9.00%")).toBeDefined();
    expect(screen.getByText("CGST @ 2.50%")).toBeDefined();
    expect(document.querySelectorAll("[data-bill-tax-rate]").length).toBe(2);
    expect(screen.getByText("Room 204").closest("tr")!.textContent).toContain("996311");
  });

  it("prints no tax rows for a bill with no taxed line", () => {
    render(<BillPrint bill={bill({
      lines: bill().lines.map((l) => ({ ...l, tax: 0, rate: null })), taxes: [], tax: 0, total: 8200, balance: 8200,
    })} />);
    expect(screen.queryByText(/CGST @/)).toBeNull();
  });

  /* D21-91: alcohol is "one 'VAT 10%' line on the bill, never split into
     CGST/SGST". The rate is whatever app.stay_bill answers - 10 here is the
     fixture's, not a figure the component knows. */
  it("prints VAT on alcohol as one line, never as a CGST and SGST pair", () => {
    render(<BillPrint bill={bill({
      lines: [{ date: "2026-09-20", description: "Bar - R-0012", category: "food", amount: 1500,
                tax: 150, rate: 10, scheme: "vat", billTo: "guest", company: null }],
      taxes: [], vat: [{ rate: 10, taxable: 1500, vat: 150 }],
      net: 1500, tax: 150, total: 1650, balance: 1650,
    })} />);
    expect(screen.getByText("VAT @ 10.00%")).toBeDefined();
    expect(document.querySelectorAll("[data-bill-vat-rate]").length).toBe(1);
    expect(screen.queryByText(/CGST @/)).toBeNull();
    expect(screen.queryByText(/SGST @/)).toBeNull();
    expect(sheet()).toContain("Total VAT₹150.00");
  });
});

/* D22-7, the owner: the desk's printed bill said "Tax Invoice" with no
   number. It was the "Interim bill" (24 September); the owner's D27-344 made
   it the "Proforma bill": still never "Tax Invoice" - the numbered tax
   invoice is issued at check-out. The panel's other reads are left
   unanswered, so only the print is in play. */
describe("the desk's printed bill, from the Bill tab", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const print = async (status: Stay["status"]) => {
    startSignedIn();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) =>
      (url === "/api/hotels/5EL/stays/stay-1/bill" ? bill() : new Promise(() => {})) as never);
    const stay = { id: "stay-1", hotelId: "5EL", reference: "FH-TEST-1", guest: "A Guest",
      roomNumber: "204", status, arrival: "2026-09-20", departure: "2026-09-22" } as unknown as Stay;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><FolioPanel hotelId="5EL" stay={stay} businessDate="2026-09-21" /></MemoryRouter>
      </QueryClientProvider>,
    );
    /* The button says what it opens (D24-25), not "Invoice". */
    await fromMore("Proforma bill");
    await screen.findAllByText("Riverside Test Hotel");
    return sheet();
  };

  it.each(["in-house", "checked-out"] as const)(
    "says Proforma Bill, never Tax Invoice, when the stay is %s", async (status) => {
      const text = await print(status);
      expect(text).toContain("Proforma Bill");
      expect(text).toContain("It is not a tax invoice");
      expect(screen.queryByText("Tax Invoice")).toBeNull();
    });
});

/* The proforma bill's lines, alcohol among them under VAT (D21-91), and the
   server's totals unchanged: paid and the balance due under the total. */
describe("the proforma bill's lines and totals", () => {
  const row = (description: string, category: string, amount: number, tax: number, rate: number,
    scheme: "gst" | "vat" = "gst") =>
    ({ date: "2026-09-20", description, category, amount, tax, rate, scheme, billTo: "guest", company: null });
  const mixed = bill({
    lines: [
      row("Room 204", "room", 3522.86, 176.14, 5),
      row("Restaurant - R-0012 (5%)", "food", 850, 42.5, 5),
      row("Restaurant - R-0012 (VAT 10%)", "food", 600, 60, 10, "vat"),
      row("Laundry", "laundry", 300, 54, 18),
    ],
    taxes: [{ rate: 5, taxable: 4372.86, cgst: 109.32, sgst: 109.32 }, { rate: 18, taxable: 300, cgst: 27, sgst: 27 }],
    vat: [{ rate: 10, taxable: 600, vat: 60 }],
    net: 5272.86, tax: 332.64, total: 5605.5, rounded: 5606, roundOff: 0.5, paid: 1001, balance: 4604.5,
  });

  it("lists every line, keeps alcohol under VAT, and keeps the server's totals", () => {
    render(<BillPrint bill={mixed} />);
    const line = (words: string) => screen.getByText(words).closest("tr")!.textContent!;
    expect(line("Restaurant - R-0012 (VAT 10%)")).toContain("VAT 10.00% · 60.00");
    expect(line("Laundry")).toContain("27.00");
    /* 3,699.00 + 892.50 + 660.00 + 354.00: the lines come to the Total. */
    expect(3699 + 892.5 + 660 + 354).toBe(mixed.total);
    expect(sheet()).toContain("Total payable₹5,605.50Paid₹1,001.00Balance due₹4,604.50");
  });
});

/* D27-204 (the owner, 30 September): the first night is posted at check-in,
   the audit posts each later night - so a guest staying on, before tonight's
   audit, is shown tonight's night as "to be posted tonight", counted in the
   amount due. The posted lines and totals do not change. */
describe("the proforma bill's night to be posted tonight", () => {
  const posted = { net: 3522.86, tax: 176.14, total: 3699, rounded: 3699, roundOff: 0, paid: 1001, balance: 2698 };
  const staying = bill({
    lines: [{ date: "2026-09-30", description: "Room 301 · 1 night", category: "room",
              amount: 3522.86, tax: 176.14, rate: 5, scheme: "gst", billTo: "guest", company: null }],
    taxes: [{ rate: 5, taxable: 3522.86, cgst: 88.07, sgst: 88.07 }],
    ...posted,
    tonight: { description: "Room 301 · 1 night", amount: 3522.86, tax: 176.14, rate: 5 },
  });

  it("shows it under Paid and counts it in the balance due", () => {
    render(<BillPrint bill={staying} />);
    expect(sheet()).toContain("Total payable₹3,699.00Paid₹1,001.00"
      + "To be posted tonight · Room 301 · 1 night, with GST 5%₹3,699.00Balance due₹6,397.00");
  });

  it("prints paid and the balance due when no night is to be posted tonight", () => {
    const { tonight: _none, ...settled } = staying;
    render(<BillPrint bill={settled} />);
    expect(sheet()).toContain("Total payable₹3,699.00Paid₹1,001.00Balance due₹2,698.00");
    expect(sheet()).not.toContain("To be posted tonight");
  });
});

/* The Bill tab's rarer acts are under More (2 December). */
async function fromMore(name: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: "More" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}
