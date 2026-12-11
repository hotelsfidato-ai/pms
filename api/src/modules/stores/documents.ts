import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { businessDateFor } from "../../businessDate.ts";
import type { Client } from "../../db.ts";
import { ROLES } from "../../permissions.ts";
import { holdsRoleAt, mayStock, STOCK_REFUSED, type StockAction } from "./stockGrants.ts";
import { figure, hotelFor, onHandIn, storeAt, writeMovement } from "./stores.ts";

/* ══════════════════════════════════════════════════════════════════
   THE STORE'S DOCUMENTS (release 43, lane STORE; FLOWS-20 items 15-17, 20)

   HotelMate's paperwork, on Fidato's ledger (migration 319):
   - An ISSUE, MOVE or WASTE NOTE with many lines: one numbered document,
     each line the movement the Store already records (issue, transfer,
     wastage), a printed slip. Undone whole, with a reason.
   - An ASK (a requisition): the kitchen or housekeeping asks a store for
     items; the store issues all or part of it with a note; what is not
     issued stays pending until issued or closed. Who may ask is a setting
     per property (320), as who may ask to buy is.
   - The STOCK REGISTER for any From-To, per store or all, and an item's
     LEDGER with a running balance; and the STORE DAY BOOK.
   The supplier bill and its return are Purchasing's (supplierBills.ts),
   on the same table, through this file's door.

   VALUES are the running average the Store already keeps
   (app.stock_movement_costs, D27-238): each movement at its moment's
   average, a delivery at what was paid. A movement and its undo are left
   out of the register and the ledger together: they cancel.

   Every refusal comes before the first write (MEMORY 243).

   GET  /:code/stores/documents/:id       a document, whole          view
   POST /:code/stores/notes               an issue, move or waste note  create
   POST /:code/stores/documents/:id/undo  a note undone whole          edit
   GET  /:code/stores/asks                asks; ?all=1 closed too      view or may ask
   POST /:code/stores/asks                an ask                       may ask (320)
   POST /:code/stores/asks/:id/close      closed, with a reason        edit, or who asked
   GET  /:code/stores/askers              who may ask                  view
   PUT  /:code/stores/askers/:role        switch a role                owner, admin
   GET  /:code/stores/register            the stock register           view
   GET  /:code/stores/items/:id/ledger    one item's ledger            view
   GET  /:code/stores/day-book            the day book (From-To)       view
   ══════════════════════════════════════════════════════════════════ */

