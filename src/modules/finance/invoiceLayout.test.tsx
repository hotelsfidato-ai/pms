import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { startSignedIn, withDemoHotel } from "@/test/app";
import { useSession } from "@/lib/session";
import InvoicePage, { splitByLine, InvoiceSheet } from "./pages/Invoice";
import type { InvoiceDetail } from "./data/billing";

/* ══════════════════════════════════════════════════════════════════
   THE INVOICE AS THE HOTEL'S OLD FOLIO INVOICE PRINTED IT (D27-342)

   The owner's sample: the stay in two columns, every line with its SAC,
   quantity, rate, discount, taxable value and each tax, the payments, the
   tax by rate, the totals, who checked the guest in and out. Each line's
   CGST and SGST add up to the invoice's own totals, to the paisa.
   ══════════════════════════════════════════════════════════════════ */

const line = (description: string, category: string, amount: number, taxAmount: number) =>
  ({ description, category, amount, taxRate: 5, taxAmount, date: "2026-10-11", sac: "996311" });

const INVOICE: InvoiceDetail = {
  number: "5EL/2026-27/00021", finYear: "2026-27", issuedAt: "17 Oct 2026, 11:04", issuedBy: "Asha",
  businessDate: "2026-10-11",
  supplier: { name: "5 Elements Akkalkot", address: "1 Ghat Road", city: "Akkalkot", state: "MH",
              gstin: "27ABCDE1234F1Z5", fssai: null, phone: "+91 2181 220 555", email: null,
              website: null, pan: "ABCDE1234F" },
  recipient: { name: "Ravi Iyer", gstin: null, address: "4 Lake Road, Pune", state: "Maharashtra" },
  placeOfSupply: "MH", sacCode: "996311",
  lines: [line("Room 204 · 1 night", "room", 4000, 200), line("Discount", "discount", -500, -25)],
  taxableValue: 3500, cgst: { rate: 2.5, amount: 87.5 }, sgst: { rate: 2.5, amount: 87.5 },
  taxTotal: 175, total: 3675,
  creditsInvoiceId: null, creditsNumber: null, reason: null, creditedBy: null, vatBill: null,
  stay: { reference: "FH-0007", grCardNo: 421, guest: "Ravi Iyer", roomType: "Deluxe", room: "204", adults: 2, children: 1,
          plan: "CP", nights: 1, arrival: "11 Oct 2026, 14:05", departure: "12 Oct 2026, 10:30",
          source: "MakeMyTrip", checkedInBy: "Meera", checkedOutBy: "Asha", billNo: 1, taVoucher: "NH7006553" },
  payments: [{ date: "2026-10-11", description: "Received - UPI", amount: 3675 }],
};

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/* The first copy, the original: the duplicate repeats it for the paper. */
const first = () => within(document.querySelector("[data-invoice-sheet]") as HTMLElement);
const value = (label: string) =>
  first().getByText(label, { selector: "th" }).closest("tr")!.querySelector("td")!.textContent;

