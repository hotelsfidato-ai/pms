import { api, ApiError } from "@/lib/api";
import type { Upi } from "../flows/UpiQr";
import { fetchOr } from "@/data/repositories/http";

/* ══════════════════════════════════════════════════════════════════
   BILLING — over HTTP, as of CP9e

   Receipts, billable folios, the rate grid and the night-audit
   checklist.

   Two things are still deliberately NOT done, and each is refused with
   its reason on the face of the screen rather than quietly missing:

     · NO INVOICE NUMBER IS ISSUED. 5EFH154 is the hotel's real next
       GST number, and a number shown here but never printed on a filed
       return leaves a hole in a statutory sequence.

     · THE NIGHT AUDIT DOES NOT RUN. It rolls the business date, and
       the business date is still a constant. Everything it would CHECK
       is computed anyway — that is the part a manager reads.
   ══════════════════════════════════════════════════════════════════ */


/* ── Payments ────────────────────────────────────────────────────── */

export interface PaymentRow {
  id: string;
  businessDate: string;
  at: string;
  guest: string;
  roomNumber: string;
  reference: string;
  method: string;
  description: string;
  amount: number;
  /** Who took it, by name; null where nobody was recorded. */
  user: string | null;
  reversed: boolean;
}

export interface PaymentsByMethod {
  method: string;
  count: number;
  amount: number;
}

/**
 * A payment is a negative posting. Reversed receipts stay in the list
 * struck through rather than vanishing — the ledger is append-only, and
 * a receipt that disappeared is one somebody would go looking for.
 */
export async function listPayments(hotelId: string): Promise<PaymentRow[]> {
  if (!hotelId) return [];
  return fetchOr<PaymentRow[]>(`/api/hotels/${hotelId}/payments`, []);
}

