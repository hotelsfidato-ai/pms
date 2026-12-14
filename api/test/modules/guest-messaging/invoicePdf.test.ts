import { describe, it, expect } from "vitest";
import zlib from "node:zlib";
/* A stream's last byte may itself be a newline, which the trim takes:
   inflate what is there rather than throw and lose the page (lane Z2). */
const INFLATE = { finishFlush: zlib.constants.Z_SYNC_FLUSH };
import { invoicePdf, NO_BRAND, type InvoiceBrand } from "../../../src/modules/guest-messaging/invoiceDocument.ts";

/* ══════════════════════════════════════════════════════════════════
   THE E-MAILED INVOICE IS THE PRINTED ONE (the owner's D27-343: "one PDF",
   A4, Fidato's design, one logo - the hotel's, else the group's, lane Z2)

   The guest's PDF carries what the desk's printed invoice carries: the logo
   (PNG), the stay, every line with its taxes, who checked the guest in and
   out, the two signatures, and the group's office at the foot - on one A4
   page for an ordinary stay.
   ══════════════════════════════════════════════════════════════════ */

/** The text a PDF draws, from its deflated streams (testHotels.test.ts's).
    ponytail: copied - a shared test helper if a third test reads PDFs. */
function pdfText(pdf: Buffer): string {
  const s = pdf.toString("latin1");
  const runs: string[] = [];
  let at = 0;
  while ((at = s.indexOf("stream", at)) >= 0) {
    const start = s.indexOf("\n", at) + 1;
    const end = s.indexOf("endstream", start);
    if (end < 0) break;
    try {
      const body = zlib.inflateSync(Buffer.from(s.slice(start, end).replace(/\r?\n$/, ""), "latin1"), INFLATE)
        .toString("latin1");
      for (const m of body.matchAll(/\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g)) {
        const hex = m[1] !== undefined
          ? [...m[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]).join("")
          : m[2]!;
        runs.push(Buffer.from(hex, "hex").toString("latin1"));
      }
    } catch { /* not a deflated stream: an image, a font */ }
    at = end + "endstream".length;
  }
  return runs.join(" ");
}

/** Each text run with its baseline, in PDF points from the page's foot
    (pdfkit writes "1 0 0 1 x y Tm" before each run). */
function placed(pdf: Buffer): { y: number; text: string }[] {
  const s = pdf.toString("latin1");
  const out: { y: number; text: string }[] = [];
  let at = 0;
  while ((at = s.indexOf("stream", at)) >= 0) {
    const start = s.indexOf("\n", at) + 1;
    const end = s.indexOf("endstream", start);
    if (end < 0) break;
    try {
      const body = zlib.inflateSync(Buffer.from(s.slice(start, end).replace(/\r?\n$/, ""), "latin1"), INFLATE).toString("latin1");
      for (const m of body.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm[^[]*\[([^\]]*)\]\s*TJ/g)) {
        out.push({ y: Number(m[1]), text: Buffer.from([...m[2]!.matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]).join(""), "hex").toString("latin1") });
      }
    } catch { /* not a deflated stream */ }
    at = end + "endstream".length;
  }
  return out;
}

/* A real 4 x 2 PNG, without transparency (a transparent one is two images). */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAFElEQVR4nGP8lyjPAANMcBYDAwMAJP0BgnmrPW4AAAAASUVORK5CYII=";
const BRAND: InvoiceBrand = {
  groupName: "Fidato Hotels", hotelLogoPng: PNG, groupLogoPng: PNG,
  office: { address: "1 Office Road, Pune", phone: null, email: null, website: "fidatohotels.com", instagram: null },
};

const facts = {
  number: "5EL/2026-27/00021", finYear: "2026-27", issuedAt: "17 Oct 2026, 11:04", businessDate: "2026-10-11",
  placeOfSupply: "MH", sacCode: "996311", vatBill: null, issuedBy: "Asha",
  creditsInvoiceId: null, creditsNumber: null, reason: null, creditedBy: null,
  total: 4200, taxableValue: 4000, cgst: { rate: 2.5, amount: 100 }, sgst: { rate: 2.5, amount: 100 },
  supplier: { name: "5 Elements Akkalkot", address: "1 Ghat Road", city: "Akkalkot", state: "MH",
              gstin: "27ABCDE1234F1Z5", fssai: null, phone: "+91 2181 220 555", email: null, website: null, pan: "ABCDE1234F" },
  recipient: { name: "Ravi Iyer", address: "4 Lake Road, Pune", gstin: null, state: "Maharashtra" },
  printedAt: "17 Oct 2026, 11:06",
  lines: [{ description: "Room 204 - 1 night", category: "room", date: "2026-10-11", amount: 4000,
            taxRate: 5, taxAmount: 200, sac: "996311" }],
  stay: { reference: "FH-0007", grCardNo: 421, guest: "Ravi Iyer", roomType: "Deluxe", room: "204", adults: 2, children: 0,
          plan: "CP", nights: 1, arrival: "11 Oct 2026, 14:05", departure: "12 Oct 2026, 10:30",
          source: "MakeMyTrip", checkedInBy: "Meera", checkedOutBy: "Asha", billNo: 1, taVoucher: "NH7006553" },
  payments: [{ date: "2026-10-12", description: "Received - UPI", amount: 4200 }],
} as unknown as Parameters<typeof invoicePdf>[0];

