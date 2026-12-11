import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import {
  asDocument, mayDeliverInto, newDocument, receiveIntoStore, returnFromStore, undoMovements, undoProblem,
} from "../stores/index.ts";
import { PURCHASING_REFUSED, VIEW_ROLES, hasRoleAt } from "./purchasingGrants.ts";
import { creditProblem, hotelToday, isDate } from "./supplierDues.ts";

/* ══════════════════════════════════════════════════════════════════
   THE SUPPLIER BILL AS ONE DOCUMENT (release 43, lane STORE; FLOWS-20
   items 14, 19, 20; the master's decisions 1, 4 and 7, the owner's "go
   with your recommendations")

   A supplier's whole bill on one screen: the supplier (from the list), the
   bill's number and date, a purchase order if there is one, cash or credit.
   Many lines: item, quantity, free quantity, rate, discount, GST % and HSN
   (the item's, as the bill prints it), and the store each line goes to.
   Expense lines for what is not stock. Freight and packing, round-off and
   TDS. The lines, the freight, the packing and the round-off must make the
   total PRINTED on the bill, to the paisa, before it is saved.

   Saving writes a stock document (319) and, line by line, the receipt the
   Store already records (receiveIntoStore), linked to it; freight and
   packing are spread into the stock lines' cost by value (FLOWS-20 Q33). A
   credit bill goes into Supplier dues (D27-370) at what will be paid: the
   total less the TDS deducted. Never edited: an undo reverses it whole.

   A RETURN TO THE SUPPLIER is made against the bill: quantities up to what
   came and is not yet returned, GST taken back in proportion, the
   supplier's credit note number recorded, and Supplier dues lowered by a
   credit note.

   THE PURCHASE REGISTER: bill by bill, with GST by rate, for the CA.

   GET  /:code/purchasing/bill-form          suppliers, open orders     VIEW_ROLES
   POST /:code/purchasing/bills              a bill                     the Store's `create` (receiving)
   POST /:code/purchasing/bills/:id/return   a return                   the Store's `create`
   POST /:code/purchasing/documents/:id/undo a bill or a return undone  the Store's `edit`
   GET  /:code/purchasing/register           the purchase register      VIEW_ROLES

   All money is worked in paise. Every refusal comes before the first
   write (MEMORY 243).
   ══════════════════════════════════════════════════════════════════ */

