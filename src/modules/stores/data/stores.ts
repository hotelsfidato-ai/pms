import { api, ApiError, apiBase, authHeaders, billTooBig } from "@/lib/api";

/* ══════════════════════════════════════════════════════════════════
   THE STORE

   What the hotel keeps and where it went. A ledger, built like the
   folio because it is the same shape.

   ON HAND IS DERIVED, always, from the movements. There is no
   quantity column to read and none to go stale — a stock figure that
   can disagree with its own history is worse than no stock figure.

   AN ITEM HAS NO PRICE. A DELIVERY has a price. `unitCost` is the
   weighted average of what was actually paid, and it is NULL until
   something has been received — an item nobody has bought has no
   value, and zero would claim it is worthless.
   ══════════════════════════════════════════════════════════════════ */

export type StockKind =
  | "receipt" | "issue" | "wastage" | "adjustment" | "return"
  /** Crockery and cutlery only, with who (D27-242). */
  | "breakage";

/** Every kind the history reads back: a move between stores too (106). */
export type MovementKind = StockKind | "transfer";

/** A store at the property: where stock is kept (104, 106). */
export interface StoreSummary {
  id: string;
  name: string;
  /** Switched off in Places and suppliers. Listed only while it still holds
      something, so it can be emptied. */
  isActive: boolean;
  /** Where stock recorded before stores existed went, and where a dialog
      starts when no store is picked (D17-2). */
  isMain: boolean;
}

export interface StoreList {
  /** The Main store first. */
  stores: StoreSummary[];
  items: StockItem[];
  /** Where an issue can go: the hotel's outlets, switched on (D22-20). */
  outlets: { id: string; name: string }[];
  /** The hotel's business date: "today" for the tiles (D27-242). */
  businessDate: string;
  /** How many days before its use-by a delivery is flagged (D27-383 item 11),
      the property's calendar day it counts from, and whether this person may
      change it (the owner, an Admin or the GM - the server's answer). */
  expiry: { warnDays: number; today: string; mayChange: boolean };
  /** Who may be named as having broken something: the people rostered here.
      Empty for anybody who does not record a breakage. */
  people: { id: string; name: string }[];
  /** Where crockery and cutlery is in use (D27-242): the hotel's restaurants,
      bars and kitchens in Places and suppliers. Nothing is received into one. */
  inUse: { id: string; name: string; kind: string; isActive: boolean }[];
}

/** One group of the fourteen days (D27-238): an item's movements of one kind,
    in one place, on one day, summed. `value` is null when any of them has no
    value - a dash, never a part. */
export interface DayRow {
  itemId: string; placeId: string; date: string; kind: string;
  outletId: string | null; quantity: number; value: number | null;
}

export interface StoreDays {
  today: string;
  /** Fourteen business days, the last one `end` (today unless asked). */
  days: string[];
  rows: DayRow[];
  /** Rooms occupied each day, as the reports count them. */
  occupied: Record<string, number>;
  /** What each outlet sold, before GST, by outlet id then day - or null for a
      role that may not read reports (D27-242 Q4). */
  sales: Record<string, Record<string, number>> | null;
  /** How the food cost is counted; null shows the % as a dash (Q5). */
  foodCostBasis: "before_gst" | null;
}