export const documents = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const forbid = (reason: string) => ({ forbidden: reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
/** A quantity as typed: more than zero, at most three decimals. */
const isQuantity = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e9 && Math.abs(Math.round(v * 1000) - v * 1000) < 1e-6;

const NOTE_KINDS = ["issue", "transfer", "waste", "prep"] as const;
type NoteKind = (typeof NOTE_KINDS)[number];

/* ── The door: a document, and its lines written as its movements ──── */

/** A new document, numbered (app.next_stock_document_no, which holds this
    hotel's lock until the transaction ends). */
export async function newDocument(
  client: Client, hotelId: string, staffId: string,
  f: {
    kind: string; storeId?: string | null; toStoreId?: string | null; outletId?: string | null;
    department?: string | null; supplierId?: string | null; supplier?: string | null;
    billNo?: string | null; billDate?: string | null; payment?: "cash" | "credit" | null; dueOn?: string | null;
    purchaseRequestId?: string | null; againstId?: string | null;
    freight?: number | null; packing?: number | null; roundOff?: number | null; tds?: number | null;
    total?: number | null; gstClaimable?: boolean | null;
    creditNoteNo?: string | null; creditNoteDate?: string | null; note?: string | null;
    /** An amenity issue's room and stay; a preparation's made item and yield (326). */
    roomId?: string | null; reservationId?: string | null; madeItemId?: string | null; madeQuantity?: number | null;
  },
): Promise<{ id: string; number: string; businessDate: string }> {
  const day = await businessDateFor(client, hotelId);
  const { rows: [n] } = await client.query<{ no: string }>(
    "select app.next_stock_document_no($1, $2, $3::date) as no", [hotelId, f.kind, day]);
  const { rows: [doc] } = await client.query<{ id: string }>(
    `insert into stock_documents
       (hotel_id, kind, number, business_date, store_id, to_store_id, outlet_id, department, supplier_id,
        supplier, bill_no, bill_date, payment, due_on, purchase_request_id, against_id, freight, packing,
        round_off, tds, total, gst_claimable, credit_note_no, credit_note_date, note, created_by,
        room_id, reservation_id, made_item_id, made_quantity)
     values ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12::date,$13,$14::date,$15,$16,$17,$18,$19,$20,$21,$22,
             $23,$24::date,$25,$26,$27,$28,$29,$30)
     returning id::text`,
    [hotelId, f.kind, n!.no, day, f.storeId ?? null, f.toStoreId ?? null, f.outletId ?? null,
     f.department?.trim() || null, f.supplierId ?? null, f.supplier ?? null, f.billNo?.trim() || null,
     f.billDate ?? null, f.payment ?? null, f.dueOn ?? null, f.purchaseRequestId ?? null, f.againstId ?? null,
     f.freight ?? null, f.packing ?? null, f.roundOff ?? null, f.tds ?? null, f.total ?? null,
     f.gstClaimable ?? null, f.creditNoteNo?.trim() || null, f.creditNoteDate ?? null, f.note?.trim() || null,
     staffId, f.roomId ?? null, f.reservationId ?? null, f.madeItemId ?? null, f.madeQuantity ?? null]);
  return { id: doc!.id, number: n!.no, businessDate: day };
}

/** Every movement written inside `fn` is a line of this document (319's
    trigger reads the setting): a move's two halves and an undo's rows too. */
export async function asDocument<T>(client: Client, documentId: string, fn: () => Promise<T>): Promise<T> {
  await client.query("select set_config('app.stock_document', $1, true)", [documentId]);
  try {
    return await fn();
  } finally {
    await client.query("select set_config('app.stock_document', '', true)");
  }
}

/** The document's movements that stand: not an undo, not undone. */
const LIVE_MOVES = `m.reverses_id is null and not exists (select 1 from stock_movements r where r.reverses_id = m.id)`;

/** Would undoing this document's movements leave any store with less than
    nothing (STO-11)? The refusal, or null. */
export async function undoProblem(client: Client, documentId: string): Promise<string | null> {
  const { rows } = await client.query<{ name: string; unit: string; store: string; quantity: string; held: string }>(
    `select i.name, i.unit, l.name as store, sum(m.quantity)::text as quantity,
            app.stock_on_hand(m.item_id, m.location_id)::text as held
       from stock_movements m join stock_items i on i.id = m.item_id join locations l on l.id = m.location_id
      where m.document_id = $1 and not m.empty and ${LIVE_MOVES}
      group by i.name, i.unit, l.name, m.item_id, m.location_id`, [documentId]);
  for (const r of rows) {
    const after = Number(r.held) - Number(r.quantity);
    if (after < 0) {
      return `Undoing it would leave −${figure(-after)} ${r.unit} of ${r.name} in ${r.store}: `
        + `${figure(-after)} ${r.unit} of it has already gone out. Correct the count instead.`;
    }
  }
  return null;
}

/** Undo every movement of the document that stands, each by its own row
    (app.reverse_stock_movement), a move's two halves together. The caller
    has asked undoProblem and every refusal first. */
export async function undoMovements(client: Client, staffId: string, documentId: string, reason: string) {
  const { rows } = await client.query<{ id: string }>(
    `select distinct on (coalesce(m.transfer_id::text, m.id::text)) m.id::text
       from stock_movements m where m.document_id = $1 and ${LIVE_MOVES}
      order by coalesce(m.transfer_id::text, m.id::text), m.id`, [documentId]);
  await asDocument(client, documentId, async () => {
    for (const r of rows) {
      await client.query("select app.reverse_stock_movement($1, $2, $3)", [r.id, staffId, reason]);
    }
  });
  await client.query(
    "update stock_documents set cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 where id = $1",
    [documentId, staffId, reason]);
}

/** A return to the supplier (FLOWS-20 item 19): the Store's own checks - a
    store here, never below zero - and its one insert. Purchasing's return
    asks it line by line, inside asDocument, after every refusal. */
export async function returnFromStore(
  client: Client, hotelId: string, staffId: string,
  input: { itemId: string; storeId: string; quantity: number; supplier: string; reference: string },
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const store = await storeAt(client, hotelId, input.storeId);
  if (!store) return { ok: false, reason: "That is not a store at this property." };
  const held = await onHandIn(client, input.itemId, store.id);
  if (input.quantity > held) return { ok: false, reason: `${store.name} holds ${figure(held)} of it.` };
  const id = await writeMovement(client, hotelId, staffId, {
    itemId: input.itemId, storeId: store.id, kind: "return", signed: -input.quantity,
    supplier: input.supplier, reference: input.reference,
  });
  return { ok: true, id };
}

/* ── Values: the running average, walked per item ──────────────────── */

interface Walked {
  id: string; item: string; store: string; kind: string; quantity: number; day: string;
  doc: string | null; docKind: string | null; who: string | null; at: string; transfer: string | null;
  /** Rupees per unit at its moment; null: not valued. */
  unit: number | null;
  /** The average after it, for what is held then. */
  average: number | null;
}

/** Valued at the running (weighted) average, or at the last purchase cost
    (release 44, decision 4): a switch on the report only - stored costs never change. */
export type Basis = "average" | "last";

/** Every movement that stands, to `to`, per item in the order written, each
    with its value per unit and the average after it. A move's halves take the
    average of the moment; a movement and its undo are left out together.
    At the last purchase cost: a delivery at what was paid, every other
    movement and what is held at the last price paid before it (a dash before
    the first priced delivery). A preparation's output is its item's price. */
async function walk(
  client: Client, hotelId: string, to: string, itemId: string | null, basis: Basis = "average",
): Promise<Map<string, Walked[]>> {
  const { rows } = await client.query<{
    id: string; item: string; store: string; kind: string; quantity: string; day: string;
    doc: string | null; doc_kind: string | null; who: string | null; at: string; transfer: string | null;
    unit_value: string | null; average_after: string | null; costed: boolean;
  }>(
    `with costs as (
       select c.* from stock_items i cross join lateral app.stock_movement_costs(i.id) c
        where i.hotel_id = $1 and ($3::uuid is null or i.id = $3::uuid))
     select m.id::text, m.item_id::text as item, m.location_id::text as store, m.kind, m.quantity::text,
            to_char(m.business_date, 'YYYY-MM-DD') as day, d.number as doc, d.kind as doc_kind,
            app.colleague_name(m.moved_by, m.hotel_id) as who,
            app.hotel_clock(m.hotel_id, m.moved_at, 'HH24:MI') as at, m.transfer_id::text as transfer,
            c.unit_value::text, c.average_after::text, c.movement_id is not null as costed
       from stock_movements m
       left join costs c on c.movement_id = m.id
       left join stock_documents d on d.id = m.document_id
      where m.hotel_id = $1 and m.business_date <= $2::date and not m.empty
        and ($3::uuid is null or m.item_id = $3::uuid) and ${LIVE_MOVES}
      order by m.item_id, m.id`, [hotelId, to, itemId]);
  const out = new Map<string, Walked[]>();
  let avg: number | null = null;
  let last: number | null = null;
  let current = "";
  for (const r of rows) {
    if (r.item !== current) { current = r.item; avg = null; last = null; }
    let unit = r.costed ? (r.unit_value === null ? null : Number(r.unit_value)) : avg;
    if (r.costed) avg = r.average_after === null ? null : Number(r.average_after);
    if (basis === "last") {
      if (r.kind === "receipt" && r.unit_value !== null) last = Number(r.unit_value);
      unit = r.kind === "receipt" && r.unit_value !== null ? Number(r.unit_value) : last;
    }
    const list = out.get(r.item) ?? [];
    list.push({ id: r.id, item: r.item, store: r.store, kind: r.kind, quantity: Number(r.quantity), day: r.day,
      doc: r.doc, docKind: r.doc_kind, who: r.who, at: r.at, transfer: r.transfer, unit,
      average: basis === "last" ? last : avg });
    out.set(r.item, list);
  }
  return out;
}

/** Paise of a quantity at a rupee value per unit; null when not valued. */
const paise = (qty: number, unit: number | null): number | null => (unit === null ? null : Math.round(qty * unit * 100));
const rupees = (p: number | null) => (p === null ? null : p / 100);

/** The register's columns: in by kind, out by kind. */
const COLUMNS = ["received", "movedIn", "made", "correctedUp",
                 "issued", "usedToMake", "movedOut", "wasted", "returned", "correctedDown"] as const;
/** The first four are in, the rest out. */
const INS = 4;
type Column = (typeof COLUMNS)[number];
const columnOf = (kind: string, qty: number, docKind: string | null): Column => {
  /* A preparation (326): what it made, and what went into it. */
  if (docKind === "prep" && (kind === "receipt" || kind === "issue")) return qty >= 0 ? "made" : "usedToMake";
  switch (kind) {
    case "receipt": return qty >= 0 ? "received" : "returned";
    case "transfer": return qty >= 0 ? "movedIn" : "movedOut";
    case "adjustment": return qty >= 0 ? "correctedUp" : "correctedDown";
    case "issue": return "issued";
    case "return": return "returned";
    default: return "wasted"; // wastage, breakage
  }
};

/** What a store (or all) held of an item before `from`, and through to `to`. */
function registerRow(moves: Walked[], from: string, store: string | null) {
  let opening = 0;
  let averageBefore: number | null = null;
  let averageAfter: number | null = null;
  const cells = Object.fromEntries(COLUMNS.map((c) => [c, { qty: 0, value: 0 as number | null }])) as
    Record<Column, { qty: number; value: number | null }>;
  for (const m of moves) {
    const here = store === null || m.store === store;
    if (m.day < from) {
      if (here) opening += m.quantity;
      averageBefore = m.average;
    } else {
      if (here) {
        const cell = cells[columnOf(m.kind, m.quantity, m.docKind)];
        cell.qty += Math.abs(m.quantity);
        const v = paise(Math.abs(m.quantity), m.unit);
        cell.value = cell.value === null || v === null ? null : cell.value + v;
      }
    }
    averageAfter = m.average;
  }
  const closing = opening + COLUMNS.slice(0, INS).reduce((s, c) => s + cells[c].qty, 0)
    - COLUMNS.slice(INS).reduce((s, c) => s + cells[c].qty, 0);
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  return {
    opening: { qty: round3(opening), value: rupees(opening === 0 ? 0 : paise(opening, averageBefore)) },
    ...Object.fromEntries(COLUMNS.map((c) => [c, { qty: round3(cells[c].qty), value: rupees(cells[c].value) }])),
    closing: { qty: round3(closing), value: rupees(closing === 0 ? 0 : paise(closing, averageAfter)) },
  } as Record<"opening" | "closing" | Column, { qty: number; value: number | null }>;
}

/** From and To, checked; the refusal in a sentence, or null. */
const periodProblem = (from: unknown, to: unknown) =>
  !isDate(from) || !isDate(to) ? "Pick a From and a To date."
    : from > to ? "From is after To. Swap them." : null;

async function guard(client: Client, code: string, action: StockAction) {
  const hotelId = await hotelFor(client, code);
  if (!hotelId) return { hotelId: null, refusal: null };
  if (!(await mayStock(client, hotelId, action))) return { hotelId, refusal: STOCK_REFUSED[action] };
  return { hotelId, refusal: null };
}

/* ── The stock register (FLOWS-20 item 15) ─────────────────────────── */

documents.get("/:code/stores/register", async (c) => {
  const { from, to } = c.req.query();
  const store = c.req.query("store") || null;
  const basis: Basis = c.req.query("value") === "last" ? "last" : "average";
  const wrong = periodProblem(from, to);
  if (wrong) return c.json(refuse(wrong), 409);
  if (store && !UUID.test(store)) return c.json(refuse("That is not a store at this property."), 409);
  const body = await withSession(c.get("subject"), async (client) => {
    const { hotelId, refusal } = await guard(client, c.req.param("code"), "view");
    if (!hotelId) return null;
    if (refusal) return forbid(refusal);
    if (store && !(await storeAt(client, hotelId, store))) return refuse("That is not a store at this property.");
    const { rows: items } = await client.query<{ id: string; name: string; unit: string; category: string | null }>(
      "select id::text, name, unit, category from stock_items where hotel_id = $1 order by category nulls last, name",
      [hotelId]);
    const moves = await walk(client, hotelId, to!, null, basis);
    return {
      ok: true as const, from, to, store, basis,
      items: items
        .map((i) => ({ id: i.id, name: i.name, unit: i.unit, category: i.category,
          ...registerRow(moves.get(i.id) ?? [], from!, store) }))
        /* An item that never moved, here or in the period: not a line. */
        .filter((r) => r.opening.qty !== 0 || r.closing.qty !== 0
          || COLUMNS.some((col) => r[col].qty !== 0)),
    };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body, body.ok ? 200 : 409);
});

/* ── One item's ledger, with a running balance ──────────────────────── */

documents.get("/:code/stores/items/:id/ledger", async (c) => {
  const { from, to } = c.req.query();
  const store = c.req.query("store") || null;
  const basis: Basis = c.req.query("value") === "last" ? "last" : "average";
  const itemId = c.req.param("id");
  const wrong = periodProblem(from, to);
  if (wrong) return c.json(refuse(wrong), 409);
  if (!UUID.test(itemId) || (store && !UUID.test(store))) return c.json(refuse("No such item in this store."), 409);
  const body = await withSession(c.get("subject"), async (client) => {
    const { hotelId, refusal } = await guard(client, c.req.param("code"), "view");
    if (!hotelId) return null;
    if (refusal) return forbid(refusal);
    const { rows: [item] } = await client.query<{ name: string; unit: string }>(
      "select name, unit from stock_items where id = $1 and hotel_id = $2", [itemId, hotelId]);
    if (!item) return refuse("No such item in this store.");
    const { rows: places } = await client.query<{ id: string; name: string }>(
      "select id::text, name from locations where hotel_id = $1", [hotelId]);
    const placeName = new Map(places.map((p) => [p.id, p.name]));
    const moves = (await walk(client, hotelId, to!, itemId, basis)).get(itemId) ?? [];
    let balance = 0;
    let average: number | null = null;
    const rows = [];
    for (const m of moves) {
      const here = store === null || m.store === store;
      if (m.day < from!) { if (here) balance += m.quantity; average = m.average; continue; }
      if (rows.length === 0) {
        rows.push({ id: "opening", day: from!, kind: "opening", store: null, doc: null, who: null, at: null,
          quantity: null, value: null, balance: Math.round(balance * 1000) / 1000,
          balanceValue: rupees(balance === 0 ? 0 : paise(balance, average)) });
      }
      average = m.average;
      if (!here) continue;
      balance += m.quantity;
      rows.push({ id: m.id, day: m.day, kind: m.kind, store: placeName.get(m.store) ?? null, doc: m.doc, who: m.who,
        at: m.at, quantity: m.quantity, value: rupees(paise(m.quantity, m.unit)),
        balance: Math.round(balance * 1000) / 1000, balanceValue: rupees(balance === 0 ? 0 : paise(balance, average)) });
    }
    if (rows.length === 0) {
      rows.push({ id: "opening", day: from!, kind: "opening", store: null, doc: null, who: null, at: null,
        quantity: null, value: null, balance: Math.round(balance * 1000) / 1000,
        balanceValue: rupees(balance === 0 ? 0 : paise(balance, average)) });
    }
    return { ok: true as const, item: { id: itemId, ...item }, from, to, store, basis, rows };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body, body.ok ? 200 : 409);
});

/* ── The store day book (FLOWS-20 item 20) ──────────────────────────── */

documents.get("/:code/stores/day-book", async (c) => {
  const { from, to } = c.req.query();
  const wrong = periodProblem(from, to);
  if (wrong) return c.json(refuse(wrong), 409);
  const body = await withSession(c.get("subject"), async (client) => {
    const { hotelId, refusal } = await guard(client, c.req.param("code"), "view");
    if (!hotelId) return null;
    if (refusal) return forbid(refusal);
    const all = await walk(client, hotelId, to!, null);
    /* A movement's value, by its id: what the day book adds up. Undone ones
       are not in the walk, and count nothing. */
    const value = new Map<string, number | null>();
    for (const list of all.values()) for (const m of list) {
      if (m.day >= from!) value.set(m.id, paise(m.quantity, m.unit));
    }
    const { rows } = await client.query<{
      id: string; kind: string; number: string; day: string; at: string; who: string | null;
      store: string | null; to_store: string | null; supplier: string | null; bill_no: string | null;
      department: string | null; outlet: string | null; total: string | null; cancelled: boolean;
      room: string | null; line_count: number; moves: { id: string; kind: string; quantity: string }[];
    }>(
      `select d.id::text, d.kind, d.number, to_char(d.business_date, 'YYYY-MM-DD') as day,
              app.hotel_clock(d.hotel_id, d.created_at, 'HH24:MI') as at,
              app.colleague_name(d.created_by, d.hotel_id) as who,
              s.name as store, t.name as to_store, d.supplier, d.bill_no, d.department, o.name as outlet,
              d.total::text, d.cancelled_at is not null as cancelled,
              (select r.number from rooms r where r.id = d.room_id) as room,
              (select count(*)::int from stock_document_lines l where l.document_id = d.id) as line_count,
              coalesce((select json_agg(json_build_object('id', m.id::text, 'kind', m.kind, 'quantity', m.quantity::text))
                          from stock_movements m where m.document_id = d.id and m.reverses_id is null), '[]') as moves
         from stock_documents d
         left join locations s on s.id = d.store_id
         left join locations t on t.id = d.to_store_id
         left join pos_outlets o on o.id = d.outlet_id
        where d.hotel_id = $1 and d.business_date between $2::date and $3::date
        order by d.created_at`, [hotelId, from, to]);
    const { rows: singles } = await client.query<{
      id: string; kind: string; day: string; at: string; who: string | null; store: string; item: string;
      unit: string; quantity: string; supplier: string | null; department: string | null; transfer: string | null;
    }>(
      `select m.id::text, m.kind, to_char(m.business_date, 'YYYY-MM-DD') as day,
              app.hotel_clock(m.hotel_id, m.moved_at, 'HH24:MI') as at,
              app.colleague_name(m.moved_by, m.hotel_id) as who, l.name as store, i.name as item, i.unit,
              m.quantity::text, m.supplier, m.department, m.transfer_id::text as transfer
         from stock_movements m join locations l on l.id = m.location_id join stock_items i on i.id = m.item_id
        where m.hotel_id = $1 and m.business_date between $2::date and $3::date and m.document_id is null
          and not m.empty and ${LIVE_MOVES}
        order by m.moved_at, m.id`, [hotelId, from, to]);
    /* In and out, in rupees: what came in (deliveries; moves cancel between
       stores and are left out), what went out (issued, wasted, returned). */
    const totals = { received: 0 as number | null, issued: 0 as number | null, wasted: 0 as number | null,
                     returned: 0 as number | null };
    const add = (key: keyof typeof totals, p: number | null) => {
      totals[key] = totals[key] === null || p === null ? null : totals[key]! + Math.abs(p);
    };
    const tally = (kind: string, qty: number, p: number | null) => {
      if (kind === "receipt" && qty > 0) add("received", p);
      else if (kind === "issue") add("issued", p);
      else if (kind === "wastage" || kind === "breakage") add("wasted", p);
      else if (kind === "return") add("returned", p);
    };
    const entries = [
      ...rows.map((d) => {
        const live = d.moves.filter((m) => value.has(m.id));
        let docValue: number | null = 0;
        for (const m of live) {
          const v = value.get(m.id)!;
          /* A move's value is counted once: its out half. */
          if (m.kind === "transfer" && Number(m.quantity) > 0) continue;
          /* A preparation (326) is worth what went into it, once; it turns
             stock into stock, so it is neither received nor issued. */
          if (d.kind === "prep" && m.kind === "receipt") continue;
          docValue = docValue === null || v === null ? null : docValue + Math.abs(v);
          if (d.kind !== "prep") tally(m.kind, Number(m.quantity), v);
        }
        return { type: "document" as const, id: d.id, kind: d.kind, number: d.number, day: d.day, at: d.at,
          who: d.who, store: d.store, toStore: d.to_store, supplier: d.supplier, billNo: d.bill_no,
          department: d.department, outlet: d.outlet, room: d.room,
          /* A move's two halves are one line. */
          lines: d.line_count || d.moves.filter((m) => !(m.kind === "transfer" && Number(m.quantity) > 0)
            && !(d.kind === "prep" && m.kind === "receipt")).length,
          value: d.kind === "ask" || d.cancelled ? null : rupees(docValue), total: d.total === null ? null : Number(d.total),
          cancelled: d.cancelled };
      }),
      ...singles
        .filter((m) => !(m.kind === "transfer" && Number(m.quantity) > 0))
        .map((m) => {
          const v = value.get(m.id) ?? null;
          tally(m.kind, Number(m.quantity), v);
          return { type: "movement" as const, id: m.id, kind: m.kind, number: null, day: m.day, at: m.at, who: m.who,
            store: m.store, item: m.item, unit: m.unit, quantity: Math.abs(Number(m.quantity)),
            supplier: m.supplier, department: m.department, value: rupees(v === null ? null : Math.abs(v)) };
        }),
    ].sort((a, b) => (a.day + a.at).localeCompare(b.day + b.at));
    return {
      ok: true as const, from, to, entries,
      totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, rupees(v)])),
    };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body, body.ok ? 200 : 409);
});

/* ── A document, whole ─────────────────────────────────────────────── */

documents.get("/:code/stores/documents/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json(refuse("No such document here."), 409);
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const asker = await mayAsk(client, hotelId);
    if (!(await mayStock(client, hotelId, "view")) && !asker) return forbid(STOCK_REFUSED.view);
    const { rows: [d] } = await client.query<Record<string, unknown> & { id: string; kind: string; against_id: string | null }>(
      `select d.id::text, d.kind, d.number, to_char(d.business_date, 'YYYY-MM-DD') as "businessDate",
              app.hotel_clock(d.hotel_id, d.created_at, 'DD Mon YYYY, HH24:MI') as "createdAt",
              app.colleague_name(d.created_by, d.hotel_id) as "createdBy", d.created_by::text as "createdById",
              d.store_id::text as "storeId", s.name as store, d.to_store_id::text as "toStoreId", t.name as "toStore",
              o.name as outlet, d.department, d.supplier_id::text as "supplierId", d.supplier, sup.gstin,
              d.bill_no as "billNo", to_char(d.bill_date, 'YYYY-MM-DD') as "billDate", d.payment,
              to_char(d.due_on, 'YYYY-MM-DD') as "dueOn", r.reference as "orderReference",
              d.against_id::text, a.number as "againstNumber",
              d.freight::float8, d.packing::float8, d.round_off::float8 as "roundOff", d.tds::float8, d.total::float8,
              d.gst_claimable as "gstClaimable", d.credit_note_no as "creditNoteNo",
              to_char(d.credit_note_date, 'YYYY-MM-DD') as "creditNoteDate", d.note,
              case when d.cancelled_at is null then null else json_build_object(
                'at', app.hotel_clock(d.hotel_id, d.cancelled_at, 'DD Mon YYYY, HH24:MI'),
                'by', app.colleague_name(d.cancelled_by, d.hotel_id), 'reason', d.cancel_reason) end as cancelled,
              exists (select 1 from attachments x where x.hotel_id = d.hotel_id and x.subject_table = 'stock_documents'
                         and x.subject_id = d.id) as "hasPhoto",
              h.name as "hotelName", h.gstin as "hotelGstin",
              /* An amenity issue: the room and the booking's reference, never the
                 guest's name (the Store's readers do not all read bookings, D27-142). */
              rm.number as room, res.reference as "stayReference",
              mi.name as "madeItem", mi.unit as "madeUnit", d.made_quantity::float8 as "madeQuantity",
              (select m.unit_cost::float8 from stock_movements m
                where m.document_id = d.id and m.kind = 'receipt' and m.reverses_id is null
                order by m.id limit 1) as "madeUnitCost"
         from stock_documents d
         join hotels h on h.id = d.hotel_id
         left join rooms rm on rm.id = d.room_id
         left join reservations res on res.id = d.reservation_id
         left join stock_items mi on mi.id = d.made_item_id
         left join locations s on s.id = d.store_id
         left join locations t on t.id = d.to_store_id
         left join pos_outlets o on o.id = d.outlet_id
         left join suppliers sup on sup.id = d.supplier_id
         left join purchase_requests r on r.id = d.purchase_request_id
         left join stock_documents a on a.id = d.against_id
        where d.hotel_id = $1 and d.id = $2`, [hotelId, id]);
    if (!d) return refuse("No such document here.");

    /* The lines a bill, a return or an ask carries; a note's lines are its movements. */
    const { rows: lines } = await client.query(
      `select l.id::text, l.line_no as "lineNo", l.item_id::text as "itemId", i.name as item, i.unit,
              l.description, l.store_id::text as "storeId", st.name as store, l.quantity::float8,
              l.free_quantity::float8 as "freeQuantity", l.rate::float8, l.discount::float8,
              l.gst_rate::float8 as "gstRate", l.hsn, l.taxable::float8, l.gst::float8,
              /* A bill line: what its live returns took back. */
              coalesce((select sum(x.quantity) from stock_document_lines x join stock_documents xd on xd.id = x.document_id
                         where x.against_line_id = l.id and xd.cancelled_at is null), 0)::float8 as returned
         from stock_document_lines l
         left join stock_items i on i.id = l.item_id
         left join locations st on st.id = l.store_id
        where l.document_id = $1 order by l.line_no`, [id]);
    const { rows: moves } = await client.query<{
      item: string; unit: string; store: string; quantity: string; transfer: string | null; item_id: string;
    }>(
      `select i.name as item, i.unit, l.name as store, m.quantity::text, m.transfer_id::text as transfer,
              m.item_id::text
         from stock_movements m join stock_items i on i.id = m.item_id join locations l on l.id = m.location_id
        where m.document_id = $1 and m.reverses_id is null and not m.empty order by m.id`, [id]);
    /* An ask: what each line has had, by the notes made for it that stand. */
    let issued: Record<string, number> = {};
    let notes: { id: string; number: string; day: string }[] = [];
    if (d.kind === "ask") {
      issued = await issuedFor(client, id);
      ({ rows: notes } = await client.query(
        `select id::text, number, to_char(business_date, 'YYYY-MM-DD') as day from stock_documents
          where against_id = $1 and cancelled_at is null order by created_at`, [id]));
    }
    /* A bill: its returns that stand. */
    const { rows: returns } = d.kind === "bill" ? await client.query(
      `select id::text, number, to_char(business_date, 'YYYY-MM-DD') as day, total::float8, credit_note_no as "creditNoteNo"
         from stock_documents where against_id = $1 and kind = 'return' and cancelled_at is null order by created_at`, [id])
      : { rows: [] };
    /* A note's lines: one per movement, a move's two halves as one line. */
    const noteLines: { item: string; unit: string; quantity: number; from: string; to: string | null }[] = [];
    const byTransfer = new Map<string, { item: string; unit: string; quantity: number; from: string; to: string | null }>();
    for (const m of moves) {
      /* A preparation's output is its "Made", not a line. */
      if (d.kind === "prep" && !m.transfer && Number(m.quantity) > 0) continue;
      if (m.transfer) {
        const line = byTransfer.get(m.transfer) ?? { item: m.item, unit: m.unit, quantity: 0, from: "", to: null };
        if (Number(m.quantity) < 0) { line.from = m.store; line.quantity = -Number(m.quantity); } else line.to = m.store;
        if (!byTransfer.has(m.transfer)) { byTransfer.set(m.transfer, line); noteLines.push(line); }
      } else {
        noteLines.push({ item: m.item, unit: m.unit, quantity: Math.abs(Number(m.quantity)), from: m.store, to: null });
      }
    }
    const { against_id: againstId, ...head } = d;
    return {
      ok: true as const, ...head, againstId,
      lines: d.kind === "ask"
        ? lines.map((l) => ({ ...l, issued: issued[l.itemId as string] ?? 0,
            pending: Math.max(0, Math.round(((l.quantity as number) - (issued[l.itemId as string] ?? 0)) * 1000) / 1000) }))
        : lines,
      moves: noteLines, notes, returns,
      mayUndo: d.kind !== "ask" && d.cancelled === null && await mayStock(client, hotelId, "edit"),
    };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body, body.ok ? 200 : 409);
});