/** Live receipts by method — reversed lines excluded, as they must be. */
export async function paymentsByMethod(hotelId: string): Promise<PaymentsByMethod[]> {
  const rows = (await listPayments(hotelId)).filter((r) => !r.reversed);
  const map = new Map<string, PaymentsByMethod>();

  for (const r of rows) {
    const entry = map.get(r.method) ?? { method: r.method, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount = Math.round((entry.amount + r.amount) * 100) / 100;
    map.set(r.method, entry);
  }

  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

/* ── Billable folios ─────────────────────────────────────────────── */

/** One BILL of a departed stay (QA FI-1): a split stay has one row per bill. */
export interface BillableRow {
  folioId: string;
  stayId: string;
  reference: string;
  guest: string;
  roomNumber: string;
  roomType: string;
  source: string;
  arrival: string;
  departure: string;
  nights: number;
  /** Who its tax invoice is addressed to: the company, or the guest. */
  billTo: string;
  /** How many bills the stay has; more than one is a split stay. */
  bills: number;
  charges: number;
  tax: number;
  paid: number;
  balance: number;
  /** Only a settled folio can be invoiced. */
  status: "settled" | "outstanding" | "overpaid";
  /**
   * The tax invoice already issued against this stay, or null.
   *
   * A departed folio that has been billed is not "ready to bill". The
   * row stays visible — it keeps the stay's link to its number — but
   * the Issue button becomes the number.
   */
  invoice: string | null;
}

/** Every departed stay's bills, or one stay's (D27-341). */
export async function listBillable(hotelId: string, stayId?: string): Promise<BillableRow[]> {
  if (!hotelId) return [];
  return fetchOr<BillableRow[]>(
    `/api/hotels/${hotelId}/billable${stayId ? `?stay=${encodeURIComponent(stayId)}` : ""}`, []);
}

export interface InvoiceSeriesState {
  prefix: string;
  /** The financial year the series belongs to — GST numbering resets. */
  finYear: string;
  next: string;
  issued: number;
  note: string;
}

/**
 * The property's real GST invoice series, from the database.
 *
 * This read the FIXTURE until Stage 8, and its comment said why: "there
 * is no `invoice_series` row to read until something issues from it.
 * Modelling a counter nothing increments would suggest it is being
 * kept." That was right, and it stopped being true the moment issuing
 * landed — a fictional counter shown beside real invoice numbers is
 * worse than the honest placeholder it replaced.
 */
export async function getInvoiceSeries(hotelId: string): Promise<InvoiceSeriesState[]> {
  if (!hotelId) return [];
  return fetchOr<InvoiceSeriesState[]>(
    `/api/hotels/${hotelId}/invoice-series`, [],
  );
}

/* ══════════════════════════════════════════════════════════════════
   TAX INVOICES — Stage 8

   The InvoicesPage carried a notice for eight checkpoints saying that
   issuing would move to that screen "at Stage 8, when the numbers are
   recorded rather than displayed". These are what records them.

   A number shown but never recorded leaves a hole in a GST series, and
   a hole in a GST series is a question from an assessor — which is why
   nothing here generates a number for display.
   ══════════════════════════════════════════════════════════════════ */

export interface IssuedInvoice {
  number: string;
  recipient: string | null;
  total: number;
  taxTotal: number;
  issuedAt: string;
  businessDate: string | null;
  isCreditNote: boolean;
  /** The credit note that cancelled this one, if any. */
  creditedBy: string | null;
}

export interface InvoiceLine {
  description: string;
  category: string;
  amount: number;
  taxRate: number;
  taxAmount: number;
  date: string;
  /** Its kind's SAC as the invoice was issued (D27-258 Q6); null: a dash. */
  sac?: string | null;
  /** Alcohol on a proforma bill (D21-91): its VAT, never CGST and SGST
      (taxRate and taxAmount are then 0). A tax invoice never carries one. */
  vat?: { rate: number; amount: number };
}

export interface InvoiceDetail {
  /** Absent from an answer from before 2 December: the kept copy is filed by it. */
  id?: string;
  number: string;
  finYear: string;
  issuedAt: string;
  issuedBy: string | null;
  businessDate: string | null;
  supplier: {
    name: string; address: string | null; city: string | null;
    state: string | null; gstin: string | null;
    /** The hotel's FSSAI licence number (A16), null until typed. */
    fssai?: string | null;
    /** How to reach the hotel, and its PAN (D27-342). */
    phone?: string | null; email?: string | null; website?: string | null; pan?: string | null;
    /** The name on the GST certificate as issued (296); null or absent: none set. */
    legalName?: string | null;
  };
  /** The stay the bill is for (D27-342); null on a group's or a function's bill. */
  stay?: {
    reference: string; guest: string; roomType: string; room: string | null;
    /** The registration card's number (D27-344); none for a stay checked in before it. */
    grCardNo?: number | null;
    adults: number; children: number; plan: string | null; nights: number;
    /** "09 Oct 2026, 14:05", or the booked day where the trail has no time. */
    arrival: string; departure: string; source: string | null;
    checkedInBy: string | null; checkedOutBy: string | null;
    /** The bill's number on its stay, oldest first ("Folio No."); a tax invoice's only. */
    billNo?: number | null;
    /** The channel's own booking id ("TA Voucher No"); null: none. */
    taVoucher?: string | null;
  } | null;
  /** Money received on this bill, refunds as negatives (D27-342). */
  payments?: { date: string; description: string; amount: number }[];
  recipient: {
    name: string | null; gstin: string | null; address: string | null;
    /** The recipient's State: its GSTIN's, else the party's as recorded; null: blank. */
    state?: string | null;
    /** Its GST state code, "29" (Rule 46(e)); null where the State names none. */
    stateCode?: string | null;
  };
  /** The PROPERTY's state, always — IGST Act s.12(3)(b). */
  placeOfSupply: string | null;
  sacCode: string;
  lines: InvoiceLine[];
  taxableValue: number;
  /** `rate` is null when the bill's lines do not share one rate — since
      067 a single folio can hold a room at 5% beside a suite at 18%,
      and there is then no single rate the header can honestly name.
      The document shows a rate-wise summary instead. */
  cgst: { rate: number | null; amount: number };
  sgst: { rate: number | null; amount: number };
  taxTotal: number;
  total: number;
  creditsInvoiceId: string | null;
  /** The number of the invoice this note cancels. */
  creditsNumber: string | null;
  /** The date of the invoice this note cancels, "17 Oct 2026" (CGST Rule 53(1A)(g)). */
  creditsDate?: string | null;
  reason: string | null;
  creditedBy: string | null;
  /** D22-44: the VAT bill issued with it for the alcohol, if any. */
  vatBill?: string | null;
  /** The restaurant's charges with no tax (354): on the guest's bill, never among these lines. */
  untaxed?: { description: string; amount: number }[];
  /** A group's master bill's invoice, which nothing sends (D27-307 (4)). */
  masterBill?: boolean;
  /** The hotel's UPI ID and payee for the QR while it is owed (migration 275); null: none. */
  upi?: Upi | null;
  /** The hotel's stamp in force when it was issued (D14-16, migration 334),
      as a file: { type, data base64 }. Null or absent: none prints. */
  stamp?: { type: string; data: string } | null;
}

/* ── VAT bills for alcohol (D22-44)─────────────────────────────────
   Issued beside the GST document of the same sale, from their own series,
   and cancelled like a credit note. */

export interface IssuedVatBill {
  number: string;
  recipient: string | null;
  total: number;
  vatTotal: number;
  issuedAt: string;
  isCancellation: boolean;
  cancelledBy: string | null;
}

export interface VatBillDetail {
  number: string;
  finYear: string;
  issuedAt: string;
  issuedBy: string | null;
  businessDate: string | null;
  supplier: { name: string; address: string | null; city: string | null; state: string | null };
  recipient: string | null;
  /** The GST tax invoice it was issued with, or the restaurant bill it is for. */
  invoice: string | null;
  order: string | null;
  lines: { description: string; qty: number | null; amount: number }[];
  discount: number;
  taxableValue: number;
  vatRate: number | null;
  vatTotal: number;
  total: number;
  cancelsNumber: string | null;
  reason: string | null;
  cancelledBy: string | null;
  /** The hotel's stamp in force when it was issued (D14-16), as a file; null: none. */
  stamp?: { type: string; data: string } | null;
}

export async function listVatBills(hotelId: string): Promise<IssuedVatBill[]> {
  if (!hotelId) return [];
  return fetchOr<IssuedVatBill[]>(`/api/hotels/${hotelId}/vat-bills`, []);
}

export async function getVatBill(hotelId: string, number: string): Promise<VatBillDetail | null> {
  if (!hotelId || !number) return null;
  return fetchOr<VatBillDetail | null>(
    `/api/hotels/${hotelId}/vat-bills/${encodeURIComponent(number)}`, null,
  );
}

export async function listInvoices(hotelId: string): Promise<IssuedInvoice[]> {
  if (!hotelId) return [];
  return fetchOr<IssuedInvoice[]>(`/api/hotels/${hotelId}/invoices`, []);
}

export async function getInvoice(
  hotelId: string, number: string,
): Promise<InvoiceDetail | null> {
  if (!hotelId || !number) return null;
  return fetchOr<InvoiceDetail | null>(
    `/api/hotels/${hotelId}/invoices/${encodeURIComponent(number)}`, null,
  );
}

/** Issue the tax invoice for one bill of a stay. The number comes from the
    database. */
export async function issueInvoice(
  hotelId: string, stayId: string, folioId: string,
): Promise<{ ok: boolean; number?: string; vatBill?: string | null; reason?: string; duplicate?: boolean }> {
  return api(`/api/hotels/${hotelId}/stays/${stayId}/invoice`, {
    method: "POST", body: JSON.stringify({ folioId }),
  });
}

/** Issue the tax invoice for a group's master bill (D27-305 (10)), from the
    same series. */
export async function issueGroupInvoice(
  hotelId: string, groupId: string,
): Promise<{ ok: boolean; number?: string; vatBill?: string | null; reason?: string; duplicate?: boolean }> {
  return api(`/api/hotels/${hotelId}/groups/${groupId}/invoice`, { method: "POST" });
}

/**
 * Cancels an issued invoice by issuing a credit note against it.
 *
 * AN INVOICE IS NEVER EDITED and never deleted — a GST document that
 * changes after it was given to a guest is the one an auditor asks
 * about. The correction is its own numbered document that points back
 * at the original.
 *
 * The refusals come back as `{ ok: false, reason }` rather than as an
 * exception, because every one of them is something a person at the
 * desk has to act on: the invoice is already credited, it IS a credit
 * note, the reason is missing. Rule 6.
 */
export async function issueCreditNote(
  hotelId: string, number: string, reason: string,
): Promise<{ ok: true; number: string } | { ok: false; reason: string }> {
  return withReason(
    `/api/hotels/${hotelId}/invoices/${encodeURIComponent(number)}/credit-note`, reason);
}

/** Cancels a VAT bill the same way (D22-44): a bill of its own, from the VAT
    series, with the reason the server requires. */
export async function cancelVatBill(
  hotelId: string, number: string, reason: string,
): Promise<{ ok: true; number: string } | { ok: false; reason: string }> {
  return withReason(
    `/api/hotels/${hotelId}/vat-bills/${encodeURIComponent(number)}/cancel`, reason);
}

/** Adds the company's GSTIN to an issued tax invoice (release 38): the server
    issues a credit note against it and a new invoice to the company, in one
    go. `number` is the new invoice's. */
export async function reissueToCompany(
  hotelId: string, number: string, to: { company: string; gstin: string; address: string },
): Promise<{ ok: true; number: string } | { ok: false; reason: string }> {
  return withReason(`/api/hotels/${hotelId}/invoices/${encodeURIComponent(number)}/reissue`, to);
}

/** Records a print of a tax invoice or credit note (299) and says whether it
    is the first ever. Not recorded (no connection, refused): treated as a
    later print, so a copy is never left unmarked by mistake. */
export async function recordPrint(hotelId: string, number: string): Promise<boolean> {
  return api<{ first: boolean }>(`/api/hotels/${hotelId}/invoices/${encodeURIComponent(number)}/printed`, { method: "POST" })
    .then((r) => r.first === true, () => false);
}

async function withReason(
  url: string, reason: string | object,
): Promise<{ ok: true; number: string } | { ok: false; reason: string }> {
  try {
    return await api(url, { method: "POST", body: JSON.stringify(typeof reason === "string" ? { reason } : reason) });
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}
