import { api, ApiError } from "@/lib/api";
import { moneyPrecise } from "@/lib/format";

/* ══════════════════════════════════════════════════════════════════
   LINEN TO AN OUTSIDE LAUNDRY — the seam

   The server is `api/src/modules/laundry/outside.ts`; every shape here is
   its answer. MONEY IS WHOLE PAISE on this path, never a decimal: the box
   a person types in is read by `paiseOf` below, exactly, and a figure
   shown is `rupees(paise)`. A blank rate is `null` here and is refused by
   the server and the table - it is never sent as 0.
   ══════════════════════════════════════════════════════════════════ */

/** "1,250.50" -> 125050. Null for blank, zero, three decimals or letters:
    none of them is a rate. Exact - no floating-point arithmetic on money. */
export function paiseOf(text: string): number | null {
  const t = text.replace(/[,\s₹]/g, "");
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return paise > 0 ? paise : null;
}

/** Paise as rupees for the eye. A missing figure is a dash, never a zero. */
export const rupees = (paise: number | null | undefined): string =>
  paise === null || paise === undefined ? "-" : moneyPrecise(paise / 100);

export type Result<T> = ({ ok: true } & T) | { ok: false; reason: string };

export interface LinenItem { id: string; name: string; unit: string }
export interface LaundryRate { itemId: string; itemName: string; ratePaise: number }
export interface OutsideLaundry {
  id: string; name: string; phone: string | null; isActive: boolean; rates: LaundryRate[];
}
export interface SentNote {
  id: string; number: string; status: "open" | "cancelled"; notes: string | null;
  sentOn: string; laundryId: string; laundry: string;
  sent: number; back: number; short: number; pending: number;
}
export interface SentLine { id: string; itemName: string; sent: number; back: number; short: number; pending: number }
/** Linen closed short: it will not come back. Who and when are the server's. */
export interface ShortLine {
  id: string; itemName: string; quantity: number; reason: string; by: string | null; at: string | null;
}
export interface Receipt {
  id: string; number: string; receivedOn: string; notes: string | null; billed: boolean;
  lines: Array<{ itemName: string; quantity: number }> | null;
}
export type SentNoteDetail = SentNote & {
  madeAt: string | null; laundryPhone: string | null; hotelName: string;
  lines: SentLine[]; receipts: Receipt[]; shorts: ShortLine[];
};
export interface PendingRow {
  noteId: string; number: string; sentOn: string; laundry: string;
  itemName: string; sent: number; pending: number; daysOut: number;
}
export interface UnbilledReceipt {
  id: string; number: string; receivedOn: string; noteNumber: string;
  lines: Array<{ itemId: string; itemName: string; quantity: number }>;
}
export interface BillLine {
  itemId: string; itemName: string; qtyBilled: number; ratePaise: number;
  agreedRatePaise: number | null; qtyCameBack: number; amountPaise: number;
}
export interface Bill {
  id: string; billNumber: string; billDate: string; notes: string | null;
  laundryId: string; laundry: string; lines: BillLine[];
  receipts: Array<{ number: string; receivedOn: string }>;
  billedPaise: number; expectedPaise: number | null; differences: string[];
}
export interface ReportRow {
  laundry: string; itemName: string; sent: number; back: number;
  billedQty: number; billedPaise: number;
}

const base = (code: string) => `/api/hotels/${code}/laundry/outside`;

/* ⚠ THE READS THROW (as laundry.ts's do): a read that failed must never draw
   "nothing is out at the laundry". A refusal arrives as a 403 with its own
   sentence, which the screens show. */
export const getLaundries = (code: string) =>
  api<{ laundries: OutsideLaundry[]; items: LinenItem[] }>(`${base(code)}/laundries`);
export const getSent = (code: string) =>
  api<{ businessDate: string; notes: SentNote[] }>(`${base(code)}/sent`);
export const getSentNote = async (code: string, id: string) =>
  (await api<{ data: SentNoteDetail }>(`${base(code)}/sent/${id}`)).data;
export const getPending = (code: string) =>
  api<{ today: string; rows: PendingRow[]; totals: Array<{ laundry: string; itemName: string; pending: number }> }>(`${base(code)}/pending`);
export const getReport = (code: string, from: string, to: string) =>
  api<{ from: string; to: string; rows: ReportRow[];
        totals: { sent: number; back: number; billedQty: number; billedPaise: number } }>(
    `${base(code)}/report?from=${from}&to=${to}`);
export const getUnbilled = (code: string, laundryId: string) =>
  api<{ receipts: UnbilledReceipt[]; rates: Array<{ itemId: string; ratePaise: number }> }>(
    `${base(code)}/unbilled?laundryId=${laundryId}`);
export const getBills = (code: string) => api<{ bills: Bill[] }>(`${base(code)}/bills`);

async function call<T>(path: string, body: unknown): Promise<Result<T>> {
  try {
    const out = await api<T>(path, { method: "POST", body: JSON.stringify(body) });
    return { ...(out as T), ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}

export const addLaundry = (code: string, input: { name: string; phone?: string }) =>
  call<unknown>(`${base(code)}/laundries`, input);
export const setLaundry = (code: string, id: string, input: { isActive?: boolean; phone?: string }) =>
  call<unknown>(`${base(code)}/laundries/${id}`, input);
export const setRate = (code: string, id: string, input: { itemId: string; ratePaise: number }) =>
  call<unknown>(`${base(code)}/laundries/${id}/rates`, input);
export const sendLinen = (code: string, input: {
  laundryId: string; notes?: string; lines: Array<{ itemId: string; quantity: number }>;
}) => call<{ data: { id: string; number: string } }>(`${base(code)}/sent`, input);
export const cancelNote = (code: string, id: string) => call<unknown>(`${base(code)}/sent/${id}/cancel`, {});
export const receiveLinen = (code: string, id: string, input: {
  notes?: string; lines: Array<{ lineId: string; quantity: number }>;
}) => call<{ data: { number: string; pending: number } }>(`${base(code)}/sent/${id}/back`, input);
export const closeShort = (code: string, id: string, input: { lineId: string; quantity: number; reason: string }) =>
  call<unknown>(`${base(code)}/sent/${id}/short`, input);
export const addBill = (code: string, input: {
  laundryId: string; billNumber: string; billDate: string; notes?: string; receiptIds: string[];
  lines: Array<{ itemId: string; qtyBilled: number; ratePaise: number }>;
}) => call<{ data: { id: string } }>(`${base(code)}/bills`, input);