/** What the notes made for an ask have issued of each item, that stand. */
async function issuedFor(client: Client, askId: string): Promise<Record<string, number>> {
  const { rows } = await client.query<{ item: string; n: string }>(
    `select m.item_id::text as item, sum(-m.quantity)::text as n
       from stock_documents d join stock_movements m on m.document_id = d.id
      where d.against_id = $1 and d.kind in ('issue', 'transfer') and d.cancelled_at is null
        and m.quantity < 0 and not m.empty and ${LIVE_MOVES}
      group by m.item_id`, [askId]);
  return Object.fromEntries(rows.map((r) => [r.item, Number(r.n)]));
}

/* ── An issue, move or waste note (FLOWS-20 item 17) ───────────────── */

type LineIn = { itemId?: string; quantity?: number };

/** A note's or an ask's lines, checked before anything is asked of the
    database: the refusal in a sentence, or null. */
function linesProblem(lines: LineIn[]): string | null {
  if (lines.length === 0) return "Add at least one item.";
  if (lines.length > 200) return "A note holds 200 lines at most. Make a second one.";
  for (const l of lines) {
    if (!l.itemId || !UUID.test(l.itemId)) return "Pick the item on every line.";
    if (!isQuantity(l.quantity)) return "Every line needs how many: more than zero, at most three decimals.";
  }
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) return "An item is on two lines. Put it on one.";
  return null;
}

