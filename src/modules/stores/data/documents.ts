import { api, ApiError } from "@/lib/api";

/* ══════════════════════════════════════════════════════════════════
   THE STORE'S DOCUMENTS (release 43, migrations 319 and 320)

   Notes, asks, the supplier bill and its return, the registers. Money is
   rupees as a number; a figure nobody has is null and shows a dash. The
   supplier bill's routes are Purchasing's on the server; the screen that
   records one is the Store's, so its calls are here.
   ══════════════════════════════════════════════════════════════════ */

export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; reason: string };
export type DocKind = "bill" | "issue" | "transfer" | "waste" | "return" | "ask" | "amenity" | "prep";

export const DOC_TITLE: Record<DocKind, string> = {
  bill: "Supplier bill", issue: "Issue note", transfer: "Move note", waste: "Waste note",
  return: "Return to supplier", ask: "Ask", amenity: "Room amenities", prep: "Preparation",
};

async function send<T>(path: string, method: string, body?: unknown): Promise<Result<T>> {
  try {
    const out = await api<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { ...(out as T), ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}

/* ── Notes ── */

export interface LineIn { itemId: string; quantity: number }

export const saveNote = (hotel: string, input: {
  kind: "issue" | "transfer" | "waste" | "prep"; storeId: string; toStoreId?: string; outletId?: string | null;
  department?: string | null; note?: string | null; askId?: string | null; lines: LineIn[];
  /** A preparation (326): what it made, and how many. */
  madeItemId?: string; madeQuantity?: number;
}) => send<{ id: string; number: string }>(`/api/hotels/${hotel}/stores/notes`, "POST", input);

export const undoDocument = (hotel: string, kind: DocKind, id: string, reason: string) =>
  send(kind === "bill" || kind === "return"
    ? `/api/hotels/${hotel}/purchasing/documents/${id}/undo`
    : `/api/hotels/${hotel}/stores/documents/${id}/undo`, "POST", { reason });

/* ── One document ── */

export interface DocLine {
  id: string; lineNo: number; itemId: string | null; item: string | null; unit: string | null;
  description: string | null; storeId: string | null; store: string | null; quantity: number | null;
  freeQuantity: number; rate: number | null; discount: number; gstRate: number | null; hsn: string | null;
  taxable: number | null; gst: number | null; returned: number;
  /** An ask's line. */
  issued?: number; pending?: number;
}

export interface StoreDocument {
  id: string; kind: DocKind; number: string; businessDate: string; createdAt: string; createdBy: string | null;
  createdById: string; storeId: string | null; store: string | null; toStoreId: string | null; toStore: string | null;
  outlet: string | null; department: string | null; supplierId: string | null; supplier: string | null;
  gstin: string | null; billNo: string | null; billDate: string | null; payment: "cash" | "credit" | null;
  dueOn: string | null; orderReference: string | null; againstId: string | null; againstNumber: string | null;
  freight: number | null; packing: number | null; roundOff: number | null; tds: number | null; total: number | null;
  gstClaimable: boolean | null; creditNoteNo: string | null; creditNoteDate: string | null; note: string | null;
  cancelled: { at: string; by: string | null; reason: string } | null;
  hasPhoto: boolean; hotelName: string; hotelGstin: string | null;
  /** Room amenities (326): the room and the stay's booking reference. */
  room: string | null; stayReference: string | null;
  /** A preparation (326): what it made, how many, and its cost per unit (null: an input had no cost). */
  madeItem: string | null; madeUnit: string | null; madeQuantity: number | null; madeUnitCost: number | null;
  lines: DocLine[];
  /** A note's lines: a move's two halves as one. */
  moves: { item: string; unit: string; quantity: number; from: string; to: string | null }[];
  /** An ask's notes; a bill's returns. */
  notes: { id: string; number: string; day: string }[];
  returns: { id: string; number: string; day: string; total: number; creditNoteNo: string }[];
  mayUndo: boolean;
}

export const getDocument = (hotel: string, id: string) =>
  api<StoreDocument>(`/api/hotels/${hotel}/stores/documents/${id}`);

/* ── Asks ── */

export interface Ask {
  id: string; number: string; day: string; at: string; who: string | null; storeId: string; store: string;
  toStore: string | null; department: string | null; note: string | null;
  lines: { itemId: string; item: string; unit: string; quantity: number; issued: number; pending: number }[];
  state: "pending" | "issued" | "closed"; closeReason: string | null;
}
export const getAsks = (hotel: string, all: boolean) =>
  api<{ asks: Ask[]; mayAsk: boolean; mayIssue: boolean; mayClose: boolean }>(
    `/api/hotels/${hotel}/stores/asks${all ? "?all=1" : ""}`);
export const saveAsk = (hotel: string, input: {
  storeId: string; fromStoreId?: string | null; department?: string | null; note?: string | null; lines: LineIn[];
}) => send<{ id: string; number: string }>(`/api/hotels/${hotel}/stores/asks`, "POST", input);
export const closeAsk = (hotel: string, id: string, reason: string) =>
  send(`/api/hotels/${hotel}/stores/asks/${id}/close`, "POST", { reason });
export const getAskers = (hotel: string) =>
  api<{ roles: { role: string; may: boolean }[]; mayChange: boolean }>(`/api/hotels/${hotel}/stores/askers`);
export const setAsker = (hotel: string, role: string, may: boolean) =>
  send(`/api/hotels/${hotel}/stores/askers/${role}`, "PUT", { may });

/* ── The supplier bill (Purchasing's routes) ── */

export interface BillForm {
  suppliers: { id: string; name: string; gstin: string | null }[];
  orders: { id: string; reference: string; supplierId: string | null }[];
  today: string;
}
export const getBillForm = (hotel: string) => api<BillForm>(`/api/hotels/${hotel}/purchasing/bill-form`);

export interface BillIn {
  supplierId: string; billNo: string; billDate: string; payment: "cash" | "credit"; dueOn: string | null;
  purchaseRequestId: string | null; gstClaimable: boolean;
  lines: { itemId: string; storeId: string; quantity: number; freeQuantity: number; rate: number | null;
           discount: number; gstRate: number | null; expiresOn: string | null }[];
  expenses: { description: string; amount: number | null; gstRate: number | null }[];
  freight: number; packing: number; roundOff: number; tds: number; total: number; note: string | null;
}
export const saveBill = (hotel: string, input: BillIn) =>
  send<{ id: string; number: string }>(`/api/hotels/${hotel}/purchasing/bills`, "POST", input);
export const saveReturn = (hotel: string, billId: string, input: {
  creditNoteNo: string; creditNoteDate: string; note: string | null; lines: { lineId: string; quantity: number }[];
}) => send<{ id: string; number: string; total: number }>(`/api/hotels/${hotel}/purchasing/bills/${billId}/return`, "POST", input);

/* ── Registers ── */

export type Cell = { qty: number; value: number | null };
export const REGISTER_COLUMNS = [
  ["received", "Received"], ["movedIn", "Moved in"], ["made", "Made"], ["correctedUp", "Counted more"],
  ["issued", "Issued"], ["usedToMake", "Used to make"], ["movedOut", "Moved out"], ["wasted", "Wasted"], ["returned", "Returned"],
  ["correctedDown", "Counted less"],
] as const;
export type RegisterColumn = (typeof REGISTER_COLUMNS)[number][0];
export type RegisterRow = { id: string; name: string; unit: string; category: string | null; opening: Cell; closing: Cell }
  & Record<RegisterColumn, Cell>;

/** What a register is valued at (release 44): the running average, or the last purchase cost. */
export type Basis = "average" | "last";
const period = (from: string, to: string, store?: string | null, basis: Basis = "average") =>
  `from=${from}&to=${to}${store ? `&store=${store}` : ""}${basis === "last" ? "&value=last" : ""}`;

/** The register's reads throw their reason, so the screen shows it. */
async function read<T>(path: string): Promise<T> {
  const out = await send<T>(path, "GET");
  if (!out.ok) throw new Error(out.reason);
  return out;
}
export const getRegister = (hotel: string, from: string, to: string, store: string | null, basis: Basis = "average") =>
  read<{ items: RegisterRow[] }>(`/api/hotels/${hotel}/stores/register?${period(from, to, store, basis)}`);

export interface LedgerRow {
  id: string; day: string; kind: string; store: string | null; doc: string | null; who: string | null; at: string | null;
  quantity: number | null; value: number | null; balance: number; balanceValue: number | null;
}
export const getLedger = (hotel: string, item: string, from: string, to: string, store: string | null, basis: Basis = "average") =>
  read<{ item: { id: string; name: string; unit: string }; rows: LedgerRow[] }>(
    `/api/hotels/${hotel}/stores/items/${item}/ledger?${period(from, to, store, basis)}`);

export interface BookEntry {
  type: "document" | "movement"; id: string; kind: string; number: string | null; day: string; at: string;
  who: string | null; store: string | null; toStore?: string | null; supplier?: string | null; billNo?: string | null;
  department?: string | null; outlet?: string | null; room?: string | null; lines?: number; item?: string; unit?: string; quantity?: number;
  value: number | null; total?: number | null; cancelled?: boolean;
}
export const getDayBook = (hotel: string, from: string, to: string) =>
  read<{ entries: BookEntry[]; totals: Record<"received" | "issued" | "wasted" | "returned", number | null> }>(
    `/api/hotels/${hotel}/stores/day-book?${period(from, to)}`);

/* ── The reorder sheet: one Ask to buy per store (Purchasing's request) ── */

export const askToBuy = (hotel: string, input: { storeId: string; reason: string; lines: LineIn[] }) =>
  send<{ request: { id: string; reference: string } }>(`/api/hotels/${hotel}/purchasing/requests`, "POST", input);
