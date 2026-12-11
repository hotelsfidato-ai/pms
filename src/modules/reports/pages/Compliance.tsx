import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { money, dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { Input, Skeleton } from "@/components/ui";
import {
  ReportShell, ReportTable, ReportHead, Amount,
} from "@/modules/reports/components/ReportShell";
import {
  getGuestLedger, getCashierShift, getGstSales, getCForm, type CFormRow, type GstSalesRow,
} from "@/modules/reports/data/reportData";
import { PTD_FROM } from "@/modules/reports/data/statistics";
import { ExportButtons } from "@/modules/reports/components/ExportButtons";
import { LIST_SCREENS, exportRefusal } from "@/modules/reports/data/listExport";
import { useRole } from "@/lib/session";

import { BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   THE DAYS A REGISTER COVERS (release 42, pan-old-soft build 11)

   Staff pick the dates on every HotelMate report. Each register here has a
   From and a To, up to the business date, opening where it always did (the
   month so far; the Cashier shift on the one day). The screen, the CSV and
   the PDF and Excel (D27-383 item 1) all carry the days chosen.
   ══════════════════════════════════════════════════════════════════ */
function usePeriod(start: string) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(BUSINESS_DATE);
  const ok = Boolean(from && to && from <= to && to <= BUSINESS_DATE);
  const label = !ok ? "Choose the days" : from === to ? dateShort(from) : `${dateShort(from)} to ${dateShort(to)}`;
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <Input type="date" className="w-44" aria-label="From" value={from} max={to || BUSINESS_DATE} onChange={(e) => setFrom(e.target.value)} />
      <Input type="date" className="w-44" aria-label="To" value={to} min={from} max={BUSINESS_DATE} onChange={(e) => setTo(e.target.value)} />
      {!ok && from && to && (
        <span className="text-sm text-danger">
          {from > to ? "The first day is after the last." : "The last day is after the business date."}
        </span>
      )}
    </div>
  );
  /* PDF and Excel beside each CSV: the same rows, the same period. */
  const fact: [string, string] = ["Period", label];
  return { from, to, ok, label, controls, fact };
}

/* ══════════════════════════════════════════════════════════════════
   THE FOUR REPORTS THAT WERE LISTED AND NEVER BUILT

   Each appeared on the reports index with a `stage:` note where its
   path should have been. Two of those notes were CONDITIONS, and both
   have been met:

     GST Sales Register  "needs the invoice series to be live first"
     Form III register   "needs passport capture at check-in"

   The other two — Guest Ledger and Cashier Shift — were waiting on
   nothing but the work.
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params.code ?? fallback;
}

function Loading() {
  return (
    <div className="p-5 space-y-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-7 w-full" />
      ))}
    </div>
  );
}

/** A value nobody recorded. Never a zero, never an invented placeholder. */
function Unknown({ what }: { what: string }) {
  return (
    <span className="text-danger text-2xs" title={what}>
      not on record
    </span>
  );
}

/* ── Guest ledger ─────────────────────────────────────────────────── */

const GUEST_LEDGER_COLUMNS = [
  { key: "guest", label: "Guest" },
  { key: "room", label: "Room" },
  { key: "opening", label: "Opening", numeric: true },
  { key: "charges", label: "Charges", numeric: true },
  { key: "payments", label: "Received", numeric: true },
  { key: "closing", label: "Closing", numeric: true },
];

