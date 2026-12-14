import PDFDocument from "pdfkit";
import type { InvoiceFacts } from "../finance/index.ts";
import { inr, TEST_MARK } from "../../reportRender.ts";
import type { SendableFile } from "../../sending.ts";
import type { Client } from "../../db.ts";
import { plain } from "./voucherDocument.ts";

/* ══════════════════════════════════════════════════════════════════
   THE TAX INVOICE, AS A PDF FOR THE GUEST (D27-252, D27-261)

   The invoice the desk prints is drawn by the browser (finance's
   Invoice page). Sending it needs it as a file, so it is drawn here from
   the SAME facts - finance's `invoiceFacts`, the one query the screen's
   route reads - as the SAME document (the owner's D27-343, "one PDF", A4):
   the printed page's sections in its order, in Fidato's document style
   (the voucher's colours), with one logo - the hotel's, else the group's
   (lane Z2) - and the group's office. Since lane I (the owner, 2 December) both follow the
   structure of the hotel's eZee invoice: the head, the facts in its order,
   the lines, words and payments beside the ladder, the tax details, the
   remark, the foot with page n of m. A tax invoice only: credit notes are never sent (Q6),
   and an invoice since credited is not owed (193).

   Plain text the PDF's own fonts can draw, as the voucher's: "INR 12,345.00",
   no rupee sign.
   ══════════════════════════════════════════════════════════════════ */

const FOOD = ["food", "beverage", "minibar"];
const money = (n: number) => `INR ${inr(n)}`;

/* ── A copy of src/lib/format.ts's amountInWords (the API never imports
   web code); api/test holds the two to the same answers.
   ponytail: duplicated helper - one shared package if a third caller appears. */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
  "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const underHundred = (n: number) => (n < 20 ? ONES[n]! : [TENS[Math.floor(n / 10)]!, ONES[n % 10]!].filter(Boolean).join(" "));
const underThousand = (n: number) => {
  const h = Math.floor(n / 100);
  const rest = underHundred(n % 100);
  return !h ? rest : rest ? `${ONES[h]} Hundred ${rest}` : `${ONES[h]} Hundred`;
};

export function amountInWords(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const totalPaise = Math.round(Math.abs(value) * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10_000_000);
  const lakh = Math.floor((rupees % 10_000_000) / 100_000);
  const thousand = Math.floor((rupees % 100_000) / 1_000);
  const rest = rupees % 1_000;
  if (crore) parts.push(`${underThousand(crore)} Crore`);
  if (lakh) parts.push(`${underThousand(lakh)} Lakh`);
  if (thousand) parts.push(`${underThousand(thousand)} Thousand`);
  if (rest) parts.push(underThousand(rest));
  const words = `${parts.length ? parts.join(" ") : "Zero"} ${rupees === 1 ? "Rupee" : "Rupees"}`;
  const all = paise ? `${words} and ${underHundred(paise)} ${paise === 1 ? "Paisa" : "Paise"}` : words;
  return `${value < 0 ? "Minus " : ""}${all} Only`;
}

/** The tax by rate, summed from what was posted - as the printed invoice's
    (a copy of its rateWise): the last band takes the paisa that keeps the CGST
    rows equal to the invoice's own CGST (audit 4, 2 December). */
export function rateWise(
  lines: { taxRate: number; amount: number; taxAmount: number }[], cgstTotal: number, sgstTotal: number,
) {
  const bands = new Map<number, { rate: number; taxable: number; tax: number; half: number }>();
  for (const l of lines) {
    const b = bands.get(l.taxRate) ?? { rate: l.taxRate, taxable: 0, tax: 0, half: 0 };
    b.taxable += l.amount;
    b.tax += l.taxAmount;
    bands.set(l.taxRate, b);
  }
  for (const b of bands.values()) {
    b.taxable = Math.round(b.taxable * 100) / 100;
    b.tax = Math.round(b.tax * 100) / 100;
    b.half = Math.ceil(Math.round(b.tax * 100) / 2) / 100;
  }
  const out = [...bands.values()].sort((a, b) => a.rate - b.rate);
  const p = (n: number) => Math.round(n * 100);
  const last = out[out.length - 1];
  if (last && out.reduce((n, b) => n + p(b.tax), 0) === p(cgstTotal) + p(sgstTotal)) {
    last.half = (p(cgstTotal) - out.slice(0, -1).reduce((n, b) => n + p(b.half), 0)) / 100;
  }
  return out;
}