export const supplierBills = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const forbid = (reason: string) => ({ forbidden: reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const inr = (p: number) =>
  `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Rupees as typed to paise, or null when it is not money (two decimals at most). */
export const toPaise = (v: unknown, allowNegative = false): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) >= 1e10) return null;
  if (!allowNegative && v < 0) return null;
  const p = Math.round(v * 100);
  return Math.abs(p - v * 100) < 1e-6 ? p : null;
};
const isQuantity = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e9 && Math.abs(Math.round(v * 1000) - v * 1000) < 1e-6;
const isGstRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>("select id::text from hotels where code = $1", [code.toUpperCase()]);
  return rows[0]?.id ?? null;
}

/* ── A bill's figures, worked out (exported for its test) ───────────── */

export type StockLineIn = {
  itemId?: string; storeId?: string; quantity?: number; freeQuantity?: number | null;
  rate?: number | null; discount?: number | null; gstRate?: number | null; expiresOn?: string | null;
};
export type ExpenseLineIn = { description?: string; amount?: number | null; gstRate?: number | null };
export type BillIn = {
  supplierId?: string; billNo?: string; billDate?: string; payment?: string; dueOn?: string | null;
  purchaseRequestId?: string | null; gstClaimable?: boolean;
  lines?: StockLineIn[]; expenses?: ExpenseLineIn[];
  freight?: number | null; packing?: number | null; roundOff?: number | null; tds?: number | null;
  total?: number; note?: string | null;
};

export interface Worked {
  stock: { taxable: number; gst: number; spread: number }[];
  expenses: { taxable: number; gst: number }[];
  /** Paise. */
  made: number; total: number; tds: number; payable: number; freight: number; packing: number; roundOff: number;
}

/** The bill's figures in paise, or the refusal in a sentence. A line's taxable
    value is quantity × rate less its discount; its GST that at the line's
    rate, rounded to the paisa; freight and packing are spread over the stock
    lines by taxable value, the last line taking what rounding leaves. */
export function workBill(b: BillIn): Worked | string {
  const lines = Array.isArray(b.lines) ? b.lines : [];
  const expenses = Array.isArray(b.expenses) ? b.expenses : [];
  if (lines.length === 0) return "Add at least one item from the bill.";
  if (lines.length + expenses.length > 200) return "A bill holds 200 lines at most.";
  const stock: Worked["stock"] = [];
  for (const [n, l] of lines.entries()) {
    const at = `Line ${n + 1}`;
    if (!l.itemId || !UUID.test(l.itemId)) return `${at}: pick the item.`;
    if (!l.storeId || !UUID.test(l.storeId)) return `${at}: which store does it go to?`;
    if (!isQuantity(l.quantity)) return `${at}: how many came? More than zero, at most three decimals.`;
    const free = l.freeQuantity ?? 0;
    if (free !== 0 && !isQuantity(free)) return `${at}: free quantity is zero or more, at most three decimals.`;
    /* NO DEFAULT PRICES: a blank rate is refused, and so is 0 - free goods go in Free. */
    if (l.rate === null || l.rate === undefined) return `${at}: type the rate as printed on the bill.`;
    const rate = toPaise(l.rate);
    if (rate === null) return `${at}: a rate is rupees and paise, zero or more.`;
    if (rate === 0) return `${at}: a rate of 0 is not a price. Put free goods in Free, beside a priced quantity.`;
    const discount = toPaise(l.discount ?? 0);
    if (discount === null) return `${at}: a discount is rupees and paise, zero or more.`;
    const gross = Math.round(l.quantity * rate);
    if (discount > gross) return `${at}: the discount is more than the line.`;
    if (!isGstRate(l.gstRate)) return `${at}: the GST % as printed, 0 if none.`;
    if (l.expiresOn && !isDate(l.expiresOn)) return `${at}: a use-by is a date.`;
    const taxable = gross - discount;
    stock.push({ taxable, gst: Math.round((taxable * l.gstRate) / 100), spread: 0 });
  }
  const worked: Worked["expenses"] = [];
  for (const [n, e] of expenses.entries()) {
    const at = `Expense ${n + 1}`;
    const what = e.description?.trim() ?? "";
    if (!what) return `${at}: say what it is for.`;
    if (what.length > 120) return `${at}: 120 letters at most.`;
    const amount = toPaise(e.amount);
    if (amount === null || amount === 0) return `${at}: the amount before GST, more than zero.`;
    if (!isGstRate(e.gstRate)) return `${at}: the GST % as printed, 0 if none.`;
    worked.push({ taxable: amount, gst: Math.round((amount * e.gstRate) / 100) });
  }
  const freight = toPaise(b.freight ?? 0);
  const packing = toPaise(b.packing ?? 0);
  const roundOff = toPaise(b.roundOff ?? 0, true);
  const tds = toPaise(b.tds ?? 0);
  if (freight === null || packing === null) return "Freight and packing are rupees and paise, zero or more.";
  if (roundOff === null || Math.abs(roundOff) >= 10000) return "Round-off is rupees and paise, less than ₹100 either way.";
  if (tds === null) return "TDS is rupees and paise, zero or more.";
  const total = toPaise(b.total);
  if (total === null || total === 0) return "Type the bill's total, as printed on it.";

  /* Freight and packing into the stock lines' cost, by value. */
  const charges = freight + packing;
  const base = stock.reduce((s, l) => s + l.taxable, 0);
  let given = 0;
  stock.forEach((l, i) => {
    l.spread = i === stock.length - 1 ? charges - given
      : base === 0 ? 0 : Math.round((charges * l.taxable) / base);
    given += l.spread;
  });
  const made = stock.reduce((s, l) => s + l.taxable + l.gst, 0) + worked.reduce((s, e) => s + e.taxable + e.gst, 0)
    + charges + roundOff;
  if (made !== total) {
    return `The lines, freight, packing and round-off make ${inr(made)}; the bill says ${inr(total)}. `
      + "Check the quantities, rates, discounts and GST against the bill.";
  }
  if (tds >= total) return "The TDS is more than the bill.";
  return { stock, expenses: worked, made, total, tds, payable: total - tds, freight, packing, roundOff };
}

/* ── The form's lists ───────────────────────────────────────────────── */

supplierBills.get("/:code/purchasing/bill-form", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await hasRoleAt(client, hotelId, VIEW_ROLES))) return forbid(PURCHASING_REFUSED.view);
    const { rows: suppliers } = await client.query(
      "select id::text, name, gstin from suppliers where hotel_id = $1 and is_active order by name", [hotelId]);
    /* Orders sent and not yet received: a bill may name one. */
    const { rows: orders } = await client.query(
      `select r.id::text, r.reference, r.supplier_id::text as "supplierId" from purchase_requests r
        where r.hotel_id = $1 and r.status = 'ordered'
          and not exists (select 1 from stock_documents d where d.purchase_request_id = r.id and d.cancelled_at is null)
        order by r.reference`, [hotelId]);
    return { suppliers, orders, today: await hotelToday(client, hotelId) };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body);
});

/* ── A supplier bill ────────────────────────────────────────────────── */

supplierBills.post("/:code/purchasing/bills", async (c) => {
  const input = await c.req.json<BillIn>().catch(() => ({}) as BillIn);
  const supplierId = input.supplierId ?? "";
  const billNo = input.billNo?.trim() ?? "";
  if (!UUID.test(supplierId)) return c.json(refuse("Who is the bill from? Pick the supplier."), 409);
  if (!billNo) return c.json(refuse("Type the bill's number, as printed on it."), 409);
  if (billNo.length > 60) return c.json(refuse("A bill number is at most 60 characters."), 409);
  if (!isDate(input.billDate)) return c.json(refuse("Pick the bill's date."), 409);
  if (input.payment !== "cash" && input.payment !== "credit") return c.json(refuse("Cash or credit?"), 409);
  if (typeof input.gstClaimable !== "boolean") return c.json(refuse("Can this bill's GST be claimed? Yes or no."), 409);
  if (input.purchaseRequestId && !UUID.test(input.purchaseRequestId)) return c.json(refuse("No such order here."), 409);
  const note = input.note?.trim() || null;
  if (note && note.length > 300) return c.json(refuse("A note is 300 letters at most."), 409);
  const w = workBill(input);
  if (typeof w === "string") return c.json(refuse(w), 409);
  const lines = input.lines!;
  if (new Set(lines.map((l) => `${l.itemId}|${l.storeId}`)).size !== lines.length) {
    return c.json(refuse("An item going to the same store is on two lines. Put it on one."), 409);
  }
  const credit = input.payment === "credit"
    ? { billNo, billDate: input.billDate!, amount: w.payable / 100, ...(input.dueOn ? { dueOn: input.dueOn } : {}) } : null;
  const creditWrong = credit && creditProblem(credit);
  if (creditWrong) return c.json(refuse(creditWrong), 409);
  if (!credit && input.dueOn) return c.json(refuse("A cash bill has no due date."), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* WHO: whoever may receive into each store - the Store's own rule, asked
       once per store before the first write (mayDeliverInto). */
    for (const storeId of new Set(lines.map((l) => l.storeId!))) {
      const refusal = await mayDeliverInto(client, hotelId, storeId);
      if (refusal) return refusal.startsWith("Receiving") ? forbid(refusal) : refuse(refusal);
    }
    const { rows: [sup] } = await client.query<{ name: string }>(
      "select name from suppliers where hotel_id = $1 and id = $2 and is_active", [hotelId, supplierId]);
    if (!sup) return refuse("That supplier is not on this hotel's list. Pick one, or add it in Places and suppliers.");
    if (input.billDate! > await hotelToday(client, hotelId)) return refuse("A bill is not dated in the future.");
    const { rows: twice } = await client.query<{ number: string }>(
      `select number from stock_documents where hotel_id = $1 and kind = 'bill' and supplier_id = $2
          and lower(bill_no) = lower($3) and cancelled_at is null`, [hotelId, supplierId, billNo]);
    if (twice[0]) return refuse(`Bill ${billNo} from ${sup.name} is already recorded, as ${twice[0].number}.`);
    if (input.purchaseRequestId) {
      const { rows: [order] } = await client.query<{ status: string; reference: string; supplier_id: string | null }>(
        "select status, reference, supplier_id::text from purchase_requests where id = $1 and hotel_id = $2",
        [input.purchaseRequestId, hotelId]);
      if (!order) return refuse("No such order here.");
      if (order.status !== "ordered") return refuse(`Order ${order.reference} is not waiting for a delivery.`);
      if (order.supplier_id && order.supplier_id !== supplierId) return refuse(`Order ${order.reference} is to another supplier.`);
      const { rows: other } = await client.query<{ number: string }>(
        "select number from stock_documents where purchase_request_id = $1 and cancelled_at is null", [input.purchaseRequestId]);
      if (other[0]) return refuse(`Order ${order.reference} already came on bill ${other[0].number}.`);
    }
    const { rows: items } = await client.query<{ id: string; name: string; hsn: string | null }>(
      "select id::text, name, hsn from stock_items where hotel_id = $1 and id = any($2::uuid[])",
      [hotelId, lines.map((l) => l.itemId)]);
    const byId = new Map(items.map((i) => [i.id, i]));
    if (lines.some((l) => !byId.has(l.itemId!))) return refuse("An item on the bill is not in this store's list.");

    /* ── Written: the document, each line as its receipt, then the credit ── */
    const doc = await newDocument(client, hotelId, session.staffId, {
      kind: "bill", supplierId, supplier: sup.name, billNo, billDate: input.billDate!, payment: input.payment as "cash" | "credit",
      dueOn: credit ? input.dueOn ?? null : null, purchaseRequestId: input.purchaseRequestId ?? null,
      freight: w.freight / 100, packing: w.packing / 100, roundOff: w.roundOff / 100, tds: w.tds / 100,
      total: w.total / 100, gstClaimable: input.gstClaimable!, note,
    });
    let lineNo = 0;
    await asDocument(client, doc.id, async () => {
      for (const [n, l] of lines.entries()) {
        const f = w.stock[n]!;
        const qty = l.quantity! + (l.freeQuantity ?? 0);
        /* The cost per unit on the shelf: what was paid before GST, with its
           share of freight and packing, over everything that came, free too. */
        const got = await receiveIntoStore(client, hotelId, session.staffId, {
          itemId: l.itemId!, storeId: l.storeId!, quantity: qty,
          unitCost: Math.round((f.taxable + f.spread) / qty) / 100,
          supplier: sup.name, reference: `Bill ${billNo}`,
          gstRate: l.gstRate!, gstAmount: f.gst / 100, gstClaimable: input.gstClaimable!,
          expiresOn: l.expiresOn || null,
        });
        if (!got.ok) throw new Error(got.reason);
        await client.query(
          `insert into stock_document_lines
             (hotel_id, document_id, line_no, item_id, store_id, quantity, free_quantity, rate, discount, gst_rate,
              hsn, taxable, gst, movement_id)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [hotelId, doc.id, ++lineNo, l.itemId, l.storeId, l.quantity, l.freeQuantity ?? 0, l.rate, l.discount ?? 0,
           l.gstRate, byId.get(l.itemId!)!.hsn, f.taxable / 100, f.gst / 100, got.id]);
      }
    });
    for (const [n, e] of (input.expenses ?? []).entries()) {
      const f = w.expenses[n]!;
      await client.query(
        `insert into stock_document_lines (hotel_id, document_id, line_no, description, rate, gst_rate, taxable, gst)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [hotelId, doc.id, ++lineNo, e.description!.trim(), f.taxable / 100, e.gstRate, f.taxable / 100, f.gst / 100]);
    }
    if (credit) {
      await client.query(
        `insert into supplier_bills (hotel_id, stock_document_id, supplier, supplier_id, bill_no, bill_date, amount,
                                     due_on, recorded_by)
         values ($1, $2, $3, $4, $5, $6::date, $7, $8::date, $9)`,
        [hotelId, doc.id, sup.name, supplierId, billNo, input.billDate, w.payable / 100, input.dueOn, session.staffId]);
    }
    return { ok: true as const, id: doc.id, number: doc.number };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (typeof result === "object" && "forbidden" in result) return c.json(refuse(result.forbidden), 403);
  if (typeof result === "string") return c.json(refuse(result), 409);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── A return to the supplier, against the bill (FLOWS-20 item 19) ──── */

supplierBills.post("/:code/purchasing/bills/:id/return", async (c) => {
  type Body = { creditNoteNo?: string; creditNoteDate?: string; note?: string | null;
                lines?: { lineId?: string; quantity?: number }[] };
  const billId = c.req.param("id");
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  if (!UUID.test(billId)) return c.json(refuse("No such bill here."), 409);
  const noteNo = input.creditNoteNo?.trim() ?? "";
  if (!noteNo) return c.json(refuse("Type the supplier's credit note number."), 409);
  if (noteNo.length > 60) return c.json(refuse("A credit note number is at most 60 characters."), 409);
  if (!isDate(input.creditNoteDate)) return c.json(refuse("Pick the credit note's date."), 409);
  const lines = (Array.isArray(input.lines) ? input.lines : []).filter((l) => l.quantity !== 0);
  if (lines.length === 0) return c.json(refuse("How many of what go back? Type a quantity on a line."), 409);
  for (const l of lines) {
    if (!l.lineId || !UUID.test(l.lineId)) return c.json(refuse("Which line of the bill?"), 409);
    if (!isQuantity(l.quantity)) return c.json(refuse("A quantity going back is more than zero, at most three decimals."), 409);
  }
  if (new Set(lines.map((l) => l.lineId)).size !== lines.length) return c.json(refuse("A line is there twice."), 409);
  const note = input.note?.trim() || null;
  if (note && note.length > 300) return c.json(refuse("A note is 300 letters at most."), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [bill] } = await client.query<{ number: string; supplier_id: string; supplier: string;
      bill_date: string; cancelled: boolean; credit_id: string | null; owed: string | null }>(
      `select d.number, d.supplier_id::text, d.supplier, to_char(d.bill_date, 'YYYY-MM-DD') as bill_date,
              d.cancelled_at is not null as cancelled, sb.id::text as credit_id, app.supplier_bill_owed(sb.id)::text as owed
         from stock_documents d
         left join supplier_bills sb on sb.stock_document_id = d.id
               and not exists (select 1 from supplier_reversals x where x.bill_id = sb.id)
        where d.id = $1 and d.hotel_id = $2 and d.kind = 'bill'`, [billId, hotelId]);
    if (!bill) return refuse("No such bill here.");
    const { rows: billLines } = await client.query<{
      id: string; item_id: string; name: string; unit: string; store_id: string; quantity: string; free: string;
      rate: string; gst_rate: string; hsn: string | null; taxable: string; gst: string; returned: string;
    }>(
      `select l.id::text, l.item_id::text, i.name, i.unit, l.store_id::text, l.quantity::text, l.free_quantity::text as free,
              l.rate::text, l.gst_rate::text, l.hsn, l.taxable::text, l.gst::text,
              coalesce((select sum(x.quantity) from stock_document_lines x join stock_documents xd on xd.id = x.document_id
                         where x.against_line_id = l.id and xd.cancelled_at is null), 0)::text as returned
         from stock_document_lines l join stock_items i on i.id = l.item_id
        where l.document_id = $1`, [billId]);
    /* WHO: whoever may receive into the line's store may send it back. */
    for (const storeId of new Set(billLines.filter((b) => lines.some((l) => l.lineId === b.id)).map((b) => b.store_id))) {
      const refusal = await mayDeliverInto(client, hotelId, storeId);
      if (refusal?.startsWith("Receiving")) return forbid(refusal);
    }
    if (bill.cancelled) return refuse(`Bill ${bill.number} was undone; nothing goes back against it.`);
    if (input.creditNoteDate! < bill.bill_date) return refuse("A credit note is not dated before the bill.");
    if (input.creditNoteDate! > await hotelToday(client, hotelId)) return refuse("A credit note is not dated in the future.");

    /* Up to what came and is not yet returned, and what the store still holds.
       GST and value back in proportion to what came, free goods included. */
    let total = 0;
    const out: { line: (typeof billLines)[number]; qty: number; taxable: number; gst: number }[] = [];
    for (const l of lines) {
      const b = billLines.find((x) => x.id === l.lineId);
      if (!b) return refuse("That line is not on this bill.");
      const came = Number(b.quantity) + Number(b.free);
      const left = Math.round((came - Number(b.returned)) * 1000) / 1000;
      if (l.quantity! > left) return refuse(`${b.name}: ${left} ${b.unit} came and is not yet returned; this sends back ${l.quantity}.`);
      const { rows: [h] } = await client.query<{ n: string; store: string }>(
        "select app.stock_on_hand($1, $2)::text as n, (select name from locations where id = $2) as store",
        [b.item_id, b.store_id]);
      if (l.quantity! > Number(h!.n)) return refuse(`${h!.store} holds ${Number(h!.n)} ${b.unit} of ${b.name}; this sends back ${l.quantity}.`);
      const share = l.quantity! / came;
      const taxable = Math.round(Number(b.taxable) * 100 * share);
      const gst = Math.round(Number(b.gst) * 100 * share);
      total += taxable + gst;
      out.push({ line: b, qty: l.quantity!, taxable, gst });
    }
    /* Supplier dues: against the bill while it is owed enough, else against the supplier. */
    const againstBill = bill.credit_id && Number(bill.owed) * 100 >= total ? bill.credit_id : null;

    const doc = await newDocument(client, hotelId, session.staffId, {
      kind: "return", supplierId: bill.supplier_id, supplier: bill.supplier, againstId: billId, total: total / 100,
      creditNoteNo: noteNo, creditNoteDate: input.creditNoteDate!, note,
    });
    await asDocument(client, doc.id, async () => {
      for (const [n, o] of out.entries()) {
        const got = await returnFromStore(client, hotelId, session.staffId, {
          itemId: o.line.item_id, storeId: o.line.store_id, quantity: o.qty, supplier: bill.supplier,
          reference: `Credit note ${noteNo}`,
        });
        if (!got.ok) throw new Error(got.reason);
        await client.query(
          `insert into stock_document_lines (hotel_id, document_id, line_no, item_id, store_id, quantity, rate, gst_rate,
                                             hsn, taxable, gst, movement_id, against_line_id)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [hotelId, doc.id, n + 1, o.line.item_id, o.line.store_id, o.qty, o.line.rate, o.line.gst_rate, o.line.hsn,
           o.taxable / 100, o.gst / 100, got.id, o.line.id]);
      }
    });
    if (total > 0) {
      await client.query(
        `insert into supplier_credit_notes (hotel_id, supplier_id, bill_id, issued_by, note_no, note_date, amount, reason,
                                            recorded_by, stock_document_id)
         values ($1, $2, $3, 'supplier', $4, $5::date, $6, $7, $8, $9)`,
        [hotelId, bill.supplier_id, againstBill, noteNo, input.creditNoteDate, total / 100,
         `Goods returned against bill ${bill.number} (${doc.number})`, session.staffId, doc.id]);
    }
    return { ok: true as const, id: doc.id, number: doc.number, total: total / 100 };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── A bill or a return, undone whole ───────────────────────────────── */