describe("the printed tax invoice, the hotel's layout (D27-342)", () => {
  /* The owner, 6 December: a first print from the invoice page is in the
     hotel's check-out copies (here two), a reprint one. */
  it("prints a first print in the hotel's copies, a reprint one", async () => {
    withDemoHotel();
    useSession.setState((s) => ({ hotels: s.hotels.map((h) => h.code !== "5EL" ? h
      : { ...h, deskRules: { ...(h.deskRules ?? {}), invoiceCopies: 2 } as never }) }));
    let prints = 0;
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) =>
      (url.endsWith("/printed") ? { first: prints++ === 0 } : url.includes("/invoices/") ? INVOICE
        : { name: null, logo: null, hotelLogo: null }) as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/h/5EL/invoices/doc/5EL/2026-27/00021"]}>
          <Routes><Route path="/h/:code/invoices/doc/*" element={<InvoicePage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findAllByText("Tax Invoice");
    const printed: string[][] = [];
    vi.spyOn(window, "print").mockImplementation(() => {
      printed.push([...document.querySelectorAll("[data-invoice-print] [data-invoice-sheet]")].map((s) => s.querySelector("[data-invoice-copy]")?.textContent ?? ""));
    });
    (document.querySelector("[data-invoice-print-button]") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(printed).toEqual([["", "Duplicate"]]));
    (document.querySelector("[data-invoice-print-button]") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(printed).toEqual([["", "Duplicate"], ["Duplicate"]]));
  });

  it("prints the stay, the lines, the payments and the totals", async () => {
    /* One logo though the hotel's and the group's are both set (lane Z2: the
       owner, 2 December, "keep just one logo"), the group's office at the foot
       (D27-343). */
    const PNG = { type: "image/png", data: "iVBORw0KGgo=" };
    let prints = 0;
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string) =>
      (url.endsWith("/printed") ? { first: prints++ === 0 } : url.includes("/invoices/") ? INVOICE : {
        name: "Fidato Hotels", logo: PNG, hotelLogo: PNG,
        office: { address: "1 Office Road", phone: null, email: null, website: "fidatohotels.com", gstin: null, instagram: null },
      }) as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/h/5EL/invoices/doc/5EL/2026-27/00021"]}>
          <Routes><Route path="/h/:code/invoices/doc/*" element={<InvoicePage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findAllByText("Tax Invoice");
    await screen.findAllByText("by Fidato Hotels");
    /* No copy line on screen. Print here prints one copy, its line from the
       record of prints (299): the first ever none, a reprint "Duplicate". */
    expect(document.querySelectorAll("[data-invoice-copy]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-invoice-sheet] header img").length, "one logo").toBe(1);
    const printed: string[][] = [];
    vi.spyOn(window, "print").mockImplementation(() => {
      printed.push([...document.querySelectorAll("[data-invoice-print] [data-invoice-sheet]")].map((s) => s.querySelector("[data-invoice-copy]")?.textContent ?? ""));
    });
    (document.querySelector("[data-invoice-print-button]") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(printed).toEqual([[""]]));
    (document.querySelector("[data-invoice-print-button]") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(printed).toEqual([[""], ["Duplicate"]]));
    expect(document.querySelector("footer")!.textContent).toContain("1 Office Road");

    /* 1. The head as the hotel's eZee invoice's (lane I), compact (lane Z2):
       the address and "Phone: …; E-mail: …; URL: …" in 60% of the page, the
       GSTIN and PAN on the right. */
    const head = document.querySelector("[data-invoice-hotel]")!;
    expect([...head.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "1 Ghat Road, Akkalkot, MH", "Phone: +91 2181 220 555", "GSTIN No: 27ABCDE1234F1Z5", "PAN: ABCDE1234F",
    ]);
    expect(head.firstElementChild!.className).toContain("max-w-[60%]");
    /* 2. The facts, in the eZee invoice's order, left then right. */
    const facts = [...first().getAllByRole("rowheader")].map((th) => th.textContent);
    expect(facts).toEqual([
      "Folio No. / Res No", "Invoice No", "Guest Name", "Bill To", "Bill To Address", "State",
      "Source", "Place of supply",
      "G.R. Card No", "Date of Invoice", "Room", "No of Person", "Rate Type", "No of Nights",
      "Date of Arrival", "Date of Departure", "TA Voucher No",
    ]);
    expect(value("Folio No. / Res No")).toBe("1 / FH-0007");
    expect(value("Invoice No")).toBe("5EL/2026-27/00021");
    expect(value("Bill To Address")).toBe("4 Lake Road, Pune");
    expect(value("State")).toBe("Maharashtra");
    /* The place of supply with the hotel's GST state code (its GSTIN's first two). */
    expect(value("Place of supply")).toBe("MH (27)");
    expect(value("G.R. Card No")).toBe("421");
    expect(value("Date of Invoice")).toBe("17 Oct 2026, 11:04");
    expect(value("Room")).toBe("Deluxe / 204");
    expect(value("No of Person")).toBe("2 (A) / 1 (C)");
    expect(value("Date of Arrival")).toBe("11 Oct 2026, 14:05");
    expect(value("TA Voucher No")).toBe("NH7006553");
    /* 7. The foot: the currency, who checked in and out, who issued, printed;
       the page's number is Chrome's, in the page's bottom margin. */
    const strip = (label: string) => first().getByText(label).parentElement!.textContent;
    expect(strip("This invoice is in")).toBe("This invoice is in₹ (INR)");
    expect(strip("Reception (C/I)")).toBe("Reception (C/I)Meera");
    expect(strip("Cashier (C/O)")).toBe("Cashier (C/O)Asha");
    expect(strip("Printed")).toMatch(/^Printed\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
    expect(document.querySelector("[data-invoice-sheet] style")!.textContent).toContain('counter(page) " of " counter(pages)');

    /* The discount's figure under Discount; the totals row is the invoice's own. */
    const cells = (tr: Element) => [...tr.querySelectorAll("td")].map((td) => td.textContent);
    const discountRow = first().getByText("Discount", { selector: "span" }).closest("tr")!;
    expect(cells(discountRow).slice(4, 8)).toEqual(["-", "-", "500.00", "-500.00"]);
    const total = document.querySelector("[data-invoice-line-total]")!;
    expect(cells(total).slice(1)).toEqual(["4,000.00", "500.00", "3,500.00", "87.50", "87.50", "0.00", "0.00"]);

    /* 3. Each tax cell: its amount, its rate under it. */
    const room = first().getByText("Room 204 · 1 night").closest("tr")!;
    expect([...room.querySelectorAll("[data-tax-cell]")].map((td) => td.textContent)).toEqual(["100.002.50 %", "100.002.50 %"]);

    /* 4. The words, the payments; the ladder, a dash where the system keeps no figure. */
    expect(document.querySelector("[data-invoice-words]")!.textContent).toContain("Rupees");
    expect(document.querySelector("[data-invoice-payments]")!.textContent).toContain("Received - UPI");
    const totals = document.querySelector("[data-invoice-totals]")!;
    const ladder = [...totals.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent))
      .filter((r) => r.length === 2);
    expect(ladder.map((r) => r[0])).toEqual([
      "Total charges", "Total discount", "Total SGST", "Total CGST", "Total IGST", "Total other tax",
      "Total balance transfer", "Total", "Flat discount", "Adjustment", "Total payable", "Total payment", "Balance",
    ]);
    const rung = (k: string) => ladder.find((r) => r[0] === k)![1];
    expect(rung("Total other tax")).toContain("0.00");
    expect(rung("Total balance transfer")).toBe("-");
    expect(rung("Flat discount")).toBe("-");
    expect(rung("Total payable")).toContain("3,675.00");
    expect(rung("Balance")).toContain("0.00");

    /* 5. Tax details, one row per tax and rate; 6. the remark (none on an invoice). */
    const details = [...document.querySelector("[data-invoice-tax-details]")!.querySelectorAll("tbody tr")]
      .map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(details).toEqual([["SGST @ 2.50%", "3,500.00", "87.50"], ["CGST @ 2.50%", "3,500.00", "87.50"]]);
    expect(document.querySelector("[data-invoice-remark]")!.textContent!.trim()).toBe("Remark:");
  });

  it("a credit note: its stored (negated) figures as stored, its reason as the Remark (FIN-39)", () => {
    const note: InvoiceDetail = {
      ...INVOICE, number: "5EL/2026-27/00022", creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021",
      reason: "Wrong rate", taxableValue: -3500, cgst: { rate: 2.5, amount: -87.5 }, sgst: { rate: 2.5, amount: -87.5 },
      taxTotal: -175, total: -3675,
    };
    render(<MemoryRouter><InvoiceSheet data={note} hotelId="5EL" test={false} group={{ name: null, logo: null }} /></MemoryRouter>);
    const cells = [...document.querySelector("[data-invoice-line-total]")!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells.slice(1, 6)).toEqual(["-4,000.00", "-500.00", "-3,500.00", "-87.50", "-87.50"]);
    const totals = document.querySelector("[data-invoice-totals]")!.textContent!;
    expect(totals).toContain("Total payable-₹3,675.00");
    expect(totals).not.toContain("Total payment");
    expect(screen.getByText("Credit Note No")).toBeTruthy();
    expect(document.querySelector("[data-invoice-remark]")!.textContent).toBe("Remark: Wrong rate");
  });

  /* LANE Z (the owner, 2 December: a live invoice printed half on one sheet,
     half on the next). jsdom lays nothing out, so the pages themselves are
     measured in headless Chrome (.local/z/print-measure.mjs) and the e-mailed
     PDF's in api/test; this holds the print rules that make them. */
  it("on paper: the block under the lines keeps with the last line, 15 mm to sign, the office on one line (lane Z)", () => {
    render(<MemoryRouter><InvoiceSheet data={INVOICE} hotelId="5EL" test={false}
      group={{ name: "Fidato Hotels", logo: null, office: { address: "1 Office Road, Pune", phone: null, email: null,
        website: "fidatohotels.com", instagram: null } } as never} /></MemoryRouter>);
    const css = document.querySelector("[data-invoice-sheet] > style")!.textContent!;
    expect(css).toContain("[data-invoice-line-total], [data-invoice-lower] { break-before: avoid; }");
    expect(css).toContain("[data-doc-signature] > div:first-child { height: 15mm; }");
    expect(css).toContain("[data-invoice-lines] { overflow: visible; }");
    /* Even spacing (lane Z2): the same margin on all four sides, one step between blocks. */
    expect(css).toContain("@page invoice { margin: 8mm;");
    expect(css).toContain("[data-invoice-sheet] > header ~ *, [data-invoice-lower] > * + *, [data-invoice-left] > * + * { margin-block: var(--gap) 0; }");
    /* The lines, then the block under them, whose signatures and foot it holds. */
    const lower = document.querySelector("[data-invoice-lines] + [data-invoice-lower]")!;
    expect(lower.classList).toContain("break-inside-avoid");
    expect(lower.querySelector("[data-invoice-signatures]")).not.toBeNull();
    expect(lower.querySelector("footer [data-invoice-office]")!.textContent).toBe("1 Office Road, Punefidatohotels.com");
  });

  /* THE RELEASE-28 AUDIT (2 December). */
  const nights = [line("Room 204 · night 1", "room", 2801, 140.05), line("Room 204 · night 2", "room", 2801, 140.05)];
  const column = (label: "SGST" | "CGST") => {
    const at = [...document.querySelectorAll("[data-invoice-lines] thead th")].findIndex((th) => th.textContent === label);
    const rows = [...document.querySelectorAll("[data-invoice-lines] tbody tr")];
    const num = (tr: Element) => Number(tr.querySelectorAll("td")[at]!.childNodes[0]!.textContent!.replace(/,/g, ""));
    const total = rows.find((tr) => tr.hasAttribute("data-invoice-line-total"))!;
    /* The Total row's first cell spans five columns. */
    const sum = rows.filter((tr) => tr.querySelector("[data-tax-cell]")).reduce((n, tr) => n + Math.round(num(tr) * 100), 0) / 100;
    return { sum, total: Number(total.querySelectorAll("td")[at - 4]!.textContent!.replace(/,/g, "")) };
  };

  it("a credit note's tax columns add up to its Total row, to the paisa (audit 1)", () => {
    const note: InvoiceDetail = {
      ...INVOICE, number: "5EL/2026-27/00022", creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021",
      lines: nights, taxableValue: -5602, cgst: { rate: 2.5, amount: -140.05 }, sgst: { rate: 2.5, amount: -140.05 },
      taxTotal: -280.1, total: -5882.1, payments: [],
    };
    render(<MemoryRouter><InvoiceSheet data={note} hotelId="5EL" test={false} group={{ name: null, logo: null }} /></MemoryRouter>);
    expect(column("CGST")).toEqual({ sum: -140.05, total: -140.05 });
    expect(column("SGST")).toEqual({ sum: -140.05, total: -140.05 });
  });

  it("the tax details add up to the invoice's CGST and SGST: the last rate takes the paisa (audit 4)", () => {
    const tiny: InvoiceDetail = {
      ...INVOICE, lines: [{ ...line("Tea", "food", 1, 0.05) }, { ...line("Laundry", "laundry", 0.5, 0.09), taxRate: 18 }],
      taxableValue: 1.5, cgst: { rate: null, amount: 0.07 }, sgst: { rate: null, amount: 0.07 }, taxTotal: 0.14, total: 1.64,
    };
    render(<MemoryRouter><InvoiceSheet data={tiny} hotelId="5EL" test={false} group={{ name: null, logo: null }} /></MemoryRouter>);
    const details = [...document.querySelector("[data-invoice-tax-details]")!.querySelectorAll("tbody tr")]
      .map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent!));
    const sum = (tax: string) => Math.round(details.filter((r) => r[0]!.startsWith(tax))
      .reduce((n, r) => n + Number(r[2]) * 100, 0)) / 100;
    expect([sum("CGST"), sum("SGST")]).toEqual([0.07, 0.07]);
  });

  it("a credit note names the date of the invoice it cancels (audit 6, CGST Rule 53(1A)(g))", () => {
    const note: InvoiceDetail = {
      ...INVOICE, number: "5EL/2026-27/00022", creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021",
      creditsDate: "17 Oct 2026", taxableValue: -3500, cgst: { rate: 2.5, amount: -87.5 },
      sgst: { rate: 2.5, amount: -87.5 }, taxTotal: -175, total: -3675,
    };
    render(<MemoryRouter><InvoiceSheet data={note} hotelId="5EL" test={false} group={{ name: null, logo: null }} /></MemoryRouter>);
    expect(screen.getByText(/It cancels tax invoice/).textContent)
      .toBe("This is a credit note. It cancels tax invoice 5EL/2026-27/00021 of 17 Oct 2026.");
  });

  it("the recipient's State with its GST state code (audit 7, CGST Rule 46(e))", () => {
    render(<MemoryRouter><InvoiceSheet data={{ ...INVOICE, recipient: { ...INVOICE.recipient, state: "Karnataka", stateCode: "29" } }}
      hotelId="5EL" test={false} group={{ name: null, logo: null }} /></MemoryRouter>);
    expect(value("State")).toBe("Karnataka (29)");
  });

  it("the test hotel's TEST · NOT VALID mark prints on the invoice's own page, never one of its own (audit 2)", () => {
    render(<MemoryRouter><InvoiceSheet data={INVOICE} hotelId="5EL" test group={{ name: null, logo: null }} /></MemoryRouter>);
    expect(document.querySelector("[data-invoice-sheet] > style")!.textContent).toContain("[data-test-document] { page: invoice; }");
  });

  it("splits each line's tax so the columns add up to the invoice's totals", () => {
    /* Two lines of 5 paise: each alone is CGST 3 / SGST 2, which would print
       CGST 0.06 over a total of 0.05. The last line takes the difference. */
    const split = splitByLine([{ taxAmount: 0.05 }, { taxAmount: 0.05 }], 0.05, 0.05);
    expect(split).toEqual([{ cgst: 0.03, sgst: 0.02 }, { cgst: 0.02, sgst: 0.03 }]);
    const sum = (k: "cgst" | "sgst") => Math.round(split.reduce((n, s) => n + s[k], 0) * 100) / 100;
    expect([sum("cgst"), sum("sgst")]).toEqual([0.05, 0.05]);
  });
});