/** Each line's CGST and SGST, as the printed invoice splits them (a copy of
    src/modules/finance/pages/Invoice.tsx's splitByLine - the API never imports
    web code): CGST the odd paisa; the last line takes what keeps each column
    equal to the invoice's stored total.
    ponytail: duplicated helper, as amountInWords above. */
export function splitByLine(
  lines: { taxAmount: number }[], cgstTotal: number, sgstTotal: number,
): { cgst: number; sgst: number }[] {
  const out = lines.map((l) => {
    const p = Math.round(l.taxAmount * 100);
    const c = Math.ceil(p / 2);
    return { cgst: c, sgst: p - c };
  });
  const sum = (k: "cgst" | "sgst") => out.reduce((n, x) => n + x[k], 0);
  const wantC = Math.round(cgstTotal * 100);
  const wantS = Math.round(sgstTotal * 100);
  const last = out[out.length - 1];
  if (last && sum("cgst") + sum("sgst") === wantC + wantS) {
    const d = wantC - sum("cgst");
    last.cgst += d;
    last.sgst -= d;
  }
  return out.map((x) => ({ cgst: x.cgst / 100, sgst: x.sgst / 100 }));
}

/** The hotel's and the group's logos (PNG only: pdfkit draws no SVG - the
    voucher's rule) and the group's name and office, for the masthead and the
    foot (D27-343). Each null where not set. */
export interface InvoiceBrand {
  groupName: string | null;
  hotelLogoPng: string | null;
  groupLogoPng: string | null;
  office: { address: string | null; phone: string | null; email: string | null;
            website: string | null; instagram: string | null } | null;
}
export const NO_BRAND: InvoiceBrand = { groupName: null, hotelLogoPng: null, groupLogoPng: null, office: null };

export async function invoiceBrand(client: Client, hotelId: string): Promise<InvoiceBrand> {
  const { rows } = await client.query<Record<string, string | null>>(
    `select gs.name,
            case when gs.logo_type = 'image/png' then encode(gs.logo, 'base64') end as group_logo,
            gs.office_address, gs.phone, gs.email, gs.website, gs.instagram,
            (select case when l.logo_type = 'image/png' then encode(l.logo, 'base64') end
               from hotel_logos l where l.hotel_id = $1) as hotel_logo
       from (select 1) one left join group_settings gs on true`,
    [hotelId]);
  const r = rows[0] ?? {};
  const png = (v: string | null | undefined) => (v ? v.replace(/\s/g, "") : null);
  return {
    groupName: r["name"] ?? null,
    hotelLogoPng: png(r["hotel_logo"]), groupLogoPng: png(r["group_logo"]),
    office: { address: r["office_address"] ?? null, phone: r["phone"] ?? null, email: r["email"] ?? null,
              website: r["website"] ?? null, instagram: r["instagram"] ?? null },
  };
}

/* Fidato's document colours (the voucher's, the CRS's). */
const INK = "#142B3A";
const ORANGE = "#FE611F";
const GREY = "#67737E";
const LINE = "#DFE3E6";
const WASH = "#FAFBFB";
const PEACH = "#FFF6F1";
/** The stamp's box, 30 mm in points (D14-14). */
const STAMP = 85;

/** THE SAME INVOICE AS THE PRINTED ONE (the owner's D27-343: "one PDF", A4):
    the printed page's sections in its order - the masthead with one logo,
    the hotel's contacts with GSTIN and PAN, the stay in two columns, every
    line with its SAC and taxes, words, payments and tax by rate beside the
    totals, who checked the guest in and out, two signatures, the group's
    office at the foot. Helvetica, so WinAnsi: "INR", never the rupee sign
    (plain()). One page for a bill of up to about eight lines and three
    payments (lane Z); a longer one runs onto the next page a row at a time,
    and everything under the lines stays together, with the last line.
    As the printed sheet since lane Z2 (the owner, 2 December): the same 8 mm
    margin on all four sides and one step, G, between the blocks; the facts'
    and the ladder's labels bold, their values regular; the hotel's address
    in a compact block; the Company row only when it is not the Bill To. */