export function GuestLedgerPage() {
  const hotelId = useHotel();
  const role = useRole();

  const p = usePeriod(PTD_FROM);
  const { data, isLoading } = useQuery({
    queryKey: ["guest-ledger", hotelId, p.from, p.to],
    queryFn: () => getGuestLedger(hotelId, p.from, p.to),
    enabled: p.ok,
  });

  const rows = data?.rows ?? [];
  const t = rows.reduce(
    (acc, r) => ({
      opening: acc.opening + r.opening,
      charges: acc.charges + r.charges,
      payments: acc.payments + r.payments,
      closing: acc.closing + r.closing,
    }),
    { opening: 0, charges: 0, payments: 0, closing: 0 },
  );

  return (
    <ReportShell
      title="Guest ledger"
      files={<ExportButtons screen="guest-ledger" rows={data ? rows : undefined} facts={[p.fact]} columns={[
        { label: "Reference", value: (r) => r.reference }, { label: "Guest", value: (r) => r.guest },
        { label: "Room", value: (r) => r.room }, { label: "Status", value: (r) => r.status },
        { label: "Opening", value: (r) => r.opening, kind: "money" },
        { label: "Charges", value: (r) => r.charges, kind: "money" },
        { label: "Received", value: (r) => r.payments, kind: "money" },
        { label: "Closing", value: (r) => r.closing, kind: "money" },
      ]} />}
      period={p.label}
      controls={p.controls}
      csvRefusal={exportRefusal(role, LIST_SCREENS["guest-ledger"])}
      meta={`Date From ${dateShort(p.from)} To ${dateShort(p.to)}   Folios that moved in the window`}
      csv={() => ({
        headers: ["Reference", "Guest", "Room", "Status",
                  "Opening", "Charges", "Payments", "Closing"],
        rows: rows.map((r) => [
          r.reference, r.guest, r.room, r.status,
          r.opening, r.charges, r.payments, r.closing,
        ]),
      })}
    >
      {isLoading ? <Loading /> : (
        <>
          <ReportTable>
            <ReportHead columns={GUEST_LEDGER_COLUMNS} />
            <tbody>
              {rows.map((r) => (
                <tr key={r.folioId} className="border-b border-grey-100">
                  <td className="px-4 py-2 text-ink-900">
                    {r.guest}
                    <span className="text-grey-500 text-2xs tabular ml-1.5">
                      {r.reference}
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular text-grey-600">{r.room}</td>
                  <td className="px-4 py-2 text-right">
                    <Amount value={r.opening} format={money} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Amount value={r.charges} format={money} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Amount value={r.payments} format={money} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Amount value={r.closing} format={money} bold />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-grey-500">
                    No folio moved in this window.
                  </td>
                </tr>
              )}
              <tr className="bg-grey-50 border-t-2 border-ink-900">
                <td colSpan={2} className="px-4 py-2.5 font-semibold text-ink-900">
                  Total
                </td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.opening} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.charges} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.payments} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.closing} format={money} bold /></td>
              </tr>
            </tbody>
          </ReportTable>

          <p className="px-4 py-3 text-2xs text-grey-500 leading-relaxed border-t border-grey-200">
            Opening is the folio balance strictly before the window; closing
            includes everything up to and including the last day. A reversed
            charge and its reversal are both excluded — counting the pair would
            show two movements that net to nothing.
          </p>
        </>
      )}
    </ReportShell>
  );
}

/* ── Cashier shift ────────────────────────────────────────────────── */

const CASHIER_COLUMNS = [
  { key: "cashier", label: "Cashier" },
  { key: "method", label: "Method" },
  { key: "count", label: "Receipts", numeric: true },
  { key: "amount", label: "Amount", numeric: true },
];

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Credit card",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
  city_ledger: "City ledger",
  unrecorded: "Unrecorded",
};

