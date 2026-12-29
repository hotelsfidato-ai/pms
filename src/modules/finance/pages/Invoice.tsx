import { useEffect, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useParams, Link } from "react-router";
import { format } from "date-fns";
import { Printer, ArrowLeft, FileDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { amountInWords, dateShort, moneyPrecise } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useSession } from "@/lib/session";
import { useDocumentTitle } from "@/lib/documentTitle";
import { saveInvoicePdf } from "@/lib/keptCopy";
import { printPage } from "@/lib/printPage";
import { useGroupSettings, logoSrc, type GroupSettings } from "@/modules/admin";
import {
  Button, Skeleton, ErrorState, DocPage, DocPanel, DocMasthead, DocParties, DocFacts, DocTotals,
  DocFooter, DocLabel, DocSignature, DOC_TH, toast,
} from "@/components/ui";
import { CreditNoteFlow } from "@/modules/finance/flows/CreditNoteFlow";
import { AddCompanyGstin } from "@/modules/finance/flows/AddCompanyGstin";
import { getInvoice, recordPrint, type InvoiceDetail } from "@/modules/finance/data/billing";
import { placeAfter } from "@/modules/finance/place";
import { SendInvoice, WhyInvoiceNotSent } from "@/modules/guest-messaging";
import { useIsTestHotel } from "@/lib/testHotel";
import { TestDocumentMark } from "@/components/app/TestHotel";
import { UpiQr, loadUpiQr } from "@/modules/finance/flows/UpiQr";

/* ══════════════════════════════════════════════════════════════════
   THE PRINTED TAX INVOICE

   The one artefact in this system a guest actually takes away. Until
   now an invoice existed as JSON and a row in a table, which is not
   an invoice — it is a record that one could be made.

   THE HOTEL'S OLD FOLIO INVOICE'S CONTENT, IN FIDATO'S DOCUMENT STYLE (the
   owner's D27-342 and D27-343, 17 October: their old system's PDF for what
   it says; "follow the design system of Fidato" for how it looks; one
   logo, the hotel's else the group's (lane Z2); the group's office at the foot; one A4
   document, the same one e-mailed - guest-messaging's invoiceDocument.ts
   draws it in the same order): the masthead; the hotel's contacts, GSTIN
   and PAN; the booking and the stay in two columns; every line with its
   SAC, quantity, rate, discount, taxable value and each tax; the amount
   in words, the payments and the tax by rate on the left, the totals on
   the right; who checked the guest in and out, and two signatures. Kept
   from before: "Tax Invoice" (until the CA says otherwise), the place of
   supply, the FSSAI licence on food, the VAT bill's number, the test
   hotel's mark, a credit note's panel.

   IN THE STRUCTURE OF THE HOTEL'S eZee INVOICE ("FolioInvoice15", the
   owner's 2 December, lane I: "the structure follows from this", the design
   stays Fidato's): 1. the title, the hotel, "GSTIN No: … , PAN: …", the
   address, "Phone: …; E-mail: …; URL: …"; 2. the facts in two columns in
   its order (Folio No. / Res No … Place of supply | G.R. Card No … TA
   Voucher No); 3. the lines, each tax its amount over its rate; 4. the
   amount in words and the payments left, the ladder right (Total charges …
   Balance); 5. the tax details by rate; 6. the remark; 7. the foot (the
   currency, who checked in and out, printed, page n of m), the signatures,
   the group's office. invoiceDocument.ts draws the same.

   WHAT RULE 46 OF THE CGST RULES REQUIRES ON THE PAGE

     supplier name, address and GSTIN
     a consecutive number, unique for the financial year
     date of issue
     recipient name and address, and GSTIN if registered
     HSN/SAC of the supply
     description, taxable value
     RATE AND AMOUNT of CGST and SGST, separately
     place of supply
     signature

   Every one of them is below, and every one comes from the invoice
   row rather than from the property as it stands today — because an
   invoice issued in April must keep saying what it said in April,
   even if the hotel's address changed in June. (The hotel's phone,
   e-mail and website are today's: how to reach it, not what it billed.)

   NOTHING IS COMPUTED HERE THAT THE LEDGER HOLDS. The taxable value, the
   two tax totals and the total are read, not recalculated. A line's CGST
   and SGST are its own tax split as the invoice split its total, so the
   columns add up to the totals printed under them (splitByLine).
   ══════════════════════════════════════════════════════════════════ */

/* The categories that are food on a stay's bill (FSS Act: food includes
   drink; alcohol is on its own VAT bill, never on this invoice). */
const FOOD = ["food", "beverage", "minibar"];

/** 3,200.00 - a figure in a column, the rupee said once ("in Rs"). `|| 0`:
    a credit note's zero is minus zero, which prints "-0.00". */
const fig = (n: number) =>
  (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params.code ?? fallback;
}

/* ── The rate-wise summary ────────────────────────────────────────────
   A GST invoice breaks the tax down BY RATE. Derived from the lines,
   which each carry the rate they were charged at; nothing recalculates
   the tax - the amounts are summed from what was posted. */
interface RateBand {
  rate: number;
  taxable: number;
  half: number;
  tax: number;
}