export async function invoicePdf(given: InvoiceFacts, test = false, brand: InvoiceBrand = NO_BRAND): Promise<Buffer> {
  /* D27-296 (8): a test hotel's invoice is not a valid one, and carries no
     GSTIN - neither the hotel's nor the company's it is made out to - and so
     no PAN. */
  const f: InvoiceFacts = test
    ? { ...given, supplier: { ...given.supplier, gstin: null, pan: null, legalName: null }, recipient: { ...given.recipient, gstin: null } }
    : given;
  /* bufferPages: "Page n of m" is written on every page once all are drawn. */
  const pdf = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: plain(`Tax Invoice ${f.number}`) } });
  const chunks: Buffer[] = [];
  pdf.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok) => pdf.on("end", () => ok(Buffer.concat(chunks))));
  pdf.page.margins.bottom = -100000;

  const PH = pdf.page.height;
  /* 8 mm, as the printed sheet's @page. */
  const M = 23;
  /* The one step between blocks (the printed sheet's --gap, 2 mm). */
  const G = 6;
  const R = pdf.page.width - M;
  const W = R - M;
  const isCreditNote = f.creditsInvoiceId !== null;
  const sign = (n: number) => (isCreditNote ? -n : n);
  const fig = (n: number) => inr(n || 0);
  /* "11 Oct 2026", as the printed page writes a day. */
  const day = (iso: string | null | undefined) => (iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "-");
  const text = (value: unknown, x: number, y: number, o: {
    size?: number; color?: string; bold?: boolean; align?: "left" | "right" | "center"; width?: number;
  } = {}) => {
    const { size = 8.5, color = INK, bold = false, align = "left", width = W } = o;
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
    if (!dry) pdf.text(plain(value), x, y, { width, align });
    return pdf.heightOfString(plain(value), { width });
  };
  const label = (value: string, x: number, y: number, o: { width?: number; align?: "left" | "right" } = {}) =>
    text(value.toUpperCase(), x, y, { size: 6.2, color: GREY, bold: true, ...o });
  const rule = (y: number, color = LINE, width = 0.6, x1 = M, x2 = R) => {
    if (!dry) pdf.moveTo(x1, y).lineTo(x2, y).lineWidth(width).strokeColor(color).stroke();
  };
  /** True while the foot is only measured (see `tail`): nothing is drawn. */
  let dry = false;
  let y = M;
  /** The page being drawn on, from 0. */
  let page = 0;
  /** A new page when `need` does not fit; true when one was begun. Never
      while only measuring. */
  const room = (need: number) => {
    if (dry || y + need <= PH - M) return false;
    pdf.addPage({ size: "A4", margin: 0 });
    pdf.page.margins.bottom = -100000;
    y = M;
    page += 1;
    return true;
  };
  /** A run's height, as `text` would draw it. */
  const measure = (value: unknown, width: number, size: number, bold = false) =>
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).heightOfString(plain(value), { width });

  /* ── The masthead: ONE logo, the hotel's own else the group's (the owner,
     2 December: "keep just one logo"), the hotel, "by" the group; the document ── */
  let ly = y;
  const logo = brand.hotelLogoPng ?? brand.groupLogoPng;
  if (logo) {
    try { pdf.image(Buffer.from(logo, "base64"), M, y, { fit: [100, 22] }); ly += 25; } catch { /* not a picture: left out */ }
  }
  ly += text(f.supplier.name ?? "-", M, ly, { size: 15, bold: true, width: W - 170 });
  if (brand.groupName) ly += text(`by ${brand.groupName}`, M, ly + 1, { size: 8, color: GREY, bold: true, width: W - 170 }) + 1;
  const tx = R - 150;
  let ty = Math.max(y, ly - 46);
  const titleTop = ty;
  ty += text(test ? TEST_MARK : isCreditNote ? "CREDIT NOTE" : "TAX INVOICE", tx + 9, ty,
    { size: 11.5, bold: true, color: test ? ORANGE : INK, width: 141 });
  ty += text(f.number ?? "-", tx + 9, ty + 1, { size: 8, color: GREY, width: 141 }) + 1;
  /* No copy line on the e-mailed PDF (the owner, 5 December 2026, release 38). */
  pdf.rect(tx, titleTop, 3, ty - titleTop).fill(ORANGE);
  y = Math.max(ly, ty) + G;
  pdf.rect(M, y, W, 2.2).fill(ORANGE);
  y += 3;
  rule(y);
  y += G;

  /* ── The hotel: GSTIN and PAN, where, how to reach it (the eZee head) ── */
  /* The place once, as the printed page (src/modules/finance/place.ts): an
     address that names its city is complete. */
  const named = f.supplier.city && (f.supplier.address ?? "").toLowerCase().includes(f.supplier.city.toLowerCase());
  const place = named ? "" : [f.supplier.city, f.supplier.state].filter(Boolean).join(", ");
  const contact = [f.supplier.phone && `Phone: ${f.supplier.phone}`, f.supplier.email && `E-mail: ${f.supplier.email}`,
    f.supplier.website && `URL: ${f.supplier.website}`].filter(Boolean).join("; ");
  /* Compact (the owner, 2 December): where it is and how to reach it wrap
     inside 60% of the page; its GSTIN and PAN on the right, under the title. */
  let hy = y;
  for (const line of [[f.supplier.address, place].filter(Boolean).join(", "), contact].filter(Boolean)) {
    hy += text(line, M, hy, { size: 7.6, color: GREY, width: W * 0.6 });
  }
  let gy = y;
  if (!test) {
    /* The name on the GST certificate, as issued (296); none: as before. */
    if (f.supplier.legalName) gy += text(`Legal name: ${f.supplier.legalName}`, R - 160, gy, { size: 7.6, bold: true, width: 160, align: "right" });
    gy += text(`GSTIN No: ${f.supplier.gstin ?? "-"}`, R - 160, gy, { size: 7.6, bold: true, width: 160, align: "right" });
    if (f.supplier.pan) gy += text(`PAN: ${f.supplier.pan}`, R - 160, gy, { size: 7.6, bold: true, width: 160, align: "right" });
  }
  y = Math.max(hy, gy) + G;

  /* ── A credit note's panel, as the screen's ── */
  const panel = (words: string) => {
    const h = pdf.font("Helvetica").fontSize(8.5).heightOfString(plain(words), { width: W - 20 }) + 12;
    pdf.rect(M, y, W, h).lineWidth(0.6).fillAndStroke(PEACH, LINE);
    pdf.rect(M, y, 3, h).fill(ORANGE);
    text(words, M + 10, y + 6, { width: W - 20 });
    y += h + G;
  };
  /* Its reason is its Remark, below. */
  /* With the date of the invoice it cancels (CGST Rule 53(1A)(g); audit 6). */
  if (isCreditNote) panel(`This is a credit note. It cancels tax invoice ${f.creditsNumber ?? "-"}${f.creditsDate ? ` of ${f.creditsDate}` : ""}.`);
  if (!isCreditNote && f.creditedBy) panel(`Cancelled. Credit note ${f.creditedBy} was issued against this invoice.`);

  /* ── The facts in two columns, in the eZee invoice's order ── */
  const st = f.stay ?? null;
  const hasFood = f.lines.some((l) => FOOD.includes(l.category));
  type Row = [string, string];
  const left: Row[] = [
    ...(st ? [["Folio No. / Res No", `${st.billNo ?? "-"} / ${st.reference}`]] as Row[] : []),
    [isCreditNote ? "Credit Note No" : "Invoice No", f.number ?? "-"],
    ...(st ? [["Guest Name", st.guest]] as Row[] : []),
    ["Bill To", f.recipient.name ?? "-"],
    /* A row with nothing in it is not printed (the owner, 5 December), as on
       the printed sheet; none of the GSTIN on a test hotel's. */
    ...(f.recipient.address ? [["Bill To Address", f.recipient.address]] as Row[] : []),
    /* With its GST state code (Rule 46(e); audit 7). */
    ...(f.recipient.state ? [["State", `${f.recipient.state}${f.recipient.stateCode ? ` (${f.recipient.stateCode})` : ""}`]] as Row[] : []),
    ...(!test && f.recipient.gstin ? [["Bill To GSTIN No", f.recipient.gstin]] as Row[] : []),
    ...(st ? [["Source", st.source ?? "-"]] as Row[] : []),
    /* With the hotel's GST state code, its GSTIN's first two digits. */
    ["Place of supply", `${f.placeOfSupply ?? "-"}${f.supplier.gstin ? ` (${f.supplier.gstin.slice(0, 2)})` : ""}`],
    ...(hasFood ? [["FSSAI licence", f.supplier.fssai ?? "-"]] as Row[] : []),
  ];
  const right: Row[] = [
    ...(st ? [["G.R. Card No", st.grCardNo == null ? "-" : String(st.grCardNo)]] as Row[] : []),
    [isCreditNote ? "Date of Credit Note" : "Date of Invoice", f.issuedAt ?? "-"],
    ...(st ? [
      ["Room", `${st.roomType} / ${st.room ?? "-"}`],
      ["No of Person", `${st.adults} (A) / ${st.children} (C)`],
      ["Rate Type", st.plan ?? "-"],
      ["No of Nights", st.nights === 0 ? "Day use" : String(st.nights)],
      ["Date of Arrival", st.arrival], ["Date of Departure", st.departure],
      ["TA Voucher No", st.taVoucher ?? ""],
    ] as Row[] : []),
  ];
  const half = W / 2;
  /* The left column wider (1.4 : 1, as the printed sheet since lane Z): its
     company and address are the long ones; the right holds short facts. */
  const split = Math.round(W * 1.4 / 2.4);
  /* Each label bold in a column of its own, its value regular beside it and
     wrapping there (the owner, 2 December: "make the sub headings bold, keep
     proper spacing"). */
  const facts = (rows: [string, string][], x: number, top: number, width: number) => {
    let fy = top;
    for (const [k, v] of rows) {
      text(k, x, fy, { size: 8, bold: true, width: 84 });
      fy += Math.max(text(v, x + 88, fy, { size: 8, width: width - 98 }), 9.4) + 2;
    }
    return fy;
  };
  const factsTop = y;
  const bottom = Math.max(facts(left, M, y, split), facts(right, M + split + 10, y, W - split));
  pdf.moveTo(M + split, factsTop).lineTo(M + split, bottom).lineWidth(0.6).strokeColor(LINE).stroke();
  y = bottom - 2 + G;
  y += text(f.sacCode === "996311"
    ? "Accommodation is supplied at the property's location - IGST Act s.12(3)(b) - so this supply is intra-state."
    : "A function at the property is supplied at the property's location - IGST Act s.12(3)(c) - so this supply is intra-state.",
  M, y, { size: 7.2, color: GREY }) + G;
  if (f.vatBill) y += text(`Alcohol on this stay is billed separately, under VAT: VAT bill ${f.vatBill}.`, M, y, { size: 8 }) + G;

  /* ── Every line ── */
  const cols: [string, number, "left" | "right"][] = [
    ["Sr No", 26, "left"], ["Particular", W - 415, "left"], ["HSN/SAC", 42, "left"], ["Qty", 22, "right"],
    ["Rate", 46, "right"], ["Total", 46, "right"], ["Discount", 42, "right"], ["Taxable", 48, "right"],
    ["SGST", 40, "right"], ["CGST", 40, "right"], ["IGST", 34, "right"], ["CESS", 29, "right"],
  ];
  const xs: number[] = [];
  cols.reduce((x, [, w]) => { xs.push(x); return x + w; }, M);
  const cell = (i: number, v: string, yy: number, o: { bold?: boolean; color?: string; size?: number } = {}) =>
    text(v, xs[i]! + (i === 0 ? 0 : 2), yy, { size: o.size ?? 7.4, bold: o.bold ?? false, color: o.color ?? INK,
      width: cols[i]![1] - (i === 0 ? 2 : 4), align: cols[i]![2] });
  const head = () => {
    cols.forEach(([t], i) => label(t, xs[i]! + (i === 0 ? 0 : 2), y, { width: cols[i]![1] - (i === 0 ? 2 : 4), align: cols[i]![2] }));
    y += 10;
    rule(y, INK, 1.2);
    y += 4;
  };
  const isDiscount = (c: string) => c === "discount";
  /* The lines' tax as posted, a credit note's totals stored negated: both in
     the lines' sign, or the paisa fix never applies (audit 1). */
  const halves = splitByLine(f.lines, sign(f.cgst.amount), sign(f.sgst.amount));
  const charges = f.lines.filter((l) => !isDiscount(l.category)).reduce((n, l) => n + l.amount, 0);
  const discount = -f.lines.filter((l) => isDiscount(l.category)).reduce((n, l) => n + l.amount, 0) || 0;
  const payments = isCreditNote ? [] : f.payments ?? [];
  const received = Math.round(payments.reduce((n, p) => n + p.amount, 0) * 100) / 100;
  /* No 0% row, as the printed sheet (audit 5). */
  const bands = rateWise(f.lines, sign(f.cgst.amount), sign(f.sgst.amount)).filter((b) => b.rate > 0);
  const LW = W - 230;
  const o = brand.office;
  const office = o ? [
    o.address,
    [o.phone && `Phone ${o.phone}`, o.email].filter(Boolean).join(" - "),
    [o.website, o.instagram && `Instagram ${o.instagram}`].filter(Boolean).join(" - "),
  ].filter(Boolean) as string[] : [];

  /* ── EVERYTHING UNDER THE LINES, as one block: their Total; the words, the
     payments and the tax details beside the ladder; the remark; the strip; the
     signatures; the group's office. Kept together on the last page and with
     the last line (lane Z; the owner, 2 December: no invoice printed half on
     one sheet and half on the next). Run `dry` first, it only measures. ── */
  const tail = () => {
    rule(y - 3, INK, 1.2);
    cell(4, "Total", y, { bold: true });
    /* The lines' sums take the document's sign; the stored figures carry their
       own (a credit note's are stored negated). */
    [sign(charges), sign(discount), f.taxableValue, f.sgst.amount, f.cgst.amount, 0, 0]
      .forEach((n, i) => cell(5 + i, fig(n), y, { bold: true }));
    y += 9 + G;

    /* Left: the amount in words, the payments and the tax details; right:
       the ladder (the eZee invoice's places). */
    const sectionTop = y;
    const sectionPage = page;
    label("Total payable amount", M, y);
    y += 8;
    y += text(amountInWords(f.total), M, y, { size: 8.4, width: LW }) + G;
    /* A table under the words: a row at a time, onto the next page with its
       header again when the page is full (audit 3: forty payments ran off
       the foot of the page). */
    const smallTable = (heads: [string, number, "left" | "right"][], rows: string[][], total?: string[]) => {
      let x = M;
      const at: number[] = heads.map(([, w]) => { const v = x; x += w; return v; });
      const all = [...rows, ...(total ? [total] : [])];
      const hs = all.map((r) => Math.max(...r.map((v, i) => measure(v, heads[i]![1] - 4, 7.6, r === total))));
      const heading = () => {
        heads.forEach(([t, w, a], i) => label(t, at[i]!, y, { width: w - 4, align: a }));
        /* Its rules span the table alone, clear of the ladder beside it. */
        y += 9; rule(y, INK, 1.2, M, x); y += 3;
      };
      room(12 + (hs[0] ?? 0) + 4);
      heading();
      all.forEach((r, n) => {
        const bold = r === total;
        if (room(hs[n]! + 1.5 + (bold ? 0 : 2.5))) heading();
        r.forEach((v, i) => text(v, at[i]!, y, { size: 7.6, bold, width: heads[i]![1] - 4, align: heads[i]![2] }));
        y += hs[n]! + 1.5;
        if (!bold) { rule(y, LINE, 0.6, M, x); y += 2.5; }
      });
      y += G;
    };
    if (payments.length) {
      smallTable([["Payment date", 70, "left"], ["Description", LW - 150, "left"], ["Amount", 80, "right"]],
        payments.map((p) => [day(p.date), p.description, fig(p.amount)]), ["", "Total", fig(received)]);
    }
    /* The tax by rate, one row per tax and rate. */
    smallTable([["Tax details", LW - 160, "left"], ["Taxable amount", 80, "right"], ["Tax amount", 80, "right"]],
      bands.flatMap((b) => [
        [`SGST @ ${fig(b.rate / 2)}%`, fig(sign(b.taxable)), fig(sign(b.tax - b.half))],
        [`CGST @ ${fig(b.rate / 2)}%`, fig(sign(b.taxable)), fig(sign(b.half))],
      ]));
    const leftEnd = y;
    /* The ladder beside the words, on the page they began on. */
    const leftPage = page;
    if (leftPage !== sectionPage) pdf.switchToPage(sectionPage);
    /* THE LADDER, the eZee invoice's, as the printed sheet's: a figure the
       system does not keep is a dash (no balance transferred onto an invoice,
       no flat discount apart from the discount lines); the invoice is never
       rounded (D27-317), so its Adjustment is 0.00; Other tax is what the
       stored total holds beyond the taxable value and the CGST and SGST. */
    const TX = R - 210;
    let yy = sectionTop;
    /* Each rung's label bold, its figure regular, as the facts (lane Z2);
       the total keeps its weight. */
    const total = (k: string, v: string, o: { strong?: boolean; quiet?: boolean } = {}) => {
      text(k, TX, yy, { size: o.strong ? 10 : 8.4, bold: true, width: 110 });
      text(v, TX + 110, yy, { size: o.strong ? 11 : 8.4, bold: o.strong ?? false, color: o.quiet ? GREY : INK, width: 100, align: "right" });
      yy += o.strong ? 15 : 11.2;
    };
    const otherTax = Math.round((f.total - f.taxableValue - f.cgst.amount - f.sgst.amount) * 100) / 100;
    total("Total charges", money(sign(charges)));
    total("Total discount", money(sign(discount) || 0));
    total("Total SGST", money(f.sgst.amount));
    total("Total CGST", money(f.cgst.amount));
    total("Total IGST", money(0));
    total("Total other tax", money(otherTax || 0));
    total("Total balance transfer", "-");
    total("Total", money(f.total));
    total("Flat discount", "-");
    total("Adjustment", money(0));
    rule(yy, INK, 1.2, TX, R);
    yy += 4;
    total("Total payable", money(f.total), { strong: true });
    if (!isCreditNote) {
      total("Total payment", money(received), { quiet: true });
      total("Balance", money(Math.round((f.total - received) * 100) / 100 || 0), { quiet: true });
    }
    if (dry) ladderEnd = yy;
    if (leftPage !== sectionPage) pdf.switchToPage(leftPage);
    y = (leftPage === sectionPage ? Math.max(leftEnd - G, yy) : leftEnd - G) + G;

    /* The remark, the strip, the signatures and the office: together, on a
       page of their own when this one cannot hold them. */
    if (dry) footFrom = y;
    room(FOOT);
    /* The remark. */
    text("Remark:", M, y, { size: 7.6, bold: true, width: 40 });
    y += Math.max(text(isCreditNote ? f.reason ?? "" : "", M + 40, y, { size: 7.6, width: W - 40 }), 9) + G;

    /* The foot: the currency, who checked the guest in and out, who issued
       it, when it was drawn - the washed strip; page n of m at each page's foot. */
    const strip = [
      [isCreditNote ? "This credit note is in" : "This invoice is in", "INR"],
      ...(st ? [["Reception (C/I)", st.checkedInBy ?? "-"], ["Cashier (C/O)", st.checkedOutBy ?? "-"]] : []),
      ["Issued by", f.issuedBy ?? "-"], ["Printed", f.printedAt ?? "-"],
    ];
    const cw = W / strip.length;
    if (!dry) pdf.rect(M, y, W, 25).lineWidth(0.6).fillAndStroke(WASH, LINE);
    strip.forEach(([k, v], i) => {
      if (i > 0 && !dry) pdf.moveTo(M + cw * i, y).lineTo(M + cw * i, y + 25).lineWidth(0.6).strokeColor(LINE).stroke();
      label(k!, M + cw * i + 8, y + 4.5, { width: cw - 16 });
      text(v, M + cw * i + 8, y + 12.5, { size: 8.6, bold: true, width: cw - 16 });
    });
    /* The two signatures, the guest's and the hotel's (Rule 46): 15 mm to sign
       in over each line, its label under it (the owner, 2 December). */
    y += 25 + G + 42.5;
    rule(y, INK, 0.6, M, M + 200);
    text("Guest's signature", M, y + 4, { size: 7.6, bold: true, width: 200 });
    rule(y, INK, 0.6, R - 200, R);
    text(`For ${f.supplier.legalName ?? f.supplier.name ?? "-"} - Authorised signatory`, R - 200, y + 4, { size: 7.6, bold: true, width: 200 });
    /* THE HOTEL'S STAMP (D14-15): about 30 mm, its foot at the label's, 4 mm
       in from the right, over the signatory's line as a hand stamp - the one
       in force when the invoice was issued (D14-16), as the printed sheet.
       Drawn over what is there, so nothing moves and a one-page invoice stays
       one. A PNG only: pdfkit draws no SVG (the logo's rule). */
    if (!dry && f.stamp?.type === "image/png") {
      try {
        pdf.image(Buffer.from(f.stamp.data, "base64"), R - STAMP - 11, y + 13 - STAMP,
          { fit: [STAMP, STAMP], align: "right", valign: "bottom" });
      } catch { /* not a picture: left out */ }
    }
    y += 13 + G;

    /* The group's office at the foot (D27-215), as the voucher's. */
    rule(y, INK, 1.6);
    y += 4;
    text((brand.groupName ?? f.supplier.name ?? "-").toUpperCase(), M, y, { size: 7.2, bold: true, width: half });
    if (!test) text(`GSTIN ${f.supplier.gstin ?? "-"}`, M + half, y, { size: 7.2, color: GREY, width: half, align: "right" });
    y += 8.5;
    /* The office in one run, as the printed sheet since lane Z. */
    y += text((office.length ? office : [f.supplier.address ?? ""]).join("  -  "), M, y, { size: 7, color: GREY, width: W });
    y += 4;
    y += text(`A computer-generated document, series ${f.finYear ?? "-"}. An issued tax invoice is not amended: `
      + "any correction is a credit note with its own number.", M, y, { size: 7, color: GREY, align: "center" });
  };
  /* Measured by the dry run: where the ladder ends and where the foot begins. */
  let ladderEnd = 0;
  let footFrom = 0;
  let FOOT = 0;
  dry = true;
  const from = y;
  tail();
  const TAIL = y - from;
  FOOT = y - footFrom;
  /* What must go with the last line: the whole block when a page can hold it;
     else its head - the Total row, the words and the ladder - and the rest
     (the payments, the tax details) breaks a row at a time (audit 3). */
  const HEAD = ladderEnd - from;
  const fresh = PH - 2 * M - 14;
  const keep = (rowH: number) => (rowH + TAIL <= fresh ? TAIL : HEAD);
  y = from;
  dry = false;

  head();
  f.lines.forEach((l, i) => {
    /* A long bill's next page repeats the columns' names; the last line goes
       over with the block under it when the two do not fit here. Each row as
       tall as its description wraps (audit 3), not a fixed 20 pt. */
    const rowH = Math.max(measure(l.description, cols[1]![1] - 4, 7.4, true) + 7.6, 16.4) + 1 + 2.5;
    if (room(rowH + (i === f.lines.length - 1 ? keep(rowH) : 0))) head();
    const off = isDiscount(l.category);
    const pct = `${fig(l.taxRate / 2)} %`;
    cell(0, String(i + 1), y, { color: GREY });
    const h = cell(1, l.description, y, { bold: true });
    text(day(l.date), xs[1]! + 2, y + h, { size: 6.4, color: GREY, width: cols[1]![1] - 4 });
    cell(2, l.sac ?? "-", y, { color: GREY });
    cell(3, "1", y);
    cell(4, off ? "-" : fig(sign(l.amount)), y);
    cell(5, off ? "-" : fig(sign(l.amount)), y);
    cell(6, fig(off ? sign(-l.amount) : 0), y);
    cell(7, fig(sign(l.amount)), y, { bold: true });
    cell(8, fig(sign(halves[i]!.sgst)), y); cell(8, pct, y + 8.6, { size: 6.4, color: GREY });
    cell(9, fig(sign(halves[i]!.cgst)), y); cell(9, pct, y + 8.6, { size: 6.4, color: GREY });
    cell(10, "0.00", y); cell(10, "0.00 %", y + 8.6, { size: 6.4, color: GREY });
    cell(11, "0.00", y);
    y += Math.max(h + 7.6, 16.4) + 1;
    rule(y);
    y += 2.5;
  });
  if (f.lines.length === 0) {
    y += text("No chargeable lines.", M, y, { color: GREY }) + 4;
    room(keep(0));
  }
  tail();

  const { start, count } = pdf.bufferedPageRange();
  for (let p = start; p < start + count; p += 1) {
    pdf.switchToPage(p);
    text(`Page ${p - start + 1} of ${count}`, M, PH - M + 7, { size: 7, color: GREY, align: "right" });
  }
  pdf.end();
  return done;
}

/** The invoice as a file to go with its message. */
export async function invoiceFile(f: InvoiceFacts, test = false, brand: InvoiceBrand = NO_BRAND): Promise<SendableFile> {
  return {
    name: `Invoice-${(f.number ?? "").replace(/[^A-Za-z0-9-]/g, "-")}.pdf`,
    contentType: "application/pdf",
    bytes: await invoicePdf(f, test, brand),
  };
}