/* THE HOTEL'S STAMP (the owner's D14-14 to D14-16): over the authorised
   signatory's line; an issued bill's own, in force when it was issued, never
   today's; a proforma bill, not issued, today's; none, nothing at all. */
describe("the hotel's stamp on the sheet (D14-15, D14-16)", () => {
  const TODAY = "data:image/svg+xml;base64,PHN2Zy8+";
  const group = { name: null, logo: null, stamp: TODAY };
  const sheet = (data: InvoiceDetail, proforma?: Parameters<typeof InvoiceSheet>[0]["proforma"]) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <InvoiceSheet data={data} hotelId="5EL" test={false} group={group} {...(proforma ? { proforma } : {})} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const stamp = () => document.querySelector("[data-invoice-signatures] [data-bill-stamp]");

  it("prints the issued invoice's own stamp over the hotel's line, none for one issued before any, and today's on a proforma", () => {
    const { rerender } = render(sheet({ ...INVOICE, stamp: { type: "image/png", data: "iVBORw0KGgo=" } }));
    expect(stamp()?.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(stamp()!.parentElement!.textContent).toContain("Authorised signatory");
    expect(stamp()!.parentElement!.textContent).not.toContain("Guest's signature");
    /* Issued before the hotel had a stamp: none, though one is in force today. */
    rerender(sheet({ ...INVOICE, stamp: null }));
    expect(stamp()).toBeNull();
    rerender(sheet(INVOICE, { when: "11 Oct - 12 Oct", vat: [], after: [], due: 0 }));
    expect(stamp()?.getAttribute("src")).toBe(TODAY);
  });
});