documents.post("/:code/stores/notes", async (c) => {
  type Body = { kind?: string; storeId?: string; toStoreId?: string; outletId?: string | null;
                department?: string | null; note?: string | null; askId?: string | null; lines?: LineIn[];
                /** A preparation (326): what it made, and how many. */
                madeItemId?: string; madeQuantity?: number };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const kind = input.kind as NoteKind;
  if (!NOTE_KINDS.includes(kind)) return c.json(refuse("Is it an issue, a move, a waste note or a preparation?"), 409);
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const wrong = linesProblem(lines);
  if (wrong) return c.json(refuse(wrong), 409);
  if (!input.storeId) return c.json(refuse(kind === "transfer" ? "Move from which store?" : "From which store?"), 409);
  if (kind === "transfer" && !input.toStoreId) return c.json(refuse("Move to which store?"), 409);
  /* A PREPARATION (326): items go out, N of the prepared item come in. */
  if (kind === "prep") {
    if (!input.madeItemId || !UUID.test(input.madeItemId)) return c.json(refuse("What does it make? Pick the prepared item."), 409);
    if (!isQuantity(input.madeQuantity)) {
      return c.json(refuse("How many did it make? More than zero, at most three decimals."), 409);
    }
    if (!input.toStoreId) return c.json(refuse("Into which store does what it made go?"), 409);
    if (lines.some((l) => l.itemId === input.madeItemId)) return c.json(refuse("A preparation cannot use what it makes."), 409);
  }
  const department = input.department?.trim() || null;
  if (department && kind !== "issue") return c.json(refuse("A department is an issue's."), 409);
  if (department && department.length > 60) return c.json(refuse("A department is 60 letters at most."), 409);
  if (input.outletId && kind !== "issue") return c.json(refuse("Only an issue goes to an outlet."), 409);
  const note = input.note?.trim() || null;
  if (note && note.length > 300) return c.json(refuse("A note is 300 letters at most."), 409);
  if (input.askId && (!UUID.test(input.askId) || kind === "waste" || kind === "prep")) return c.json(refuse("No such ask here."), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await mayStock(client, hotelId, "create"))) return forbid(STOCK_REFUSED.create);
    const from = await storeAt(client, hotelId, input.storeId);
    if (!from) return refuse("That is not a store at this property.");
    let to: Awaited<ReturnType<typeof storeAt>> = null;
    if (kind === "transfer") {
      to = await storeAt(client, hotelId, input.toStoreId);
      if (!to) return refuse("That is not a store at this property.");
      if (to.id === from.id) return refuse("It is already there. Pick another store to move it to.");
      if (!to.is_active) return refuse(`${to.name} is switched off. Move it to another store, or switch it on in Places and suppliers.`);
    }
    let made: { name: string; unit: string } | null = null;
    if (kind === "prep") {
      to = await storeAt(client, hotelId, input.toStoreId);
      if (!to) return refuse("That is not a store at this property.");
      if (!to.is_active) return refuse(`${to.name} is switched off. Put it into another store, or switch it on in Places and suppliers.`);
      const { rows: [m] } = await client.query<{ name: string; unit: string }>(
        "select name, unit from stock_items where id = $1 and hotel_id = $2 and is_active", [input.madeItemId, hotelId]);
      if (!m) return refuse("The prepared item is not one of this store's items. Add it to the Store first.");
      made = m;
    }

    /* AN ASK BEING ISSUED (item 16): its store, its lines, what is still pending. */
    if (input.askId) {
      const { rows: [ask] } = await client.query<{ store_id: string; to_store_id: string | null; department: string | null;
        number: string; cancelled: boolean }>(
        `select store_id::text, to_store_id::text, department, number, cancelled_at is not null as cancelled
           from stock_documents where id = $1 and hotel_id = $2 and kind = 'ask'`, [input.askId, hotelId]);
      if (!ask) return refuse("No such ask here.");
      if (ask.cancelled) return refuse(`Ask ${ask.number} is closed.`);
      if (ask.store_id !== from.id) return refuse(`Ask ${ask.number} is to another store. Issue it from that one.`);
      if (ask.to_store_id ? kind !== "transfer" || to?.id !== ask.to_store_id : kind !== "issue") {
        return refuse(`Ask ${ask.number} is issued as ${ask.to_store_id ? "a move to the store that asked" : "an issue to the department"}.`);
      }
      const { rows: asked } = await client.query<{ item_id: string; quantity: string; name: string; unit: string }>(
        `select l.item_id::text, l.quantity::text, i.name, i.unit from stock_document_lines l
           join stock_items i on i.id = l.item_id where l.document_id = $1`, [input.askId]);
      const done = await issuedFor(client, input.askId);
      for (const l of lines) {
        const a = asked.find((x) => x.item_id === l.itemId);
        if (!a) return refuse(`That item is not on ask ${ask.number}.`);
        const pending = Number(a.quantity) - (done[a.item_id] ?? 0);
        if (l.quantity! > pending + 1e-9) {
          return refuse(`${a.name}: ${figure(Math.max(pending, 0))} ${a.unit} is still asked for, and this issues ${figure(l.quantity!)}.`);
        }
      }
    }

    /* AN ISSUE NAMES WHERE IT WENT (D22-20): an outlet, or "not an outlet". */
    if (input.outletId) {
      const { rows: o } = await client.query("select 1 from pos_outlets where id::text = $1 and hotel_id = $2",
        [input.outletId, hotelId]);
      if (!o[0]) return refuse("That is not an outlet at this property.");
    } else if (kind === "issue" && input.outletId === undefined) {
      const { rows: has } = await client.query("select 1 from pos_outlets where hotel_id = $1 and is_active limit 1", [hotelId]);
      if (has[0]) return refuse("Which outlet did it go to? Choose Not an outlet for housekeeping or a floor.");
    }

    /* Each line: this hotel's item, not a gas cylinder (its Issue asks the
       empties), and never more than the store holds. */
    const { rows: items } = await client.query<{ id: string; name: string; unit: string; cylinder: boolean }>(
      `select id::text, name, unit, app.counted_in_cylinders(unit) as cylinder from stock_items
        where hotel_id = $1 and id = any($2::uuid[])`, [hotelId, lines.map((l) => l.itemId)]);
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const l of lines) {
      const item = byId.get(l.itemId!);
      if (!item) return refuse("An item on the note is not in this store's list.");
      if (item.cylinder) return refuse(`${item.name} is counted in cylinders: issue it on its own, which asks for the empties.`);
      const held = await onHandIn(client, item.id, from.id);
      if (l.quantity! > held) {
        return refuse(`There ${held === 1 ? "is" : "are"} ${figure(held)} ${item.unit} of ${item.name} in ${from.name}, `
          + `and this would take out ${figure(l.quantity!)}. If the shelf says otherwise, correct the count first.`);
      }
    }

    /* A PREPARATION'S COST: what went in, at each item's running average now,
       divided by the yield. An input nobody priced: no cost, a dash, never zero. */
    let madeCost: number | null = null;
    if (kind === "prep") {
      const { rows: costs } = await client.query<{ id: string; cost: string | null }>(
        "select i::text as id, app.stock_unit_cost(i)::text as cost from unnest($1::uuid[]) i", [lines.map((l) => l.itemId)]);
      const cost = new Map(costs.map((r) => [r.id, r.cost === null ? null : Number(r.cost)]));
      const total = lines.reduce<number | null>((sum, l) => {
        const c = cost.get(l.itemId!) ?? null;
        return sum === null || c === null ? null : sum + l.quantity! * c;
      }, 0);
      madeCost = total === null ? null : Math.round((total / input.madeQuantity!) * 100) / 100;
    }

    /* ── Written: the document, then each line as its movement ── */
    const doc = await newDocument(client, hotelId, session.staffId, {
      kind, storeId: from.id, toStoreId: to?.id ?? null, outletId: input.outletId ?? null,
      department, note, againstId: input.askId ?? null,
      madeItemId: kind === "prep" ? input.madeItemId! : null, madeQuantity: kind === "prep" ? input.madeQuantity! : null,
    });
    await asDocument(client, doc.id, async () => {
      for (const l of lines) {
        if (kind === "transfer") {
          await client.query("select app.transfer_stock($1, $2, $3, $4, $5, $6)",
            [l.itemId, from.id, to!.id, l.quantity, session.staffId, note]);
        } else {
          await writeMovement(client, hotelId, session.staffId, {
            itemId: l.itemId!, storeId: from.id, kind: kind === "waste" ? "wastage" : "issue", signed: -l.quantity!,
            outletId: input.outletId ?? null, department: kind === "prep" ? "Preparation" : department, note,
            reference: doc.number,
          });
        }
      }
      if (kind === "prep") {
        await writeMovement(client, hotelId, session.staffId, {
          itemId: input.madeItemId!, storeId: to!.id, kind: "receipt", signed: input.madeQuantity!,
          unitCost: madeCost, reference: doc.number, note: note ?? `Made: ${made!.name}`,
        });
      }
    });
    return { ok: true as const, id: doc.id, number: doc.number };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