const UNDO_REFUSED = "Undoing a supplier bill or a return is for the owner, an administrator, the general manager, "
  + "the hotel manager or the Inventory Manager. Ask one of them.";

supplierBills.post("/:code/purchasing/documents/:id/undo", async (c) => {
  const id = c.req.param("id");
  const input = await c.req.json<{ reason?: string }>().catch(() => ({}) as { reason?: string });
  const reason = input.reason?.trim() ?? "";
  if (!UUID.test(id)) return c.json(refuse("No such bill here."), 409);
  if (!reason) return c.json(refuse("Say why it is undone."), 409);
  if (reason.length > 200) return c.json(refuse("A reason is at most 200 characters."), 409);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* The Store's `edit`, as any undo of stock is (stockGrants.ts). */
    if (!(await hasRoleAt(client, hotelId, ["owner", "admin", "gm", "hotel_manager", "stores"]))) return forbid(UNDO_REFUSED);
    const { rows: [d] } = await client.query<{ kind: string; number: string; cancelled: boolean }>(
      `select kind, number, cancelled_at is not null as cancelled from stock_documents
        where id = $1 and hotel_id = $2 and kind in ('bill', 'return')`, [id, hotelId]);
    if (!d) return refuse("No such bill here.");
    if (d.cancelled) return refuse(`${d.number} was already undone.`);
    let creditId: string | null = null;
    if (d.kind === "bill") {
      const { rows: returns } = await client.query<{ number: string }>(
        "select number from stock_documents where against_id = $1 and kind = 'return' and cancelled_at is null", [id]);
      if (returns[0]) return refuse(`Undo its return ${returns[0].number} first.`);
      const { rows: [sb] } = await client.query<{ id: string; standing: boolean }>(
        `select sb.id::text, exists (
                  select 1 from supplier_payments p where p.bill_id = sb.id
                     and not exists (select 1 from supplier_reversals x where x.payment_id = p.id)
                  union all
                  select 1 from supplier_credit_notes n where n.bill_id = sb.id
                     and not exists (select 1 from supplier_reversals x where x.credit_note_id = n.id)) as standing
           from supplier_bills sb where sb.stock_document_id = $1
            and not exists (select 1 from supplier_reversals x where x.bill_id = sb.id)`, [id]);
      if (sb?.standing) return refuse("A payment or credit note stands on this bill in Supplier dues. The accountant reverses it first.");
      creditId = sb?.id ?? null;
    }
    const problem = await undoProblem(client, id);
    if (problem) return refuse(problem);
    const today = await hotelToday(client, hotelId);
    if (creditId) {
      await client.query(
        "insert into supplier_reversals (hotel_id, bill_id, reason, reversed_on, reversed_by) values ($1, $2, $3, $4::date, $5)",
        [hotelId, creditId, `Bill ${d.number} undone: ${reason}`, today, session.staffId]);
    }
    if (d.kind === "return") {
      const { rows: notes } = await client.query<{ id: string }>(
        `select n.id::text from supplier_credit_notes n where n.stock_document_id = $1
            and not exists (select 1 from supplier_reversals x where x.credit_note_id = n.id)`, [id]);
      for (const n of notes) {
        await client.query(
          "insert into supplier_reversals (hotel_id, credit_note_id, reason, reversed_on, reversed_by) values ($1, $2, $3, $4::date, $5)",
          [hotelId, n.id, `Return ${d.number} undone: ${reason}`, today, session.staffId]);
      }
    }
    await undoMovements(client, session.staffId, id, reason);
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── The purchase register, for the CA (FLOWS-20 item 20) ───────────── */

/** Where the tax goes: CGST and SGST when the supplier's GSTIN is of the
    hotel's state, IGST when of another (IGST Act s.7, a supply between
    states); "unknown" when either GSTIN is missing - the CA decides. */
const placeOf = (hotel: string | null, supplier: string | null) =>
  !hotel || !supplier ? "unknown" as const : hotel.slice(0, 2) === supplier.slice(0, 2) ? "intra" as const : "inter" as const;

supplierBills.get("/:code/purchasing/register", async (c) => {
  const { from, to } = c.req.query();
  const supplierId = c.req.query("supplier") || null;
  if (!isDate(from) || !isDate(to)) return c.json(refuse("Pick a From and a To date."), 409);
  if (from > to) return c.json(refuse("From is after To. Swap them."), 409);
  if (supplierId && !UUID.test(supplierId)) return c.json(refuse("No such supplier here."), 409);
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await hasRoleAt(client, hotelId, VIEW_ROLES))) return forbid(PURCHASING_REFUSED.view);
    const { rows: [h] } = await client.query<{ gstin: string | null }>("select gstin from hotels where id = $1", [hotelId]);
    const { rows } = await client.query<{
      id: string; kind: string; number: string; date: string; supplier: string; gstin: string | null;
      bill_no: string | null; bill_date: string | null; payment: string | null; claimable: boolean | null;
      freight: string | null; packing: string | null; round_off: string | null; tds: string | null; total: string;
      credit_note_no: string | null; against: string | null;
      lines: { rate: string; taxable: string; gst: string; expense: boolean }[];
    }>(
      `select d.id::text, d.kind, d.number,
              to_char(coalesce(d.bill_date, d.credit_note_date), 'YYYY-MM-DD') as date,
              d.supplier, s.gstin, d.bill_no, to_char(d.bill_date, 'YYYY-MM-DD') as bill_date, d.payment,
              coalesce(d.gst_claimable, b.gst_claimable) as claimable,
              d.freight::text, d.packing::text, d.round_off::text, d.tds::text, d.total::text, d.credit_note_no,
              b.bill_no as against,
              coalesce((select json_agg(json_build_object('rate', l.gst_rate, 'taxable', l.taxable, 'gst', l.gst,
                                                          'expense', l.item_id is null))
                          from stock_document_lines l where l.document_id = d.id), '[]') as lines
         from stock_documents d
         left join suppliers s on s.id = d.supplier_id
         left join stock_documents b on b.id = d.against_id
        where d.hotel_id = $1 and d.kind in ('bill', 'return') and d.cancelled_at is null
          and coalesce(d.bill_date, d.credit_note_date) between $2::date and $3::date
          and ($4::uuid is null or d.supplier_id = $4::uuid)
        order by coalesce(d.bill_date, d.credit_note_date), d.created_at`, [hotelId, from, to, supplierId]);
    const p = (v: string | null) => (v === null ? 0 : Math.round(Number(v) * 100));
    const rates = new Set<number>();
    const out = rows.map((r) => {
      /* A return is the bill backwards: its figures negative (a debit note). */
      const sign = r.kind === "return" ? -1 : 1;
      const byRate: Record<string, { taxable: number; gst: number }> = {};
      let expenses = 0;
      for (const l of r.lines) {
        const rate = Number(l.rate);
        rates.add(rate);
        const cell = byRate[rate] ?? { taxable: 0, gst: 0 };
        cell.taxable += sign * p(l.taxable);
        cell.gst += sign * p(l.gst);
        byRate[rate] = cell;
        if (l.expense) expenses += sign * (p(l.taxable) + p(l.gst));
      }
      const gst = Object.values(byRate).reduce((s, x) => s + x.gst, 0);
      const place = placeOf(h!.gstin, r.gstin);
      const cgst = place === "intra" ? Math.round(gst / 2) : 0;
      return {
        id: r.id, kind: r.kind as "bill" | "return", number: r.number, date: r.date, supplier: r.supplier, gstin: r.gstin,
        billNo: r.kind === "bill" ? r.bill_no : r.credit_note_no, against: r.against, payment: r.payment,
        claimable: r.claimable, place,
        byRate: Object.fromEntries(Object.entries(byRate).map(([k, v]) => [k, { taxable: v.taxable / 100, gst: v.gst / 100 }])),
        taxable: Object.values(byRate).reduce((s, x) => s + x.taxable, 0) / 100,
        cgst: place === "intra" ? cgst / 100 : null, sgst: place === "intra" ? (gst - cgst) / 100 : null,
        igst: place === "inter" ? gst / 100 : null, gstNotPlaced: place === "unknown" ? gst / 100 : null,
        gst: gst / 100, expenses: expenses / 100,
        charges: sign * (p(r.freight) + p(r.packing)) / 100, roundOff: sign * p(r.round_off) / 100,
        total: sign * p(r.total) / 100, tds: sign * p(r.tds) / 100,
        payable: sign * (p(r.total) - p(r.tds)) / 100,
      };
    });
    return { ok: true as const, from, to, hotelGstin: h!.gstin, rates: [...rates].sort((a, b) => a - b), rows: out };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(body.forbidden), 403);
  return c.json(body, body.ok ? 200 : 409);
});