export interface StockItem {
  id: string;
  name: string;
  unit: string;
  category: string | null;
  /** Sorted under its category (297, the owner's template); null for none. */
  subCategory?: string | null;
  /** The hotel's own item code (297). */
  code?: string | null;
  /** For an item counted in cylinders: the FULL ones (D25-18). */
  onHand: number;
  /** The level set in each store, by store id (D25-12). A store with none is
      absent: a dash, never "below" - which is not "warn me when it runs out". */
  levels: Record<string, number>;
  /** "Fill up to" in each store (297's par level), by store id; absent is none set. */
  pars?: Record<string, number>;
  /** The item's HSN and GST % (297): a supplier bill's starting figures. */
  hsn?: string | null;
  gstRate?: number | null;
  /** The last priced delivery's cost per unit and its supplier; null for none. */
  lastCost?: number | null;
  lastSupplier?: string | null;
  /** The stores switched on where it is at or below its level (D25-14).
      Derived on the server so a list and a report cannot disagree. */
  lowIn: string[];
  low: boolean;
  /** Counted in "cylinder" (D25-18): shows full and empty, and a deposit. */
  cylinder: boolean;
  empties: number;
  emptiesByStore: Record<string, number>;
  /** Typed on the item (D25-19); null until typed - a dash. */
  cylindersOnDeposit: number | null;
  depositPerCylinder: number | null;
  depositHeld: number | null;
  /** On deposit, less full and empty in the stores. Null with no deposit. */
  inUse: number | null;
  /** A bottle's size in ml (D27-354): counted as full bottles and ml. */
  sizeMl?: number | null;
  /** The codes a barcode scanner reads off it (305), with who added each. */
  barcodes?: { code: string; addedBy: string | null; addedAt: string }[];
  /** Null until something has been received. A dash, never a zero. */
  unitCost: number | null;
  value: number | null;
  /** What each store holds, by store id. A store holding none of it is
      absent, and reads as a dash. */
  byStore: Record<string, number>;
  lastMovement: string | null;
  movements: number;
  isActive: boolean;
  /** Crockery and cutlery: may be in use at a restaurant, bar or kitchen. */
  crockery: boolean;
  /** Every place it ever came into (not undone): "Run out" is a place that
      had some and holds none. */
  heldIn: string[];
  /** What moved today, by kind: the places it moved in. */
  today: Partial<Record<"receipt" | "issue" | "wastage" | "breakage", string[]>>;
  /** The business date each place last counted it, by place id. */
  lastCounted: Record<string, string>;
  /** On an order sent and not yet delivered, by store id (Purchasing). */
  onOrder: Record<string, number>;
  /** Asked to buy and not yet ordered or refused, by store id (Purchasing). */
  requested?: Record<string, number>;
  /** Each delivery still on a shelf whose use-by is past, or within the
      hotel's warning (D27-383 item 11), oldest first. Worked out on the
      server, first expiring first out; an item with no use-by has none. */
  expiry: ExpiryLot[];
}

export interface ExpiryLot {
  storeId: string;
  /** What is left of that delivery in that store. */
  quantity: number;
  useBy: string;
  /** The business day it was received. */
  receivedOn: string;
  /** The use-by is before today. */
  expired: boolean;
}

export interface StockMovement {
  id: string;
  date: string;
  kind: MovementKind;
  /** Signed: positive came in, negative went out. A move is its half INTO a
      store, so it is positive. */
  quantity: number;
  unitCost: number | null;
  supplier: string | null;
  reference: string | null;
  note: string | null;
  outlet: string | null;
  who: string | null;
  /** The store it happened in. */
  store: string;
  /** For a move, or the undo of one: the stores at either end. */
  fromStore: string | null;
  toStore: string | null;
  /** This row UNDID another. */
  isReversal: boolean;
  /** When it did: the kind of the row it undid, so the history can say
      "Undo of a delivery" rather than "Adjusted" (STO-6). */
  reversesKind: MovementKind | null;
  /** This row WAS undone. Different fact, and the history is unreadable
      without both. */
  reversed: boolean;
  /** Empty cylinders, not full ones (D25-18). */
  empty: boolean;
  /** A delivery's GST as the bill says it; null is not recorded (D27-238). */
  gst: { rate: number; amount: number; claimable: boolean } | null;
  expiresOn: string | null;
  /** An issue's department, as typed. */
  department: string | null;
  /** Who broke it; null is not known. */
  brokenBy: string | null;
  /** A delivery with a photo of the supplier's bill on it (5 December). */
  photo: boolean;
}

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; reason: string };