documents.post("/:code/stores/documents/:id/undo", async (c) => {
  const id = c.req.param("id");
  const input = await c.req.json<{ reason?: string }>().catch(() => ({}) as { reason?: string });
  const reason = input.reason?.trim() ?? "";
  if (!UUID.test(id)) return c.json(refuse("No such document here."), 409);
  if (!reason) return c.json(refuse("Say why it is undone."), 409);
  if (reason.length > 300) return c.json(refuse("A reason is 300 letters at most."), 409);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await mayStock(client, hotelId, "edit"))) return forbid(STOCK_REFUSED.edit);
    const { rows: [d] } = await client.query<{ kind: string; number: string; cancelled: boolean }>(
      `select kind, number, cancelled_at is not null as cancelled from stock_documents
        where id = $1 and hotel_id = $2`, [id, hotelId]);
    if (!d) return refuse("No such document here.");
    if (d.cancelled) return refuse(`${d.number} was already undone.`);
    if (!NOTE_KINDS.includes(d.kind as NoteKind) && d.kind !== "amenity") {
      return refuse(d.kind === "ask" ? "An ask is closed, not undone." : "A supplier bill and a return are undone on the bill.");
    }
    const problem = await undoProblem(client, id);
    if (problem) return refuse(problem);
    await undoMovements(client, session.staffId, id, reason);
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Asks (FLOWS-20 item 16) ───────────────────────────────────────── */