export function CashierShiftPage() {
  const hotelId = useHotel();
  const role = useRole();

  const p = usePeriod(BUSINESS_DATE);
  const { data, isLoading } = useQuery({
    queryKey: ["cashier-shift", hotelId, p.from, p.to],
    queryFn: () => getCashierShift(hotelId, p.from, p.to),
    enabled: p.ok,
  });

  const rows = data?.rows ?? [];
  const total = rows.reduce((n, r) => n + r.amount, 0);
  const count = rows.reduce((n, r) => n + r.count, 0);

  return (
    <ReportShell
      title="Cashier shift"
      files={<ExportButtons screen="cashier-shift" rows={data ? rows : undefined}
        facts={[p.fact]} columns={[
        { label: "Cashier", value: (r) => r.cashier }, { label: "Method", value: (r) => r.method },
        { label: "Receipts", value: (r) => r.count, kind: "count" },
        { label: "Amount", value: (r) => r.amount, kind: "money" },
      ]} />}
      period={p.label}
      controls={p.controls}
      csvRefusal={exportRefusal(role, LIST_SCREENS["cashier-shift"])}
      meta={`Business date ${p.label}   Receipts by cashier and method`}
      csv={() => ({
        headers: ["Cashier", "Method", "Receipts", "Amount"],
        /* Named columns, not Object.values. Key order is not column
           order, and a report that silently reshuffles when somebody
           adds a field is worse than one that fails to compile. */
        rows: rows.map((r) => [
          /* A dash, never "System". 042 established that a posting with
             no attributed staff says so. */
          r.cashier ?? "-", r.method, r.count, r.amount,
        ]),
      })}
    >
      {isLoading ? <Loading /> : (
        <>
          <ReportTable>
            <ReportHead columns={CASHIER_COLUMNS} />
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.staffId ?? "none"}-${r.method}-${i}`} className="border-b border-grey-100">
                  <td className="px-4 py-2 text-ink-900">
                    {r.cashier ?? <Unknown what="This posting predates staff attribution." />}
                  </td>
                  <td className="px-4 py-2 text-grey-600">
                    {METHOD_LABEL[r.method] ?? r.method}
                  </td>
                  <td className="px-4 py-2 text-right tabular">{r.count}</td>
                  <td className="px-4 py-2 text-right">
                    <Amount value={r.amount} format={money} />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-grey-500">
                    Nothing was taken on these days.
                  </td>
                </tr>
              )}
              <tr className="bg-grey-50 border-t-2 border-ink-900">
                <td colSpan={2} className="px-4 py-2.5 font-semibold text-ink-900">Total</td>
                <td className="px-4 py-2.5 text-right tabular font-semibold">{count}</td>
                <td className="px-4 py-2.5 text-right"><Amount value={total} format={money} bold /></td>
              </tr>
            </tbody>
          </ReportTable>

          <p className="px-4 py-3 text-2xs text-grey-500 leading-relaxed border-t border-grey-200">
            A receipt whose posting has been reversed is not money the cashier
            holds, so it is excluded - the same definition the Manager Report
            uses. A blank cashier is a posting made before this system recorded
            who made it; naming somebody would be worse than the dash.
          </p>
        </>
      )}
    </ReportShell>
  );
}

/* ── GST sales register ───────────────────────────────────────────── */

const GST_COLUMNS = [
  { key: "number", label: "Invoice" },
  { key: "issued", label: "Date" },
  { key: "recipient", label: "Recipient" },
  { key: "gstin", label: "GSTIN" },
  { key: "type", label: "Type" },
  { key: "pos", label: "Place" },
  { key: "taxable", label: "Taxable", numeric: true },
  { key: "cgst", label: "CGST", numeric: true },
  { key: "sgst", label: "SGST", numeric: true },
  { key: "total", label: "Total", numeric: true },
];

export function GstSalesPage() {
  const hotelId = useHotel();

  const p = usePeriod(PTD_FROM);
  const { data, isLoading } = useQuery({
    queryKey: ["gst-sales", hotelId, p.from, p.to],
    queryFn: () => getGstSales(hotelId, p.from, p.to),
    enabled: p.ok,
  });

  const invoices = data?.rows ?? [];
  /* REP-21 (release 44): the restaurant's bills paid at the outlet. */
  const restaurant = data?.restaurant ?? [];
  const rows = [...invoices, ...restaurant];
  const sum = (list: GstSalesRow[]) => list.reduce(
    (acc, r) => ({
      taxable: acc.taxable + r.taxable,
      cgst: acc.cgst + r.cgst,
      sgst: acc.sgst + r.sgst,
      total: acc.total + r.total,
    }),
    { taxable: 0, cgst: 0, sgst: 0, total: 0 },
  );
  const t = sum(rows);
  const rt = sum(restaurant);
  const isBill = (r: GstSalesRow) => restaurant.includes(r);

  return (
    <ReportShell
      title="GST sales register"
      files={<ExportButtons screen="gst-sales" rows={data ? rows : undefined} facts={[p.fact]} columns={[
        { label: "Invoice number", value: (r) => r.number }, { label: "Issued", value: (r) => r.issued, kind: "date" },
        { label: "Document", value: (r) => (isBill(r) ? "Restaurant bill" : r.creditsInvoice ? "Credit note" : "Tax invoice") },
        { label: "Recipient", value: (r) => r.recipient }, { label: "Recipient GSTIN", value: (r) => r.gstin },
        { label: "Type", value: (r) => r.type }, { label: "Place of supply", value: (r) => r.placeOfSupply },
        { label: "SAC", value: (r) => r.sac },
        { label: "Taxable value", value: (r) => r.taxable, kind: "money" },
        { label: "CGST", value: (r) => r.cgst, kind: "money" }, { label: "SGST", value: (r) => r.sgst, kind: "money" },
        { label: "Total", value: (r) => r.total, kind: "money" },
        { label: "Credits invoice", value: (r) => r.creditsInvoice },
      ]} />}
      period={p.label}
      controls={p.controls}
      meta={`GSTR-1 extract   Every document issued in the period, credit notes and restaurant bills included`}
      csv={() => ({
        /* The columns a GSTR-1 upload wants. Credit notes carry their
           own row with the invoice they credit, because that is how the
           return reads them — not as an adjustment to the original. */
        headers: [
          "Invoice number", "Issued", "Document", "Recipient", "Recipient GSTIN", "Type",
          "Place of supply", "SAC", "Taxable value",
          "CGST", "SGST", "Total", "Credits invoice",
        ],
        rows: rows.map((r) => [
          r.number, r.issued, isBill(r) ? "Restaurant bill" : r.creditsInvoice ? "Credit note" : "Tax invoice",
          r.recipient ?? "", r.gstin ?? "", r.type,
          r.placeOfSupply ?? "", r.sac ?? "",
          r.taxable, r.cgst, r.sgst, r.total, r.creditsInvoice ?? "",
        ]),
      })}
    >
      {isLoading ? <Loading /> : (
        <>
          <ReportTable>
            <ReportHead columns={GST_COLUMNS} />
            <tbody>
              {rows.map((r, i) => (
                <Fragment key={`${isBill(r) ? "bill" : "inv"}-${r.number}`}>
                {i === invoices.length && (
                  <tr className="bg-grey-50 border-b border-grey-200">
                    <td colSpan={10} className="px-4 py-2 font-semibold text-ink-900">
                      Restaurant bills paid at the outlet
                    </td>
                  </tr>
                )}
                <tr className="border-b border-grey-100">
                  <td className="px-4 py-2 tabular text-ink-900">
                    {r.number}
                    {r.creditsInvoice && (
                      <span className="block text-2xs text-danger">
                        credits {r.creditsInvoice}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 tabular text-grey-600">{dateShort(r.issued)}</td>
                  <td className="px-4 py-2 text-grey-700">{r.recipient ?? "-"}</td>
                  <td className="px-4 py-2 tabular text-grey-600">
                    {/* A dash, not "URP". An unregistered recipient is a
                        fact; a code invented here would not be. */}
                    {r.gstin ?? <span className="text-grey-500">-</span>}
                  </td>
                  <td className="px-4 py-2 text-grey-600" data-gst-type>{r.type}</td>
                  <td className="px-4 py-2 text-grey-600">{r.placeOfSupply ?? "-"}</td>
                  <td className="px-4 py-2 text-right"><Amount value={r.taxable} format={money} /></td>
                  <td className="px-4 py-2 text-right"><Amount value={r.cgst} format={money} /></td>
                  <td className="px-4 py-2 text-right"><Amount value={r.sgst} format={money} /></td>
                  <td className="px-4 py-2 text-right"><Amount value={r.total} format={money} bold /></td>
                </tr>
                </Fragment>
              ))}
              {restaurant.length > 0 && (
                <tr className="border-b border-grey-200" data-restaurant-total>
                  <td colSpan={6} className="px-4 py-2 font-semibold text-ink-900">
                    Restaurant bills · {restaurant.length}
                  </td>
                  <td className="px-4 py-2 text-right"><Amount value={rt.taxable} format={money} bold /></td>
                  <td className="px-4 py-2 text-right"><Amount value={rt.cgst} format={money} bold /></td>
                  <td className="px-4 py-2 text-right"><Amount value={rt.sgst} format={money} bold /></td>
                  <td className="px-4 py-2 text-right"><Amount value={rt.total} format={money} bold /></td>
                </tr>
              )}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-6 text-center text-grey-500">
                    No invoice or restaurant bill was issued in this period.
                  </td>
                </tr>
              )}
              <tr className="bg-grey-50 border-t-2 border-ink-900">
                <td colSpan={6} className="px-4 py-2.5 font-semibold text-ink-900">
                  Total · {rows.length} document{rows.length === 1 ? "" : "s"}
                </td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.taxable} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.cgst} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.sgst} format={money} bold /></td>
                <td className="px-4 py-2.5 text-right"><Amount value={t.total} format={money} bold /></td>
              </tr>
            </tbody>
          </ReportTable>

          <p className="px-4 py-3 text-2xs text-grey-500 leading-relaxed border-t border-grey-200">
            Credit notes appear as their own rows with negative values, because
            that is how they are filed. Netting them into the invoice would
            leave this register disagreeing with the invoices actually issued.
            Place of supply is the property's state on every row - accommodation
            is supplied where the hotel is, so a hotel supply is never IGST.
          </p>
          <p className="px-4 pb-3 text-2xs text-grey-500 leading-relaxed">
            Restaurant bills are the bills paid at the outlet in cash, card or UPI, each a B2C
            document of the restaurant's own series, at its GST only (alcohol's VAT is not GST).
            A bill charged to a room or a function is on that stay's invoice above instead. Their
            GST adds up to the Manager report's restaurant CGST and SGST for the same days, less
            the bills charged to a room or a function. Each bill is halved as it printed, so CGST
            and SGST can differ from the Manager report's halves by a paisa a bill; their sum does not.
          </p>
        </>
      )}
    </ReportShell>
  );
}

/* ── The Form III register ────────────────────────────────────────── */

const CFORM_COLUMNS = [
  { key: "guest", label: "Guest" },
  { key: "passport", label: "Passport and visa" },
  { key: "arrival", label: "Arrival" },
  { key: "departure", label: "Departure" },
  { key: "filed", label: "Portal numbers" },
];

/* Form III's own order (G.S.R. 596(E)), then the portal's other boxes. */
const CFORM_CSV: Array<[string, keyof CFormRow]> = [
  ["Name (as in the passport)", "guest"], ["Nationality", "nationality"],
  ["Passport number", "passport"], ["Visa or OCI number", "visaNumber"],
  ["Visa type", "visaType"], ["Phone in India", "phoneInIndia"],
  ["Mobile in India", "mobileInIndia"], ["Phone outside India", "phoneAbroad"],
  ["Mobile outside India", "mobileAbroad"], ["Email", "email"],
  ["Remarks", "remarks"], ["Arrived from", "arrivedFrom"],
  ["Arrival (date and time)", "arrivedAt"], ["Purpose of visit", "purpose"],
  ["Other purpose", "purposeOther"], ["Previous place of stay", "previousStay"],
  ["Departure (date and time)", "departedAt"], ["Next destination", "nextDestination"],
  ["Gender", "gender"], ["Date of birth", "dateOfBirth"],
  ["Passport issued on", "passportIssuedOn"], ["Passport issued at", "passportIssuePlace"],
  ["Passport expiry", "passportExpiry"], ["Visa issued on", "visaIssuedOn"],
  ["Visa expiry", "visaExpiry"], ["Arrived in India on", "arrivedInIndiaOn"],
  ["Port of arrival", "arrivalPort"], ["Address abroad", "address"],
  ["Reference address in India", "refAddress"], ["Employed in India", "employedInIndia"],
  ["Room", "room"], ["Booked from", "arrived"], ["Booked to", "departed"],
  ["Portal number, arrival", "reference"], ["Portal number, departure", "departureReference"],
];

/** "YYYY-MM-DD HH:MM" in the property's clock, as the rest of the page prints a date. */
const when = (at: string) => `${dateShort(at.slice(0, 10))}, ${at.slice(11)}`;

export function CFormPage() {
  const hotelId = useHotel();

  const p = usePeriod(PTD_FROM);
  const { data, isLoading } = useQuery({
    queryKey: ["c-form", hotelId, p.from, p.to],
    queryFn: () => getCForm(hotelId, p.from, p.to),
    enabled: p.ok,
  });

  const rows = data?.rows ?? [];
  const unfiled = rows.filter((r) => !r.reference).length;

  return (
    <ReportShell
      title="Form III register"
      /* The files mask the passport and visa numbers to their last four (the
         ID rule of D27-383 item 1); the CSV stays the full filing extract. */
      files={<ExportButtons screen="c-form" rows={data ? rows : undefined} facts={[p.fact]}
        columns={CFORM_CSV.map(([label, k]) => ({
          label, value: (r: CFormRow) => r[k] as string | number | null,
          ...(k === "passport" || k === "visaNumber" ? { kind: "id" as const } : {}),
        }))} />}
      period={p.label}
      controls={p.controls}
      meta={`Arrivals in the period   ${unfiled} awaiting an FRRO number`}
      csv={() => ({
        headers: CFORM_CSV.map(([h]) => h),
        /* Blanks, not "unknown". A missing passport number on a Form III
           extract is a fact the person filing has to see and chase -
           filling it with a placeholder hides exactly the row that
           needs attention. */
        rows: rows.map((r) => CFORM_CSV.map(([, k]) => r[k] ?? "")),
      })}
    >
      {isLoading ? <Loading /> : (
        <>
          {/* Said on the page, not only in the code. Somebody reading
              this must not walk away believing the filing has happened. */}
          <p className="px-4 py-3 text-2xs text-ink-900 bg-brand-yellow-50 border-b border-brand-yellow-100 leading-relaxed">
            {data?.note ??
              "This system does not file with the FRRO. Filing happens on the government portal."}
          </p>

          <ReportTable>
            <ReportHead columns={CFORM_COLUMNS} />
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.guest}-${r.arrived}-${i}`} className="border-b border-grey-100">
                  <td className="px-4 py-2 text-ink-900">
                    {r.guest}
                    <span className="block text-2xs text-grey-500">
                      {r.nationality} · room {r.room}
                      {r.address ? ` · ${r.address}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular text-grey-700">
                    {r.passport ?? <Unknown what="No document was captured at check-in." />}
                    <span className="block text-2xs text-grey-500">
                      visa {r.visaNumber ?? "-"} · {r.visaType ?? "-"}
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular text-grey-600">
                    {r.arrivedAt ? when(r.arrivedAt) : dateShort(r.arrived)}
                    <span className="block text-2xs text-grey-500">
                      from {r.arrivedFrom ?? "-"} · {r.purpose ?? "-"}
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular text-grey-600">
                    {r.departedAt ? when(r.departedAt) : "In house"}
                    <span className="block text-2xs text-grey-500">
                      to {r.nextDestination ?? "-"}
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular text-2xs">
                    {r.reference
                      ? <span className="text-ink-900">{r.reference}</span>
                      : <span className="text-danger">not filed</span>}
                    {r.departedAt && (
                      <span className="block">
                        {r.departureReference
                          ? <span className="text-ink-900">{r.departureReference}</span>
                          : <span className="text-danger">departure not filed</span>}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-grey-500">
                    No foreign national arrived in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </ReportTable>

          <p className="px-4 py-3 text-2xs text-grey-500 leading-relaxed border-t border-grey-200">
            A blank passport is a guest whose document was not captured at
            check-in. It is shown rather than hidden: the filing cannot be made
            without it, and a report that looked complete would be worse than
            one that names the gap. The download carries every Form III field.
          </p>
        </>
      )}
    </ReportShell>
  );
}