function rateWise(
  lines: { taxRate: number; amount: number; taxAmount: number }[], cgstTotal: number, sgstTotal: number,
): RateBand[] {
  const bands = new Map<number, RateBand>();
  for (const l of lines) {
    const band = bands.get(l.taxRate)
      ?? { rate: l.taxRate, taxable: 0, half: 0, tax: 0 };
    band.taxable += l.amount;
    band.tax += l.taxAmount;
    bands.set(l.taxRate, band);
  }
  for (const b of bands.values()) {
    b.taxable = Math.round(b.taxable * 100) / 100;
    b.tax = Math.round(b.tax * 100) / 100;
    /* CGST takes the odd paisa, as the invoice's totals do (invoices.ts). */
    b.half = Math.ceil(Math.round(b.tax * 100) / 2) / 100;
  }
  const out = [...bands.values()].sort((a, b) => a.rate - b.rate);
  /* Each band rounds its own CGST, so two odd-paisa bands made the rows a
     paisa off the totals (audit 4, 2 December): the last band takes what
     keeps the CGST rows equal to the invoice's own CGST - when the bands hold
     the invoice's tax, as splitByLine's last line does. */
  const p = (n: number) => Math.round(n * 100);
  const last = out[out.length - 1];
  if (last && out.reduce((n, b) => n + p(b.tax), 0) === p(cgstTotal) + p(sgstTotal)) {
    last.half = (p(cgstTotal) - out.slice(0, -1).reduce((n, b) => n + p(b.half), 0)) / 100;
  }
  return out;
}

/** Each line's CGST and SGST: its tax in whole paise, CGST the odd paisa (the
    invoice's own rule); the last line takes what keeps each column equal to
    the invoice's stored total. Not adjusted when the lines' tax is not the
    invoice's (a standalone tax posting from the old system). */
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

/* The sheet's parts in Fidato's document style (D27-343): a fact is its label,
   bold, in a column of its own, beside its value (the owner, 2 December: "make
   the sub headings like Guest name, Bill to, Bill to GSTIN bold, keep proper
   spacing"); a long value wraps inside its column. The tables are DOC_TH /
   DOC_TD, compact. */
function Fact({ label, children, ...rest }: { label: string; children: ReactNode } & Record<`data-${string}`, boolean>) {
  return (
    <tr {...rest}>
      <th scope="row" className="py-0.5 pr-3 text-left align-top text-xs leading-[1.4] font-semibold text-ink-700 whitespace-nowrap">{label}</th>
      <td className="py-0.5 align-top text-xs leading-[1.4] font-normal text-ink-700 [overflow-wrap:anywhere]">{children}</td>
    </tr>
  );
}
const TH = cn(DOC_TH, "px-1 text-[10px] tracking-[0.04em] align-bottom");
const TD = "py-1 px-1 border-b border-grey-200 text-xs align-top tabular";