const images = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe("the e-mailed tax invoice, as printed (D27-343)", () => {
  it("draws one logo, the stay, the taxes, who checked in and out, and the group's foot, on one A4 page", async () => {
    const pdf = await invoicePdf(facts, false, BRAND);
    const text = pdfText(pdf);
    /* The owner, 2 December: "keep just one logo" - the hotel's, else the group's. */
    expect(images(pdf), "one logo, though both are set").toBe(1);
    expect(images(await invoicePdf(facts, false, { ...BRAND, hotelLogoPng: null })), "the group's, when the hotel has none").toBe(1);
    expect(pages(pdf)).toBe(1);
    for (const words of ["TAX INVOICE", "by Fidato Hotels", "GSTIN No: 27ABCDE1234F1Z5", "PAN: ABCDE1234F", "Phone: +91 2181 220 555",
      "Folio No. / Res No", "1 / FH-0007", "G.R. Card No", "421", "Deluxe / 204", "No of Person", "2 (A) / 0 (C)",
      "Bill To Address", "4 Lake Road, Pune", "State", "Maharashtra", "MH (27)", "TA Voucher No", "NH7006553",
      "RECEPTION (C/I)", "Meera", "Guest's signature", "Authorised signatory", "FIDATO HOTELS", "1 Office Road, Pune",
      "11 Oct 2026", "Received - UPI"]) {
      expect(text, words).toContain(words);
    }
    /* The owner, 5 December: a row with nothing in it is not printed. */
    expect(text).not.toContain("Bill To GSTIN No");
  });

  it("follows the eZee invoice's sections in order: head, facts, lines, words, payments and tax details beside the ladder, remark, foot (lane I)", async () => {
    const text = pdfText(await invoicePdf(facts, false, BRAND));
    const order = ["GSTIN No:", "Folio No. / Res No", "Invoice No", "Guest Name", "Bill To", "Place of supply",
      "G.R. Card No", "Date of Invoice", "TA Voucher No", "SR NO", "HSN/SAC", "TOTAL PAYABLE AMOUNT", "Four Thousand Two Hundred Rupees",
      "PAYMENT DATE", "TAX DETAILS", "SGST @ 2.50%", "CGST @ 2.50%", "Total charges", "Total other tax", "Total balance transfer",
      "Flat discount", "Adjustment", "Total payable", "Total payment", "Balance", "Remark:", "THIS INVOICE IS IN", "PRINTED",
      "17 Oct 2026, 11:06", "Guest's signature", "Page 1 of 1"];
    let at = -1;
    for (const words of order) {
      const next = text.indexOf(words, at + 1);
      expect(next, `${words} after the one before`).toBeGreaterThan(at);
      at = next;
    }
    /* Each tax cell its amount and its rate. */
    expect(text).toContain("100.00 2.50 %");
  });

  it("a credit note (kept, never sent): its stored figures as stored, negated; its reason is the Remark", async () => {
    const note = { ...facts, number: "5EL/2026-27/00022", creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021",
      reason: "Wrong room rate", total: -4200, taxableValue: -4000,
      cgst: { rate: 2.5, amount: -100 }, sgst: { rate: 2.5, amount: -100 } } as typeof facts;
    const pdf = await invoicePdf(note, false, BRAND);
    const text = pdfText(pdf);
    expect(pages(pdf)).toBe(1);
    expect(text).toContain("CREDIT NOTE");
    expect(text).toContain("Credit Note No");
    expect(text).toContain("It cancels tax invoice 5EL/2026-27/00021.");
    expect(text.indexOf("Wrong room rate")).toBeGreaterThan(text.indexOf("Remark:"));
    /* It said INR 4,200.00 under lines of -4,000.00: the stored figure was negated twice. */
    expect(text).toContain("INR -4,200.00");
    expect(text).not.toContain("INR 4,200.00");
  });

  /* LANE Z (the owner, 2 December: a live invoice came out half on one sheet,
     half on the next). The worst one page must hold: a company with a long
     name and a three-line address, eight lines at two rates, three payments. */
  const room = (date: string, amount: number) =>
    ({ description: "Room 204 - Deluxe", category: "room", date, amount, taxRate: 5, taxAmount: amount * 0.05, sac: "996311" });
  const eight = {
    ...facts,
    recipient: { name: "Maharashtra State Electricity Distribution Company Limited (Solapur Circle)", gstin: "27AAECM2933K1ZB",
      address: "Prakashgad, Plot No. G-9, Anant Kanekar Marg, Station Road, Bandra (East), Mumbai 400051, near Bandra Kurla Complex, Maharashtra",
      state: "Maharashtra" },
    lines: [room("2026-10-08", 3500), room("2026-10-09", 3500), room("2026-10-10", 3500), room("2026-10-11", 3500),
      { description: "Restaurant - bill 1043", category: "food", date: "2026-10-09", amount: 1240, taxRate: 5, taxAmount: 62, sac: "996331" },
      { description: "Restaurant - bill 1071", category: "food", date: "2026-10-11", amount: 860, taxRate: 5, taxAmount: 43, sac: "996331" },
      { description: "Laundry", category: "laundry", date: "2026-10-10", amount: 420, taxRate: 18, taxAmount: 75.6, sac: "999712" },
      { description: "Airport transfer", category: "transport", date: "2026-10-12", amount: 1800, taxRate: 18, taxAmount: 324, sac: "996601" }],
    taxableValue: 18320, cgst: { rate: null, amount: 602.3 }, sgst: { rate: null, amount: 602.3 }, total: 19524.6,
    payments: [{ date: "2026-10-08", description: "Received - UPI", amount: 5000 },
      { date: "2026-10-10", description: "Received - Card", amount: 5000 },
      { date: "2026-10-12", description: "Transferred to city ledger", amount: 9524.6 }],
  } as typeof facts;

  it("the worst ordinary bill - a long company, eight lines at two rates, three payments - is one A4 page (lane Z)", async () => {
    const pdf = await invoicePdf(eight, false, BRAND);
    expect(pages(pdf)).toBe(1);
    const text = pdfText(pdf);
    for (const words of ["Bill To GSTIN No", "27AAECM2933K1ZB", "SGST @ 9.00%", "Transferred to city ledger", "Guest's signature",
      "Authorised signatory", "FIDATO HOTELS", "Page 1 of 1"]) expect(text, words).toContain(words);
    /* The company is the Bill To: never a Company row repeating it (lane Z2). */
    expect(placed(pdf).filter((r) => r.text === "Company")).toEqual([]);
    expect(text.split("Maharashtra State Electricity Distribution").length - 1, "the company's name once").toBe(1);
  });

  it("a longer bill breaks between lines, repeats their header, and takes its last line over with the totals (lane Z)", async () => {
    const lines = Array.from({ length: 20 }, (_, i) => room(`2026-10-${String(i + 1).padStart(2, "0")}`, 3500));
    const pdf = await invoicePdf({ ...eight, lines, taxableValue: 70000, cgst: { rate: 2.5, amount: 1750 },
      sgst: { rate: 2.5, amount: 1750 }, total: 73500 } as typeof facts, false, BRAND);
    expect(pages(pdf)).toBe(2);
    const text = pdfText(pdf);
    const secondHead = text.indexOf("SR NO", text.indexOf("SR NO") + 1);
    expect(secondHead, "the lines' header, again on the second page").toBeGreaterThan(0);
    expect(text.slice(secondHead, text.indexOf("TOTAL PAYABLE AMOUNT")), "the last line, between it and the totals")
      .toContain("Room 204 - Deluxe");
    expect(text).toContain("Page 2 of 2");
  });

  /* THE RELEASE-28 AUDIT (2 December). */
  it("a credit note's tax columns add up to its stored totals, to the paisa (audit 1)", async () => {
    const night = (date: string) => ({ ...room(date, 2801), taxAmount: 140.05 });
    const note = { ...facts, number: "5EL/2026-27/00022", creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021",
      lines: [night("2026-10-11"), night("2026-10-12")], total: -5882.1, taxableValue: -5602,
      cgst: { rate: 2.5, amount: -140.05 }, sgst: { rate: 2.5, amount: -140.05 } } as typeof facts;
    const cells = [...pdfText(await invoicePdf(note, false, BRAND)).matchAll(/(-?[\d,]+\.\d\d) 2\.50 %/g)].map((m) => Number(m[1]));
    expect(cells).toHaveLength(4);
    expect(Math.round((cells[0]! + cells[2]!) * 100) / 100, "SGST").toBe(-140.05);
    expect(Math.round((cells[1]! + cells[3]!) * 100) / 100, "CGST").toBe(-140.05);
  });

  it("a long wrapping last line and forty payments: nothing below the page's bottom margin, the signatures there (audit 3)", async () => {
    const long = { ...room("2026-10-12", 3500), description: "Airport transfer - Pune airport to the hotel, late arrival, "
      + "with a second stop at the railway station for the rest of the party and their luggage, waiting charges included" };
    const payments = Array.from({ length: 40 }, (_, i) => ({ date: "2026-10-12", description: `Received - UPI part ${i + 1}`, amount: 100 }));
    const pdf = await invoicePdf({ ...eight, lines: [...eight.lines, long], payments } as typeof facts, false, BRAND);
    const runs = placed(pdf);
    const low = runs.filter((r) => !/^Page \d+ of \d+$/.test(r.text) && r.y < 22);
    expect(low, "drawn under the 23 pt (8 mm) margin").toEqual([]);
    expect(runs.some((r) => r.text === "Guest's signature")).toBe(true);
    expect(runs.filter((r) => /^Received - UPI part/.test(r.text))).toHaveLength(40);
    expect(pages(pdf)).toBeGreaterThan(1);
  });

  it("the tax details add up to the stored CGST and SGST: the last rate takes the paisa (audit 4)", async () => {
    const tiny = { ...facts, lines: [{ ...room("2026-10-11", 1), taxAmount: 0.05 },
      { ...room("2026-10-11", 0.5), taxRate: 18, taxAmount: 0.09 }],
      taxableValue: 1.5, cgst: { rate: null, amount: 0.07 }, sgst: { rate: null, amount: 0.07 }, total: 1.64 } as typeof facts;
    const text = pdfText(await invoicePdf(tiny, false, BRAND));
    expect(text).toContain("SGST @ 2.50% 1.00 0.02 CGST @ 2.50% 1.00 0.03 SGST @ 9.00% 0.50 0.05 CGST @ 9.00% 0.50 0.04");
  });

  it("no 0% tax row, as the printed sheet (audit 5)", async () => {
    const free = { ...facts, lines: [...facts.lines, { ...room("2026-10-11", 0), description: "Welcome drink", taxRate: 0, taxAmount: 0 }] };
    const text = pdfText(await invoicePdf(free as typeof facts, false, BRAND));
    expect(text).toContain("SGST @ 2.50%");
    expect(text).not.toContain("@ 0.00%");
  });

  it("a credit note names the date of the invoice it cancels (audit 6, Rule 53(1A)(g))", async () => {
    const note = { ...facts, creditsInvoiceId: "i-1", creditsNumber: "5EL/2026-27/00021", creditsDate: "17 Oct 2026",
      total: -4200, taxableValue: -4000, cgst: { rate: 2.5, amount: -100 }, sgst: { rate: 2.5, amount: -100 } } as typeof facts;
    expect(pdfText(await invoicePdf(note, false, BRAND))).toContain("It cancels tax invoice 5EL/2026-27/00021 of 17 Oct 2026.");
  });

  it("the recipient's State with its GST state code (audit 7, Rule 46(e))", async () => {
    const coded = { ...facts, recipient: { ...facts.recipient, stateCode: "27" } } as typeof facts;
    expect(pdfText(await invoicePdf(coded, false, BRAND))).toContain("Maharashtra (27)");
  });

  it("without the group's settings: no logos, and the hotel's own name at the foot", async () => {
    const pdf = await invoicePdf(facts, false, NO_BRAND);
    expect(images(pdf)).toBe(0);
    expect(pdfText(pdf)).toContain("5 ELEMENTS AKKALKOT");
  });

  /* THE HOTEL'S STAMP (the owner's D14-14 to D14-16): the one the invoice was
     issued with (invoiceFacts' `stamp`), over the signatory's line; drawn
     over what is there, so nothing moves. A PNG only, as the logo. */
  it("prints the stamp it was issued with, moves nothing, and the worst ordinary bill stays one page (D14-15)", async () => {
    const pdf = await invoicePdf({ ...eight, stamp: { type: "image/png", data: PNG } } as typeof facts, false, BRAND);
    expect(images(pdf), "the logo and the stamp").toBe(2);
    expect(pages(pdf)).toBe(1);
    expect(placed(pdf), "every word where it was").toEqual(placed(await invoicePdf(eight, false, BRAND)));
    expect(images(await invoicePdf({ ...eight, stamp: null } as typeof facts, false, BRAND)), "none: the logo alone").toBe(1);
    expect(images(await invoicePdf({ ...eight, stamp: { type: "image/svg+xml", data: "PHN2Zy8+" } } as typeof facts, false, BRAND)),
      "an SVG stamp is not drawn").toBe(1);
  });
});