async function mayAsk(client: Client, hotelId: string): Promise<boolean> {
  const { rows } = await client.query<{ may: boolean }>("select app.may_ask_store($1) as may", [hotelId]);
  return rows[0]?.may === true;
}
const ASK_REFUSED = "Asking the store is a setting for this property, and your role is not on it. "
  + "The owner or an administrator can switch it on, on the Asks screen.";
/** Who switches who may ask: the owner and an administrator (116's SETTING_KEEPERS). */
const ASKER_KEEPERS: readonly string[] = ["owner", "admin"];

documents.get("/:code/stores/asks", async (c) => {
  const all = c.req.query("all") === "1";
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const asker = await mayAsk(client, hotelId);
    if (!(await mayStock(client, hotelId, "view")) && !asker) return forbid(STOCK_REFUSED.view);
    const { rows } = await client.query<{
      id: string; number: string; day: string; at: string; who: string | null; store_id: string; store: string;
      to_store: string | null; department: string | null; note: string | null; cancelled: boolean;
      cancel_reason: string | null; lines: { itemId: string; item: string; unit: string; quantity: number }[];
    }>(
      `select d.id::text, d.number, to_char(d.business_date, 'YYYY-MM-DD') as day,
              app.hotel_clock(d.hotel_id, d.created_at, 'DD Mon, HH24:MI') as at,
              app.colleague_name(d.created_by, d.hotel_id) as who, d.store_id::text, s.name as store,
              t.name as to_store, d.department, d.note, d.cancelled_at is not null as cancelled, d.cancel_reason,
              coalesce((select json_agg(json_build_object('itemId', l.item_id, 'item', i.name, 'unit', i.unit,
                                                          'quantity', l.quantity) order by l.line_no)
                          from stock_document_lines l join stock_items i on i.id = l.item_id
                         where l.document_id = d.id), '[]') as lines
         from stock_documents d join locations s on s.id = d.store_id left join locations t on t.id = d.to_store_id
        where d.hotel_id = $1 and d.kind = 'ask' and ($2 or d.cancelled_at is null)
          and ($2 or d.business_date >= current_date - 120)
        order by d.created_at desc limit 300`, [hotelId, all]);
    const asks = [];
    for (const a of rows) {
      const done = await issuedFor(client, a.id);
      const lines = a.lines.map((l) => {
        const issued = done[l.itemId] ?? 0;
        return { ...l, quantity: Number(l.quantity), issued,
                 pending: Math.max(0, Math.round((Number(l.quantity) - issued) * 1000) / 1000) };
      });
      const pending = lines.some((l) => l.pending > 0);
      /* Pending: not closed, and something still to issue. */
      if (!all && !pending) continue;
      asks.push({ id: a.id, number: a.number, day: a.day, at: a.at, who: a.who, storeId: a.store_id, store: a.store,
        toStore: a.to_store, department: a.department, note: a.note, lines,
        state: a.cancelled ? "closed" as const : pending ? "pending" as const : "issued" as const,
        closeReason: a.cancel_reason });
    }
    return { asks, mayAsk: asker, mayIssue: await mayStock(client, hotelId, "create"),
             mayClose: await mayStock(client, hotelId, "edit") };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body);
});