/* THE READS THROW (STO-2). They ended in `catch { return [] }`, so a store
   that could not be read arrived at the screen as an empty one: with the
   server unreachable, nine items read "Nothing in the store yet — Add the
   first". The screen tells failed from empty now, the way the till (POS-4)
   and Rooms do. */
export async function getStore(hotelId: string): Promise<StoreList> {
  if (!hotelId) {
    return { stores: [], items: [], outlets: [], businessDate: "", people: [], inUse: [], expiry: { warnDays: 7, today: "", mayChange: false } };
  }
  return api<StoreList>(`/api/hotels/${hotelId}/stores`);
}

/** The fourteen business days ending `end` (today when not given). Throws,
    like every read here (STO-2). */
export async function getStoreDays(hotelId: string, end?: string): Promise<StoreDays> {
  return api<StoreDays>(`/api/hotels/${hotelId}/stores/days${end ? `?end=${end}` : ""}`);
}

export async function getStockHistory(
  hotelId: string, itemId: string,
): Promise<StockMovement[]> {
  if (!hotelId || !itemId) return [];
  const out = await api<{ movements: StockMovement[] }>(
    `/api/hotels/${hotelId}/stores/items/${itemId}/movements`);
  return out.movements;
}

export async function addStockItem(
  hotelId: string,
  input: {
    name: string; unit: string; category?: string;
    reorderLevel?: number | null;
    crockery?: boolean;
  },
): Promise<Result<{ id: string }>> {
  return call(`/api/hotels/${hotelId}/stores/items`, "POST", input);
}

/** Record a movement.

    `quantity` is ALWAYS POSITIVE from here. The kind decides the
    direction and the server applies the sign — a screen that has to
    remember to send -5 for an issue will one day send 5 and quietly
    double the stock. */
export async function recordStockMovement(
  hotelId: string,
  input: {
    itemId: string;
    kind: StockKind;
    quantity: number;
    unitCost?: number | null;
    /** X-1 (D27-120): a cost of 0 only when ticked Free. */
    unitCostFree?: boolean;
    supplier?: string;
    reference?: string;
    note?: string;
    outletId?: string | null;
    /** Which store. Required (106): the server refuses a movement that does
        not say. */
    locationId: string;
    /** A cylinder item (D25-18): empties back on an issue, empties the
        supplier took on a delivery. Required there; 0 is an answer. */
    emptiesBack?: number;
    emptiesTaken?: number;
    /** A delivery's GST, all three or none, and its expiry (D27-238). */
    gstRate?: number; gstAmount?: number; gstClaimable?: boolean;
    expiresOn?: string;
    /** An issue's department, as typed (D27-242). */
    department?: string;
    /** A breakage's who: a person's id, or null for Not known. */
    brokenBy?: string | null;
  },
): Promise<Result<{
  id: string; onHand: number; onHandHere: number; emptiesHere: number | null;
  store: string; unit: string; name: string;
}>> {
  return call(`/api/hotels/${hotelId}/stores/movements`, "POST", input);
}

/** An item's levels per store (null clears one), and a cylinder's deposit
    (null is "not typed"). Only what is named changes. */
export async function setStockItem(
  hotelId: string, itemId: string,
  input: {
    levels?: Record<string, number | null>;
    /** "Fill up to" per store (release 43). */
    pars?: Record<string, number | null>;
    cylindersOnDeposit?: number | null;
    depositPerCylinder?: number | null;
    crockery?: boolean;
  },
): Promise<Result> {
  return call(`/api/hotels/${hotelId}/stores/items/${itemId}`, "PATCH", input);
}

/** Put a barcode on an item, or take one off (305). One code, one item, per hotel. */
export async function addBarcode(hotelId: string, itemId: string, code: string): Promise<Result> {
  return call(`/api/hotels/${hotelId}/stores/items/${itemId}/barcodes`, "POST", { code });
}
export async function removeBarcode(hotelId: string, itemId: string, code: string): Promise<Result> {
  return call(`/api/hotels/${hotelId}/stores/items/${itemId}/barcodes/${encodeURIComponent(code)}`, "DELETE");
}