export default function InvoicePage() {
  const hotelId = useHotel();
  const params = useParams();
  /* An invoice number contains slashes — 5EL/2026-27/00001 — so the
     route is a splat and the number arrives whole in params["*"]. A
     plain :number param would have captured only "5EL". */
  const number = params["*"] ?? "";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["invoice", hotelId, number],
    queryFn: () => getInvoice(hotelId, number),
  });
  /* The tab names the document (the owner, 27 September: each tab its
     screen's name); it kept the page before's. */
  useDocumentTitle(data ? (data.creditsInvoiceId !== null ? "Credit note" : "Tax invoice") : null);
  /* The group's name and logo from Settings (D27-53): "by <group>" under
     the property's name, the logo as a picture; nothing while unset. */
  const group = useGroupSettings(hotelId);
  /* A TEST HOTEL'S INVOICE (the owner's D27-296 (8)): TEST · NOT VALID
     across its head, and NO GSTIN on it - the hotel's or the company's - so
     it can never pass for a tax invoice. A real hotel's is unchanged. */
  const test = useIsTestHotel(hotelId);
  /* Print here: one copy, its copy line from the record of prints (299). */
  const printer = useInvoicePrinter(hotelId);

  if (isLoading) {
    return (
      <div className="max-w-[820px] mx-auto p-8 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[820px] mx-auto p-8">
        <ErrorState
          title="That invoice could not be loaded"
          error={error}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  /* Not on a credit note, a cancelled invoice (Q6) or a group's master bill:
     nothing sends those (D27-307 (4)). */
  const sends = data.creditsInvoiceId === null && !data.creditedBy && !data.masterBill;

  return (
    <DocPage
      toolbar={
        <>
          {/* Screen furniture. None of it reaches the paper. A link is
              orange, so it reads as one (the owner, 27 September). */}
          <Link
            to={`/h/${hotelId}/invoices`}
            className="inline-flex items-center gap-1.5 min-h-9 pointer-coarse:min-h-11 text-sm font-medium text-brand-orange-700 hover:underline underline-offset-4"
          >
            <ArrowLeft className="size-4" />
            All invoices
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {/* Only on a live tax invoice. A credit note cannot be credited,
                and one that is already cancelled has nothing left to cancel —
                the server refuses both by name, but offering a button that
                always fails is worse than not offering it. */}
            {data.creditsInvoiceId === null && !data.creditedBy && (
              <CreditNoteFlow
                hotelId={hotelId}
                number={data.number}
                total={moneyPrecise(data.total)}
              />
            )}
            {/* The guest forgot the company's GSTIN (release 38): a credit note
                and a new invoice to the company, for the GM and the owner. */}
            {data.creditsInvoiceId === null && !data.creditedBy && !data.recipient.gstin && (
              <AddCompanyGstin hotelId={hotelId} number={data.number} />
            )}
            {sends && <SendInvoice hotelId={hotelId} number={data.number} />}
            {/* SAVE PDF (the owner, 3 December): the PDF the guest is emailed -
                the copy kept when it was issued, else drawn by the same renderer. */}
            <Button variant="ghost" data-invoice-save-pdf
              onClick={() => void saveInvoicePdf(hotelId, data.number)
                .then((r) => { if (!r.ok) toast.error("PDF not saved", r.reason); })}>
              <FileDown className="size-4" />
              Save PDF
            </Button>
            <Button onClick={() => void printer.print([data])} data-invoice-print-button>
              <Printer className="size-4" />
              Print
            </Button>
          </div>
          {sends && <WhyInvoiceNotSent hotelId={hotelId} />}
        </>
      }
    >
      {/* The screen shows no copy line. */}
      {test && <TestDocumentMark />}
      <InvoiceSheet data={data} hotelId={hotelId} test={test} group={group} />
      {printer.node}
    </DocPage>
  );
}

/* THE COPY LINE (the owner, 5 December 2026, release 38): the FIRST print of
   a tax invoice or credit note carries none; ANY LATER print says "Duplicate".
   Since 6 December each print is recorded (invoice_prints, 299): the printer
   asks the server before it prints, wherever it prints from - check-out,
   Print on the invoice's page, Print again. Two copies in the first print:
   the first unmarked, the second "Duplicate". The e-mailed PDF and a proforma
   bill have no copy line and are not prints. */
export const DUPLICATE = "Duplicate";

/** The copies check-out prints (Settings › Documents, 291), as a first print
    shows them: one, with no copy line (the default, the owner 3 December), or
    that and a second, "Duplicate". */
export function useInvoiceCopies(hotelId: string): readonly (string | undefined)[] {
  const n = useSession((s) => s.hotels.find((h) => h.code === hotelId || h.id === hotelId))
    ?.deskRules?.invoiceCopies ?? 1;
  return n === 2 ? [undefined, DUPLICATE] : [undefined];
}

/* ── PRINTING TAX INVOICES (the owner's D27-344) ───────────────────────
   One print of every invoice given, each in the hotel's check-out copies
   (each on a page of its own) unless told how many: a first print in the
   hotel's setting, from check-out, Print here or Print again; a reprint one. Each invoice's print is recorded first (recordPrint, 299): only
   the first copy of its first print has no copy line. Drawn into
   this page and printed through the browser - a new tab opened after
   check-out's wait is one a browser may block. Only the invoices reach the
   paper (the KOT station's way, pos/components/KotStation.tsx); theme.css's
   @page and print rules make it the invoice page's A4. */
const PRINT_CSS = `
  @media screen { .invoice-print { display: none; } }
  @media print { body > *:not(.invoice-print) { display: none !important; } }`;

export function useInvoicePrinter(hotelId: string) {
  /* copies[n]: the copy lines of list[n]'s copies. */
  const [docs, setDocs] = useState<{ list: InvoiceDetail[]; copies: (string | undefined)[][] } | null>(null);
  const group = useGroupSettings(hotelId);
  const test = useIsTestHotel(hotelId);
  const atCheckOut = useInvoiceCopies(hotelId);
  /* The UPI QR draws only once `qrcode` is here, and this prints at once. */
  useEffect(() => { void loadUpiQr(); }, []);

  /* In the Fidato Printer app the print is silent and comes back when the
     printer has it: the copies stay drawn until then (printPage). */
  /* Unless told how many: an invoice's first print in the hotel's check-out
     copies, wherever it is printed from; a reprint one (the owner, 6 December). */
  const print = async (list: InvoiceDetail[], count?: number) => {
    if (list.length === 0) return;
    const firsts = await Promise.all(list.map((d) => recordPrint(hotelId, d.number)));
    flushSync(() => setDocs({ list, copies: list.map((_, n) =>
      Array.from({ length: count ?? (firsts[n] ? atCheckOut.length : 1) },
        (_, i) => (firsts[n] && i === 0 ? undefined : DUPLICATE))) }));
    try { await printPage(); } finally { setDocs(null); }
  };

  const node = docs && createPortal(
    <div className="invoice-print" data-invoice-print>
      <style>{PRINT_CSS}</style>
      {docs.list.flatMap((d, n) => docs.copies[n]!.map((copy, i) => (
        <div key={`${d.number}-${i}`} className={n === 0 && i === 0 ? undefined : "break-before-page"}>
          {test && <TestDocumentMark />}
          <InvoiceSheet data={d} hotelId={hotelId} test={test} group={group} copy={copy} />
        </div>
      )))}
    </div>,
    document.body,
  );
  return { print, node };
}

/** A PROFORMA BILL (the owner's D27-344, in place of the interim bill): the
    stay's bill as it stands, drawn as its tax invoice will be. */
export interface Proforma {
  /** The stay's dates, under the title in place of a date of issue. */
  when: string;
  /** VAT on alcohol, one row per rate (D21-91). */
  vat: { rate: number; taxable: number; vat: number }[];
  /** Under the total: paid, anything still to be posted, the balance due. */
  after: Array<[ReactNode, string]>;
  /** The balance due, as `after` prints it: the UPI QR's amount. */
  due: number;
}

/* THE INVOICE'S OWN PAGE (lane I): narrower top and bottom margins than
   theme.css's 16 mm (8 and 10), so the eZee structure's longer facts and ladder keep a
   one-night invoice on one A4 page; and PAGE n OF m, which Chrome writes in
   the bottom margin. ponytail: Chrome counts the whole print, so a one-page
   invoice's duplicate reads "Page 2 of 2" - per-copy numbering needs each copy
   printed as its own job.

   ONE A4 PAGE PER COPY (lane Z; the owner, 2 December, with a live invoice
   printed half on one sheet and half on the next: "this 50/50 should not be
   the case"). On paper only, the screen keeps its spacing: tighter rows, the
   logo 7.5 mm, 15 mm to sign in, the group's office in 7 pt; the facts and
   the ladder stay at 8 pt or more. Every item Rule 46 asks for stays. A long
   bill breaks between its lines, their header repeated (theme.css); the
   lines' Total and the block under it (words, payments, tax, ladder, foot,
   signatures) keep with the last line, so no page holds that block alone.
   A test hotel's TEST · NOT VALID mark, drawn before the sheet, is on the
   same named page: without one Chrome began a new page between them and
   printed the mark alone (audit 2).

   EVEN SPACING (lane Z2; the owner, 2 December: "keep uniform spacing all
   around"): the same margin on all four sides of the page, and ONE step,
   --gap, between every block of the sheet and of the block under the lines -
   no block keeps a margin of its own. */
const PAGE_CSS = `@page invoice { margin: 8mm;
  @bottom-right { content: "Page " counter(page) " of " counter(pages);
    font: 7.5pt "Inter", Arial, sans-serif; color: #67737E; } }
[data-test-document] { page: invoice; }
[data-invoice-sheet] { --gap: 14px; }
[data-invoice-sheet] > header ~ *, [data-invoice-lower] > * + *, [data-invoice-left] > * + * { margin-block: var(--gap) 0; }
[data-invoice-sheet] > header > div:last-child { margin-bottom: 0; }
@media print {
  [data-invoice-sheet] { --gap: 2mm; }
  [data-invoice-sheet] > header img { height: 7.5mm; margin-bottom: 1mm; }
  [data-invoice-sheet] > header > div:nth-of-type(2) { margin-top: var(--gap); }
  [data-invoice-hotel] { line-height: 1.35; }
  [data-invoice-sheet] thead th { padding-bottom: .8mm; line-height: 1.2; }
  [data-invoice-sheet] tbody td { padding-block: .25mm; line-height: 1.2; }
  [data-invoice-sheet] tbody td span { line-height: 1.1; }
  [data-invoice-sheet] > section { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  [data-invoice-sheet] > section > :first-child td { padding-right: 3mm; }
  [data-invoice-sheet] > section > :last-child th { padding-left: 3mm; }
  [data-invoice-sheet] th[scope="row"], [data-invoice-sheet] th[scope="row"] + td { padding-block: .25mm; font-size: 8.5pt; line-height: 1.3; }
  [data-invoice-lines] { overflow: visible; }
  [data-invoice-line-total], [data-invoice-lower] { break-before: avoid; }
  [data-invoice-words] > p:last-child { line-height: 1.3; }
  [data-invoice-totals] tbody td { padding-block: .2mm; line-height: 1.3; }
  [data-invoice-totals] tbody td.text-sm { font-size: 8.5pt; }
  [data-invoice-totals] tbody td[colspan] { padding-top: .8mm; }
  [data-invoice-remark] + div > div { padding: .8mm 2.5mm; }
  [data-doc-signature] > div:first-child { height: 15mm; }
  [data-invoice-sheet] footer > div { padding-top: 1mm; }
  [data-invoice-sheet] footer :is(p, div) { font-size: 7pt; line-height: 1.3; }
  [data-invoice-sheet] footer > p { margin-top: 1mm; }
  [data-invoice-sheet] footer > div { grid-template-columns: minmax(0, 1fr) auto; }
  [data-invoice-office] > p { display: inline; }
  [data-invoice-office] > p + p::before { content: " · "; }
}`;

/** THE HOTEL'S STAMP (the owner's D14-14, D14-15): about 30 mm wide, bottom
    right over the authorised-signatory line like a hand stamp - its foot at
    the label's, 4 mm in from the right. Placed absolutely inside a `relative`
    box, so nothing on the sheet moves and a one-page bill stays one. Shown
    only as a picture (an <img>, never markup: admin's data/groupSettings.ts).
    None: nothing at all. The tax invoice, the proforma bill, the VAT bill and
    Settings' preview draw it here, once. */
export function StampMark({ src }: { src: string | null | undefined }) {
  if (!src) return null;
  return (
    <img src={src} alt="The hotel's stamp" data-bill-stamp
      className="pointer-events-none absolute right-[4mm] bottom-0 w-[30mm] h-auto max-h-[30mm] object-contain object-right-bottom" />
  );
}

/** Now, as an invoice writes a moment: "02 Dec 2026, 16:28". */
const printedNow = () => format(new Date(), "dd MMM yyyy, HH:mm");

export function InvoiceSheet({ data, hotelId, test, group, copy, proforma }: {
  data: InvoiceDetail; hotelId: string; test: boolean; group: GroupSettings;
  /** "Duplicate" on a reprint, under the number; none on the first print. */
  copy?: string;
  /** Drawn as a proforma bill, not a tax invoice. */
  proforma?: Proforma;
}) {
  const isCreditNote = data.creditsInvoiceId !== null;
  const sign = (n: number) => (isCreditNote ? -n : n);
  /* Derived on every render from the lines themselves — nothing to
     keep in step, and nothing to be stale. */
  /* GST lines only (VAT has rows of its own), and no 0% row for a line with no tax. */
  /* The lines' tax is as posted (positive) and a credit note's totals are
     stored negated: both in the lines' sign, or the paisa fix never applies
     (audit 1, 2 December). */
  const bands = rateWise(data.lines.filter((l) => !l.vat), sign(data.cgst.amount), sign(data.sgst.amount))
    .filter((b) => b.rate > 0);
  const vat = proforma?.vat ?? [];
  const halves = splitByLine(data.lines, sign(data.cgst.amount), sign(data.sgst.amount));

  /* The supplier's place, once: an address that already names its city is
     complete, so nothing is appended to it (../place.ts, shared with the VAT
     bill and the interim bill). */
  const supplierPlace = placeAfter(data.supplier.address, data.supplier.city, data.supplier.state);
  /* As the hotel's eZee invoice writes it: "Phone: …; E-mail: …; URL: …". */
  const contact = [
    data.supplier.phone && `Phone: ${data.supplier.phone}`,
    data.supplier.email && `E-mail: ${data.supplier.email}`,
    data.supplier.website && `URL: ${data.supplier.website}`,
  ].filter(Boolean).join("; ");

  /* A discount is its own negative line: its figure goes under Discount,
     and it lowers the taxable value as it lowers the total. */
  const isDiscount = (c: string) => c === "discount";
  const charges = data.lines.filter((l) => !isDiscount(l.category)).reduce((n, l) => n + l.amount, 0);
  const discount = -data.lines.filter((l) => isDiscount(l.category)).reduce((n, l) => n + l.amount, 0) || 0;
  const stay = data.stay ?? null;
  /* Money received on this bill: not on a credit note, which pays nothing. */
  const payments = isCreditNote ? [] : data.payments ?? [];
  const received = Math.round(payments.reduce((n, p) => n + p.amount, 0) * 100) / 100;
  /* THE UPI QR (D27-396): the balance due, as printed below; never on a credit
     note, a cancelled invoice or a test hotel's (NOT VALID) paper. */
  const owed = proforma ? proforma.due
    : isCreditNote || data.creditedBy ? 0 : Math.round((data.total - received) * 100) / 100;
  const hasFood = data.lines.some((l) => FOOD.includes(l.category));
  /* The place of supply with its GST state code - the hotel's GSTIN's first
     two digits (Rule 46(n)); none on a test hotel's paper (no GSTIN there). */
  const stateCode = !test && data.supplier.gstin ? data.supplier.gstin.slice(0, 2) : null;
  /* THE LADDER'S OTHER TAX: what the invoice's stored total holds beyond its
     taxable value and its CGST and SGST - nothing, as the API issues it; a
     proforma's VAT has its own row, so it says "-" there. */
  const otherTax = proforma ? null
    : Math.round((data.total - data.taxableValue - data.cgst.amount - data.sgst.amount) * 100) / 100;
  /* The group's office at the foot (D27-215, the voucher's), where typed. */
  const office = group.office;
  /* The hotel's stamp (D14-15, D14-16), over its signatory's line below. */
  const stamp = proforma ? group.stamp : logoSrc(data.stamp ?? null);
  const hotelSignature = (
    <DocSignature label={`For ${(!test && data.supplier.legalName) || data.supplier.name} · Authorised signatory`} />
  );
  const officeLines = office ? [
    office.address,
    [office.phone && `Phone ${office.phone}`, office.email].filter(Boolean).join(" · "),
    [office.website, office.instagram && `Instagram ${office.instagram}`].filter(Boolean).join(" · "),
  ].filter(Boolean) : [];

  return (
    <div className="text-ink-700 [page:invoice]" data-invoice-sheet>
      <style>{PAGE_CSS}</style>
      {/* ── 1. The title, the hotel, its GSTIN and PAN, where it is and how to
          reach it (the hotel's eZee invoice's head, lane I) in Fidato's
          masthead: ONE logo, the hotel's own, else the group's (the owner,
          2 December: "why are there 2 logos - keep just one") ── */}
      <DocMasthead
        logo={group.logo}
        name={data.supplier.name}
        group={group.name}
        title={proforma ? "Proforma Bill" : isCreditNote ? "Credit Note" : "Tax Invoice"}
        number={data.number}
      >
        {proforma && <p>{proforma.when}</p>}
        {/* A reprint says so (release 38): one small, quiet line under the
            number - not a heading (the owner, 2 December). */}
        {copy && <p className="text-[9px] font-medium tracking-[0.08em]" data-invoice-copy>{copy}</p>}
      </DocMasthead>

      {/* Compact (the owner, 2 December: "the address just goes the whole
          length - keep it compact"): where it is and how to reach it wrap
          inside 60% of the page; its GSTIN and PAN on the right, under the
          title. */}
      <div className="flex justify-between gap-6 text-xs leading-[1.5] text-grey-500" data-invoice-hotel>
        <div className="max-w-[60%] min-w-0">
          {(data.supplier.address || supplierPlace) && (
            <p>{[data.supplier.address, supplierPlace].filter(Boolean).join(", ")}</p>
          )}
          {contact && <p>{contact}</p>}
        </div>
        {!test && (
          <div className="shrink-0 text-right text-ink-700">
            {/* The name on the GST certificate, as issued (296); none: as before. */}
            {data.supplier.legalName && (
              <p data-bill-legal-name>Legal name: <span className="font-semibold">{data.supplier.legalName}</span></p>
            )}
            <p>GSTIN No: <span className="font-semibold tabular" data-bill-gstin>{data.supplier.gstin ?? "-"}</span></p>
            {data.supplier.pan && <p>PAN: <span className="font-semibold tabular">{data.supplier.pan}</span></p>}
          </div>
        )}
      </div>

      {proforma && (
        <p className="text-xs font-semibold text-ink-700" data-proforma-note>
          A proforma bill: what the stay comes to so far. It is not a tax invoice; the tax invoice is issued at check-out.
        </p>
      )}

      {/* A credit note says, on its face, what it cancels (why: its Remark);
          an invoice that has been credited must not read as live. */}
      {isCreditNote && (
        <DocPanel>
          <p>
            <span className="font-semibold">This is a credit note.</span>{" "}
            It cancels tax invoice{" "}
            <span className="tabular font-medium">{data.creditsNumber ?? "-"}</span>
            {/* Its date (CGST Rule 53(1A)(g); audit 6). */}
            {data.creditsDate && <> of <span className="tabular">{data.creditsDate}</span></>}.
          </p>
        </DocPanel>
      )}
      {!isCreditNote && data.creditedBy && (
        <DocPanel>
          <p>
            <span className="font-semibold">Cancelled.</span> Credit note{" "}
            <span className="tabular">{data.creditedBy}</span> was issued
            against this invoice.
          </p>
        </DocPanel>
      )}

      {/* ── 2. Two columns of facts, in the eZee invoice's order ── */}
      <DocParties>
        <table className="w-full self-start"><tbody>
          {stay && <Fact label="Folio No. / Res No">{stay.billNo ?? "-"} / {stay.reference}</Fact>}
          {!proforma && <Fact label={isCreditNote ? "Credit Note No" : "Invoice No"}><span className="tabular">{data.number}</span></Fact>}
          {stay && <Fact label="Guest Name">{stay.guest}</Fact>}
          <Fact label="Bill To">{data.recipient.name ?? "-"}</Fact>
          {/* A row with nothing in it is not printed: no blank lines to fill
              by hand (the owner, 5 December, replacing 2 December's "show them
              blank"). The company, when billed, is the Bill To above. */}
          {data.recipient.address && <Fact label="Bill To Address">{data.recipient.address}</Fact>}
          {/* With its GST state code (Rule 46(e); audit 7). */}
          {data.recipient.state && (
            <Fact label="State">
              {data.recipient.state}{data.recipient.stateCode && <span className="tabular"> ({data.recipient.stateCode})</span>}
            </Fact>
          )}
          {/* Not on a test hotel's paper: no GSTIN there at all (D27-296 (8)). */}
          {!test && data.recipient.gstin && (
            <Fact label="Bill To GSTIN No" data-bill-recipient-gstin>
              <span className="tabular">{data.recipient.gstin}</span>
            </Fact>
          )}
          {stay && <Fact label="Source">{stay.source ?? "-"}</Fact>}
          <Fact label="Place of supply">
            {data.placeOfSupply ?? "-"}{stateCode && <span className="tabular"> ({stateCode})</span>}
          </Fact>
          {/* A16: on an invoice that carries food, a dash until typed. */}
          {hasFood && (
            <Fact label="FSSAI licence" data-invoice-fssai>
              <span className="tabular">{data.supplier.fssai ?? "-"}</span>
            </Fact>
          )}
        </tbody></table>
        <table className="w-full self-start"><tbody>
          {stay && <Fact label="G.R. Card No">{stay.grCardNo ?? "-"}</Fact>}
          {!proforma && <Fact label={isCreditNote ? "Date of Credit Note" : "Date of Invoice"}>{data.issuedAt}</Fact>}
          {stay && (
            <>
              <Fact label="Room">{stay.roomType} / {stay.room ?? "-"}</Fact>
              <Fact label="No of Person">{stay.adults} (A) / {stay.children} (C)</Fact>
              <Fact label="Rate Type">{stay.plan ?? "-"}</Fact>
              <Fact label="No of Nights">{stay.nights === 0 ? "Day use" : stay.nights}</Fact>
              <Fact label="Date of Arrival">{stay.arrival}</Fact>
              <Fact label="Date of Departure">{stay.departure}</Fact>
              <Fact label="TA Voucher No">{stay.taVoucher ?? ""}</Fact>
            </>
          )}
        </tbody></table>
      </DocParties>

      {/* Said on the page, because it is the line people query. */}
      <p className="text-xs text-grey-500" data-place-of-supply>
        {data.sacCode === "996311"
          ? <>Accommodation is supplied at the property's location - IGST Act s.12(3)(b) - so this supply is intra-state.</>
          : <>A function at the property is supplied at the property's location - IGST Act s.12(3)(c) - so this supply is intra-state.</>}
      </p>

      {/* D22-44: the same sale's alcohol is on its own VAT bill. */}
      {data.vatBill && (
        <p className="text-sm" data-invoice-vat-bill>
          Alcohol on this stay is billed separately, under VAT: VAT bill{" "}
          <Link
            to={`/h/${hotelId}/invoices/vat/${data.vatBill}`}
            className="tabular font-medium text-brand-orange-700 hover:underline"
          >
            {data.vatBill}
          </Link>
          .
        </p>
      )}

      {/* A restaurant charge with no tax (354) is on the guest's bill, not on this invoice. */}
      {(data.untaxed?.length ?? 0) > 0 && !isCreditNote && (
        <p className="text-xs" data-invoice-untaxed>
          On the guest's bill with no tax, not part of this invoice's total:{" "}
          {data.untaxed!.map((u) => `${u.description}, ${moneyPrecise(u.amount)}`).join("; ")}.
        </p>
      )}

      {/* ── 3. Every line, in rupees; each tax its amount over its rate ── */}
      <div className="overflow-x-auto" data-invoice-lines>
        <table className="w-full">
          <thead>
            <tr>
              <th className={cn(TH, "text-left pl-0")}>Sr No</th>
              <th className={cn(TH, "text-left")}>Particular</th>
              {/* Each line's own SAC (D27-258 Q6), headed as the old system's (D27-344). */}
              <th className={cn(TH, "text-left")}>HSN/SAC</th>
              <th className={cn(TH, "text-right")}>Qty</th>
              <th className={cn(TH, "text-right")}>Rate</th>
              <th className={cn(TH, "text-right")}>Total</th>
              <th className={cn(TH, "text-right")}>Discount</th>
              <th className={cn(TH, "text-right")}>Taxable</th>
              <th className={cn(TH, "text-right")}>SGST</th>
              <th className={cn(TH, "text-right")}>CGST</th>
              <th className={cn(TH, "text-right")}>IGST</th>
              <th className={cn(TH, "text-right pr-0")}>CESS</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l, i) => {
              const off = isDiscount(l.category);
              const half = l.taxRate / 2;
              return (
                <tr key={`${l.description}-${i}`}>
                  <td className={cn(TD, "pl-0 text-grey-500")}>{i + 1}</td>
                  <td className={TD}>
                    <span className="font-semibold">{l.description}</span>
                    <span className="block text-[10px] text-grey-500">{dateShort(l.date)}</span>
                    {l.vat && (
                      <span className="block text-[10px] text-grey-600" data-bill-vat-rate={l.vat.rate}>
                        VAT {fig(l.vat.rate)}% · {fig(l.vat.amount)}
                      </span>
                    )}
                  </td>
                  <td className={cn(TD, "text-grey-500")}>{l.sac ?? "-"}</td>
                  <td className={cn(TD, "text-right")}>1</td>
                  {/* The document's sign: a credit note's lines carry it, so
                      they sum to its own (negative) footer. */}
                  <td className={cn(TD, "text-right")}>{off ? "-" : fig(sign(l.amount))}</td>
                  <td className={cn(TD, "text-right")}>{off ? "-" : fig(sign(l.amount))}</td>
                  <td className={cn(TD, "text-right")}>{fig(off ? sign(-l.amount) : 0)}</td>
                  <td className={cn(TD, "text-right font-semibold")}>{fig(sign(l.amount))}</td>
                  {l.vat ? (
                    <>
                      <td className={cn(TD, "text-right text-grey-500")}>-</td>
                      <td className={cn(TD, "text-right text-grey-500")}>-</td>
                    </>
                  ) : (
                    <>
                      <td className={cn(TD, "text-right")} data-tax-cell>
                        {fig(sign(halves[i]!.sgst))}<span className="block text-[10px] text-grey-500 whitespace-nowrap">{fig(half)} %</span>
                      </td>
                      <td className={cn(TD, "text-right")} data-tax-cell>
                        {fig(sign(halves[i]!.cgst))}<span className="block text-[10px] text-grey-500 whitespace-nowrap">{fig(half)} %</span>
                      </td>
                    </>
                  )}
                  <td className={cn(TD, "text-right")}>0.00<span className="block text-[10px] text-grey-500 whitespace-nowrap">0.00 %</span></td>
                  <td className={cn(TD, "text-right pr-0")}>0.00</td>
                </tr>
              );
            })}
            {data.lines.length === 0 && (
              <tr>
                <td colSpan={12} className={cn(TD, "px-0 text-grey-500")}>No chargeable lines.</td>
              </tr>
            )}
            <tr className="font-bold" data-invoice-line-total>
              <td colSpan={5} className={cn(TD, "pl-0 border-t-2 border-t-ink-700 border-b-0 text-right")}>Total</td>
              {/* The lines' sums take the document's sign; the stored figures
                  carry their own (a credit note's are stored negated). */}
              {[sign(charges), sign(discount), data.taxableValue, data.sgst.amount, data.cgst.amount].map((n, i) => (
                <td key={i} className={cn(TD, "border-t-2 border-t-ink-700 border-b-0 text-right")}>{fig(n)}</td>
              ))}
              <td className={cn(TD, "border-t-2 border-t-ink-700 border-b-0 text-right")}>0.00</td>
              <td className={cn(TD, "pr-0 border-t-2 border-t-ink-700 border-b-0 text-right")}>0.00</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ── 4-7 and the foot: one block, so the signatures stay on the page
          with the totals, and with the last line (PAGE_CSS) ── */}
      <div className="break-inside-avoid" data-invoice-lower>
      {/* ── 4. Left: the amount in words, the payments, the tax details; right: the ladder ── */}
      <section className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] print:grid-cols-[minmax(0,1fr)_auto] gap-x-8 gap-y-4">
        <div className="min-w-0" data-invoice-left>
          <div data-invoice-words>
            <DocLabel className="mb-1">Total payable amount</DocLabel>
            {/* The words are the tie-breaker against a smudged figure. */}
            <p className="text-sm font-medium leading-[1.55]">{amountInWords(data.total)}</p>
          </div>
          {payments.length > 0 && (
            <table className="w-full" data-invoice-payments>
              <thead>
                <tr>
                  <th className={cn(TH, "text-left pl-0")}>Payment date</th>
                  <th className={cn(TH, "text-left")}>Description</th>
                  <th className={cn(TH, "text-right pr-0")}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p, i) => (
                  <tr key={i}>
                    <td className={cn(TD, "pl-0 whitespace-nowrap")}>{dateShort(p.date)}</td>
                    <td className={TD}>{p.description}</td>
                    <td className={cn(TD, "pr-0 text-right")}>{fig(p.amount)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td colSpan={2} className={cn(TD, "pl-0 border-b-0 text-right")}>Total</td>
                  <td className={cn(TD, "pr-0 border-b-0 text-right")}>{fig(received)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {/* ── 5. The tax by rate, one row per tax and rate: under the
              payments, the eZee invoice's place ── */}
          <table className="w-full" data-invoice-tax-details>
            <thead>
              <tr>
                <th className={cn(TH, "text-left pl-0")}>Tax details</th>
                <th className={cn(TH, "text-right")}>Taxable amount</th>
                <th className={cn(TH, "text-right pr-0")}>Tax amount</th>
              </tr>
            </thead>
            <tbody>
              {bands.flatMap((b) => [
                <tr key={`s${b.rate}`} data-bill-tax-rate={b.rate}>
                  <td className={cn(TD, "pl-0")}>SGST @ {fig(b.rate / 2)}%</td>
                  <td className={cn(TD, "text-right")}>{fig(sign(b.taxable))}</td>
                  <td className={cn(TD, "pr-0 text-right")}>{fig(sign(b.tax - b.half))}</td>
                </tr>,
                <tr key={`c${b.rate}`}>
                  <td className={cn(TD, "pl-0")}>CGST @ {fig(b.rate / 2)}%</td>
                  <td className={cn(TD, "text-right")}>{fig(sign(b.taxable))}</td>
                  <td className={cn(TD, "pr-0 text-right")}>{fig(sign(b.half))}</td>
                </tr>,
              ])}
              {vat.map((v) => (
                <tr key={`v${v.rate}`}>
                  <td className={cn(TD, "pl-0")}>VAT @ {fig(v.rate)}%</td>
                  <td className={cn(TD, "text-right")}>{fig(v.taxable)}</td>
                  <td className={cn(TD, "pr-0 text-right")}>{fig(v.vat)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!test && <UpiQr upi={data.upi} amount={owed} note={`${proforma ? "Stay" : "Invoice"} ${data.number}`} />}
        </div>

        {/* THE LADDER, the eZee invoice's (lane I). A figure the system does
            not keep is a dash, never a nought: no balance is transferred onto
            an invoice here and no flat discount is kept apart (a discount is
            its own line, in Total discount). The invoice is never rounded
            (D27-317: cash's round-off is the drawer's), so its Adjustment is
            0.00. */}
        <div data-invoice-totals>
          <DocTotals
            /* Thirteen rungs: tighter than the kit's rows, so the page holds
               them. Each rung's label bold, its figure regular, as the facts
               (the owner, 2 December); the total keeps its weight. */
            className="[&_td]:py-0 [&_td]:leading-[1.35] [&_td.text-grey-500:first-child]:font-semibold [&_td.text-grey-500:first-child]:text-ink-700 [&_td.text-sm:last-child]:font-normal"
            rows={[
              ["Total charges", moneyPrecise(sign(charges))],
              ["Total discount", moneyPrecise(sign(discount) || 0)],
              ["Total SGST", moneyPrecise(data.sgst.amount)],
              ["Total CGST", moneyPrecise(data.cgst.amount)],
              ["Total IGST", moneyPrecise(0)],
              ...(vat.length ? [["Total VAT", moneyPrecise(vat.reduce((n, v) => n + v.vat, 0))] as [string, string]] : []),
              ["Total other tax", otherTax === null ? "-" : moneyPrecise(otherTax || 0)],
              ["Total balance transfer", "-"],
              ["Total", moneyPrecise(data.total)],
              ["Flat discount", "-"],
              ["Adjustment", moneyPrecise(0)],
            ]}
            total={["Total payable", moneyPrecise(data.total)]}
            after={proforma ? proforma.after : isCreditNote ? undefined : [
              ["Total payment", moneyPrecise(received)],
              ["Balance", moneyPrecise(Math.round((data.total - received) * 100) / 100 || 0)],
            ]}
          />
        </div>
      </section>

      {/* ── 6. The remark: a credit note's reason; an invoice has none ── */}
      <p className="text-xs" data-invoice-remark>
        <span className="font-semibold">Remark:</span>{" "}
        <span>{isCreditNote ? data.reason ?? "" : ""}</span>
      </p>

      {/* ── 7. The foot: the currency, who checked the guest in and out, who
          issued it, when this was printed (the page's number is in its
          bottom margin, PAGE_CSS) ── */}
      <DocFacts
        items={[
          { label: `This ${proforma ? "bill" : isCreditNote ? "credit note" : "invoice"} is in`, value: "₹ (INR)" },
          ...(stay ? [
            { label: "Reception (C/I)", value: stay.checkedInBy ?? "-" },
            { label: "Cashier (C/O)", value: stay.checkedOutBy ?? "-" },
          ] : []),
          ...(proforma ? [] : [{ label: "Issued by", value: data.issuedBy ?? "-" }]),
          { label: "Printed", value: <span className="whitespace-nowrap">{printedNow()}</span> },
        ]}
      />

      {/* ── The two signatures, the guest's and the hotel's (Rule 46): room to
          sign over each line, its label under it (the owner, 2 December) ── */}
      <div className="grid grid-cols-2 gap-12" data-invoice-signatures>
        <DocSignature label="Guest's signature" />
        {/* The hotel's stamp over its line (D14-15): an issued bill's own,
            in force when it was issued (D14-16); a proforma's, today's. With
            none, the line is drawn exactly as before: byte for byte. */}
        {stamp ? (
          <div className="relative min-w-0">
            {hotelSignature}
            <StampMark src={stamp} />
          </div>
        ) : hotelSignature}
      </div>

      {/* ── The group's office, as the voucher's foot (D27-215) ── */}
      <DocFooter
        name={group.name ?? data.supplier.name}
        left={officeLines.length
          ? <div data-invoice-office>{officeLines.map((l, i) => <p key={i}>{l}</p>)}</div>
          : data.supplier.address}
        right={test ? undefined : <>GSTIN {data.supplier.gstin ?? "-"}</>}
        /* The proforma says it is not a tax invoice at its head (data-proforma-note);
           not again here, so a one-night bill and its signatures stay one page. */
        note={proforma ? undefined : (
          <>
            A computer-generated document, series {data.finYear}. An issued tax
            invoice is not amended: any correction is a credit note with its own number.
          </>
        )}
      />
      </div>
    </div>
  );
}