documents.post("/:code/stores/asks", async (c) => {
  type Body = { storeId?: string; fromStoreId?: string | null; department?: string | null; note?: string | null;
                lines?: LineIn[] };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const wrong = linesProblem(lines);
  if (wrong) return c.json(refuse(wrong), 409);
  if (!input.storeId) return c.json(refuse("Which store is asked?"), 409);
  const department = input.department?.trim() || null;
  if (!input.fromStoreId === !department) {
    return c.json(refuse("Who is asking: a store, or a department? One of the two."), 409);
  }
  if (department && department.length > 60) return c.json(refuse("A department is 60 letters at most."), 409);
  const note = input.note?.trim() || null;
  if (note && note.length > 300) return c.json(refuse("A note is 300 letters at most."), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await mayAsk(client, hotelId))) return forbid(ASK_REFUSED);
    const store = await storeAt(client, hotelId, input.storeId);
    if (!store) return refuse("That is not a store at this property.");
    if (!store.is_active) return refuse(`${store.name} is switched off. Ask another store.`);
    let from: Awaited<ReturnType<typeof storeAt>> = null;
    if (input.fromStoreId) {
      from = await storeAt(client, hotelId, input.fromStoreId);
      if (!from) return refuse("That is not a store at this property.");
      if (from.id === store.id) return refuse("A store does not ask itself. Pick the store that is asking.");
      if (!from.is_active) return refuse(`${from.name} is switched off.`);
    }
    const { rows: items } = await client.query<{ id: string }>(
      "select id::text from stock_items where hotel_id = $1 and id = any($2::uuid[])", [hotelId, lines.map((l) => l.itemId)]);
    if (items.length !== lines.length) return refuse("An item asked for is not in this store's list.");

    const doc = await newDocument(client, hotelId, session.staffId, {
      kind: "ask", storeId: store.id, toStoreId: from?.id ?? null, department, note,
    });
    for (const [n, l] of lines.entries()) {
      await client.query(
        `insert into stock_document_lines (hotel_id, document_id, line_no, item_id, quantity)
         values ($1, $2, $3, $4, $5)`, [hotelId, doc.id, n + 1, l.itemId, l.quantity]);
    }
    return { ok: true as const, id: doc.id, number: doc.number };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

documents.post("/:code/stores/asks/:id/close", async (c) => {
  const id = c.req.param("id");
  const input = await c.req.json<{ reason?: string }>().catch(() => ({}) as { reason?: string });
  const reason = input.reason?.trim() ?? "";
  if (!UUID.test(id)) return c.json(refuse("No such ask here."), 409);
  if (!reason) return c.json(refuse("Say why it is closed: what is left will not be issued."), 409);
  if (reason.length > 300) return c.json(refuse("A reason is 300 letters at most."), 409);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [ask] } = await client.query<{ number: string; cancelled: boolean; mine: boolean }>(
      `select number, cancelled_at is not null as cancelled, created_by = $3 as mine from stock_documents
        where id = $1 and hotel_id = $2 and kind = 'ask'`, [id, hotelId, session.staffId]);
    /* The one who asked may close their own; the store's keepers any. */
    if (!(ask?.mine) && !(await mayStock(client, hotelId, "edit"))) {
      return forbid("Closing an ask is for whoever asked, or the owner, an administrator, the general manager, "
        + "the hotel manager or the Inventory Manager.");
    }
    if (!ask) return refuse("No such ask here.");
    if (ask.cancelled) return refuse(`Ask ${ask.number} is already closed.`);
    await client.query(
      "update stock_documents set cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 where id = $1",
      [id, session.staffId, reason]);
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

/* WHO MAY ASK (320): every role a person can be given, on or off, and
   whether that is the default. Shown to whoever sees the Store; switched
   by the owner or an administrator. */
documents.get("/:code/stores/askers", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await mayStock(client, hotelId, "view")) && !(await mayAsk(client, hotelId))) return forbid(STOCK_REFUSED.view);
    const { rows } = await client.query<{ role: string; may: boolean; set: boolean }>(
      `select r.role, coalesce(a.may_ask, app.store_asker_default(r.role)) as may, a.role is not null as set
         from unnest(app.assignable_roles()) as r(role)
         left join store_askers a on a.hotel_id = $1 and a.role = r.role`, [hotelId]);
    return { roles: rows.map((r) => ({ role: r.role, may: r.may })),
             mayChange: await holdsRoleAt(client, hotelId, ASKER_KEEPERS) };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body);
});

documents.put("/:code/stores/askers/:role", async (c) => {
  const role = c.req.param("role");
  const input = await c.req.json<{ may?: boolean }>().catch(() => ({}) as { may?: boolean });
  if (!(ROLES as readonly string[]).includes(role)) return c.json(refuse("That is not a role here."), 409);
  if (typeof input.may !== "boolean") return c.json(refuse("On or off?"), 409);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await holdsRoleAt(client, hotelId, ASKER_KEEPERS))) {
      return forbid("Changing who may ask the store is for the owner or an administrator.");
    }
    const { rows: ok } = await client.query("select 1 where $1 = any(app.assignable_roles())", [role]);
    if (!ok.length) return refuse("That role cannot be given to anybody.");
    await client.query(
      `insert into store_askers (hotel_id, role, may_ask, changed_by) values ($1, $2, $3, $4)
       on conflict (hotel_id, role) do update set may_ask = excluded.may_ask, changed_by = excluded.changed_by,
         changed_at = now()`, [hotelId, role, input.may, session.staffId]);
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});