/** The item a scanned code names, in this hotel's list - or none. */
export const itemByBarcode = <T extends { barcodes?: { code: string }[] }>(items: T[], code: string): T | undefined =>
  items.find((i) => (i.barcodes ?? []).some((b) => b.code === code));

/** How many days before its use-by a delivery is flagged, 1 to 90 (D27-383 item 11). */
export async function setExpiryWarning(hotelId: string, days: number): Promise<Result> {
  return call(`/api/hotels/${hotelId}/stores/expiry-warning`, "PUT", { days });
}

/** One line of a count: what the sheet showed as the book, and what was
    counted. A blank line is not sent - never a zero (D25-17). */
export interface CountLine {
  itemId: string; empty: boolean; book: number; counted: number; reason?: string;
}

/** Save a store's count: one correction per difference (D25-15..17). */
export async function saveStockCount(
  hotelId: string, input: { locationId: string; lines: CountLine[] },
): Promise<Result<{ recorded: number; matched: number; store: string }>> {
  return call(`/api/hotels/${hotelId}/stores/counts`, "POST", input);
}

/** Move stock from one store to another: one act, both halves (106). */
export async function moveStock(
  hotelId: string,
  input: { itemId: string; fromId: string; toId: string; quantity: number; note?: string },
): Promise<Result<{
  transferId: string; name: string; unit: string;
  from: { name: string; onHand: number }; to: { name: string; onHand: number };
}>> {
  return call(`/api/hotels/${hotelId}/stores/transfers`, "POST", input);
}

/** Undo one. Both rows stay — the store's history is what somebody
    reads when the count is wrong. */
export async function reverseStockMovement(
  hotelId: string, movementId: string, note?: string,
): Promise<Result<{ id: string }>> {
  return call(
    `/api/hotels/${hotelId}/stores/movements/${movementId}/reverse`,
    "POST", { note });
}

async function call<T>(
  path: string, method: string, body?: unknown,
): Promise<Result<T>> {
  try {
    const out = await api<T & { ok?: boolean }>(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { ...(out as T), ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}

/* A store list from a file: the Excel or CSV template, read on the server
   (importFromFile in @/data/repositories, kind "items", the owner's
   5 December). */

/* THE SUPPLIER'S BILL, PHOTOGRAPHED (the owner, 5 December): on a delivery -
   a receipt here, or a purchase order received on Purchasing's screen. The
   bar bill's calls (purchasing/data/barBills.ts): a form, never JSON, never
   held offline; the newest photo is the one shown, and none is deleted. */
const photoPath = async (hotelId: string, deliveryId: string) =>
  `${await apiBase()}/api/hotels/${hotelId}/stores/deliveries/${deliveryId}/photo`;

export async function attachDeliveryPhoto(hotelId: string, deliveryId: string, file: File): Promise<Result> {
  const tooBig = billTooBig(file);
  if (tooBig) return { ok: false, reason: tooBig };
  const form = new FormData();
  form.set("file", file);
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(await photoPath(hotelId, deliveryId), { method: "POST", headers, body: form });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; reason?: string; error?: string } | null;
    return res.ok && body?.ok ? { ok: true }
      : { ok: false, reason: body?.reason ?? body?.error ?? "The photo was not saved." };
  } catch {
    return { ok: false, reason: "The photo needs the connection. Add it when you are back online." };
  }
}

/** The photo, fetched with the person's own sign-in, as an address only this browser opens. */
export async function deliveryPhoto(hotelId: string, deliveryId: string): Promise<Result<{ url: string }>> {
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(await photoPath(hotelId, deliveryId), { headers });
    if (!res.ok) return { ok: false, reason: "The photo could not be opened." };
    return { ok: true, url: URL.createObjectURL(await res.blob()) };
  } catch {
    return { ok: false, reason: "The photo needs the connection." };
  }
}
