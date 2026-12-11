import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { workBill } from "../../../src/modules/purchasing/supplierBills.ts";

/* ══════════════════════════════════════════════════════════════════
   THE STORE'S DOCUMENTS (release 43, migrations 319 and 320)

   Notes with many lines and a number, asks issued in part, the supplier
   bill as one document, its return, the registers - on a hotel of its own
   (R4S), so nothing is left at 5EL (MEMORY 476): taken away whole after.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};
const CODE = "R4S";
let hotelId = "";
let main = "", kitchen = "";
let keeper = "", viewer = "", chef = "", owner = "", accountant = "";
let rice = "", dal = "", soap = "";
let supplier = "", outside = "";

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response, status: number) => {
  expect(res.status, await res.clone().text()).toBe(status);
  return res.json() as Promise<Record<string, any>>;
};
const held = async (item: string, store: string) =>
  Number((await sql("select app.stock_on_hand($1, $2)::text as n", [item, store]))[0].n);
const receive = (item: string, store: string, quantity: number, unitCost: number) =>
  call(keeper, "POST", "/stores/movements", { itemId: item, kind: "receipt", quantity, unitCost, locationId: store });

beforeAll(async () => {
  const ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0].id as string;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  await db.query("select set_config('app.user_id', $1, false)", [ownerId]);
  hotelId = (await db.query("select app.provision_property_unchecked($1, 'Store Documents', 'Nowhere')::text as id", [CODE]))
    .rows[0].id;
  await db.end();
  /* Maharashtra's GSTIN; one supplier in the state, one outside it. */
  await sql("update hotels set gstin = '27AAAAA0000A1Z5' where id = $1", [hotelId]);
  const place = async (name: string) => (await sql(
    `insert into locations (hotel_id, name, kind) values ($1, $2, 'store')
     on conflict (hotel_id, name) do update set kind = 'store' returning id::text`, [hotelId, name]))[0].id as string;
  main = await place("Main store");
  kitchen = await place("Kitchen store");
  supplier = (await sql(`insert into suppliers (hotel_id, name, gstin) values ($1, 'R4S Traders', '27BBBBB1111B1Z5')
                         returning id::text`, [hotelId]))[0].id;
  outside = (await sql(`insert into suppliers (hotel_id, name, gstin) values ($1, 'R4S Karnataka', '29CCCCC2222C1Z5')
                        returning id::text`, [hotelId]))[0].id;
  const person = async (email: string, role: string) => {
    const [s] = await sql(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [email, `R4S ${role}`]);
    await sql(`insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)
               on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s.id, hotelId, role]);
    return s.id as string;
  };
  keeper = await person("r4s-keeper@fidato.in", "stores");
  viewer = await person("r4s-viewer@fidato.in", "read_only");
  chef = await person("r4s-chef@fidato.in", "chef");
  accountant = await person("r4s-accountant@fidato.in", "finance");
  owner = ownerId;
  const add = async (name: string, unit: string, extra: string) => {
    const id = (await json(await call(keeper, "POST", "/stores/items", { name, unit }), 200)).id as string;
    await sql(`update stock_items set ${extra} where id = $1`, [id]);
    return id;
  };
  rice = await add("R4S Rice", "kg", "hsn = '1006', gst_rate = 5");
  dal = await add("R4S Dal", "kg", "hsn = '0713', gst_rate = 5");
  soap = await add("R4S Soap", "piece", "hsn = '3401', gst_rate = 18");
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  const c = await db.connect();
  try {
    /* The ledger's guards off only around these deletes (MEMORY 476). */
    await c.query("set session_replication_role = replica");
    for (const t of ["stock_document_lines", "supplier_reversals", "supplier_payments", "supplier_credit_notes",
                     "supplier_bills", "stock_movements", "stock_documents", "store_askers", "stock_levels"]) {
      await c.query(`delete from ${t} where hotel_id = $1`, [hotelId]);
    }
    await c.query("set session_replication_role = origin");
    await c.query("delete from staff_hotels where hotel_id = $1", [hotelId]);
    await c.query("alter table hotels disable trigger hotels_no_delete");
    await c.query("delete from hotels where id = $1", [hotelId]);
    await c.query("alter table hotels enable trigger hotels_no_delete");
  } finally {
    c.release();
    await db.end();
  }
  await closePool();
});

describe("notes with many lines (319)", () => {
  it("an issue note takes every line out at once, numbered, and is undone whole", async () => {
    await json(await receive(rice, main, 50, 60), 200);
    await json(await receive(dal, main, 20, 110), 200);
    const made = await json(await call(keeper, "POST", "/stores/notes", {
      kind: "issue", storeId: main, outletId: null, department: "Kitchen",
      lines: [{ itemId: rice, quantity: 10 }, { itemId: dal, quantity: 4.5 }] }), 200);
    expect(made.number).toMatch(/^IS-\d{4}-0001$/);
    expect(await held(rice, main)).toBe(40);
    expect(await held(dal, main)).toBe(15.5);

    const doc = await json(await call(viewer, "GET", `/stores/documents/${made.id}`), 200);
    expect(doc.moves.map((m: any) => [m.item, m.quantity])).toEqual([["R4S Rice", 10], ["R4S Dal", 4.5]]);
    expect(doc.mayUndo).toBe(false);

    /* A line is not undone alone. */
    const [m] = await sql("select id::text from stock_movements where document_id = $1 order by id limit 1", [made.id]);
    const alone = await json(await call(keeper, "POST", `/stores/movements/${m.id}/reverse`, {}), 409);
    expect(alone.reason).toMatch(/line of issue note IS-/);

    expect((await json(await call(keeper, "POST", `/stores/documents/${made.id}/undo`, {}), 409)).reason)
      .toBe("Say why it is undone.");
    await json(await call(keeper, "POST", `/stores/documents/${made.id}/undo`, { reason: "Wrong store" }), 200);
    expect(await held(rice, main)).toBe(50);
    expect(await held(dal, main)).toBe(20);
    expect((await json(await call(keeper, "POST", `/stores/documents/${made.id}/undo`, { reason: "again" }), 409)).reason)
      .toMatch(/already undone/);
  });

  it("a note never takes a store below zero, and writes nothing when refused", async () => {
    const before = (await sql("select count(*)::int as n from stock_documents where hotel_id = $1", [hotelId]))[0].n;
    const no = await json(await call(keeper, "POST", "/stores/notes", {
      kind: "waste", storeId: main, lines: [{ itemId: rice, quantity: 1 }, { itemId: dal, quantity: 21 }] }), 409);
    expect(no.reason).toMatch(/^There are 20 kg of R4S Dal in Main store, and this would take out 21/);
    expect((await sql("select count(*)::int as n from stock_documents where hotel_id = $1", [hotelId]))[0].n).toBe(before);
    expect(await held(rice, main)).toBe(50);
  });

  it("a move note moves each line between two stores; a viewer may not make one", async () => {
    expect((await call(viewer, "POST", "/stores/notes", {
      kind: "transfer", storeId: main, toStoreId: kitchen, lines: [{ itemId: rice, quantity: 1 }] })).status).toBe(403);
    const moved = await json(await call(keeper, "POST", "/stores/notes", {
      kind: "transfer", storeId: main, toStoreId: kitchen, lines: [{ itemId: rice, quantity: 5 }] }), 200);
    expect(moved.number).toMatch(/^MV-/);
    expect(await held(rice, kitchen)).toBe(5);
    const doc = await json(await call(keeper, "GET", `/stores/documents/${moved.id}`), 200);
    expect(doc.moves).toEqual([{ item: "R4S Rice", unit: "kg", quantity: 5, from: "Main store", to: "Kitchen store" }]);
  });
});

describe("asks, issued in part (320)", () => {
  it("the chef asks by default; the store issues part; the rest stays pending until closed", async () => {
    const ask = await json(await call(chef, "POST", "/stores/asks", {
      storeId: main, fromStoreId: kitchen, lines: [{ itemId: rice, quantity: 8 }, { itemId: dal, quantity: 2 }] }), 200);
    expect(ask.number).toMatch(/^RQ-/);
    /* The chef holds no `create`: they ask, they do not issue. */
    expect((await call(chef, "POST", "/stores/notes", { kind: "transfer", storeId: main, toStoreId: kitchen,
      askId: ask.id, lines: [{ itemId: rice, quantity: 1 }] })).status).toBe(403);
    const over = await json(await call(keeper, "POST", "/stores/notes", { kind: "transfer", storeId: main,
      toStoreId: kitchen, askId: ask.id, lines: [{ itemId: rice, quantity: 9 }] }), 409);
    expect(over.reason).toBe("R4S Rice: 8 kg is still asked for, and this issues 9.");
    await json(await call(keeper, "POST", "/stores/notes", { kind: "transfer", storeId: main, toStoreId: kitchen,
      askId: ask.id, lines: [{ itemId: rice, quantity: 6 }] }), 200);
    const list = await json(await call(keeper, "GET", "/stores/asks"), 200);
    const mine = list.asks.find((a: any) => a.id === ask.id);
    expect(mine.lines.map((l: any) => [l.item, l.issued, l.pending])).toEqual([["R4S Rice", 6, 2], ["R4S Dal", 0, 2]]);
    expect(mine.state).toBe("pending");
    await json(await call(chef, "POST", `/stores/asks/${ask.id}/close`, { reason: "Enough for today" }), 200);
    expect((await json(await call(keeper, "GET", "/stores/asks"), 200)).asks.some((a: any) => a.id === ask.id)).toBe(false);
  });

  it("who may ask is a setting: the owner switches the chef off, and the chef is refused", async () => {
    const roles = await json(await call(viewer, "GET", "/stores/askers"), 200);
    expect(roles.roles.find((r: any) => r.role === "chef").may).toBe(true);
    expect(roles.roles.find((r: any) => r.role === "bar").may).toBe(false);
    expect((await call(keeper, "PUT", "/stores/askers/chef", { may: false })).status).toBe(403);
    await json(await call(owner, "PUT", "/stores/askers/chef", { may: false }), 200);
    const no = await call(chef, "POST", "/stores/asks", { storeId: main, department: "Kitchen",
      lines: [{ itemId: rice, quantity: 1 }] });
    expect(no.status).toBe(403);
    expect(((await no.json()) as { reason: string }).reason).toMatch(/^Asking the store is a setting/);
    await json(await call(owner, "PUT", "/stores/askers/chef", { may: true }), 200);
  });
});

describe("the supplier bill as one document (319)", () => {
  const bill = (over: Record<string, unknown> = {}) => ({
    supplierId: supplier, billNo: `R4S-${Date.now()}`, billDate: "2026-01-02", payment: "credit", dueOn: "2026-02-01",
    gstClaimable: true,
    lines: [
      { itemId: rice, storeId: main, quantity: 10, freeQuantity: 2, rate: 50, discount: 20, gstRate: 5 },
      { itemId: soap, storeId: kitchen, quantity: 3, rate: 33.33, gstRate: 18 },
    ],
    expenses: [{ description: "Loading", amount: 100, gstRate: 0 }],
    freight: 50, roundOff: 0.1, tds: 10,
    /* 480 + 24 = 504; 99.99 + 18 = 117.99; 100; 50; 0.10 → 772.09 */
    total: 772.09,
    ...over,
  });

  it("works the bill in paise and refuses a total that does not agree", () => {
    const w = workBill(bill());
    expect(typeof w).toBe("object");
    if (typeof w === "string") return;
    expect(w.made).toBe(77209);
    expect(w.payable).toBe(76209);
    /* Freight spread by value: 480 and 99.99 share ₹50. */
    expect(w.stock.map((s) => s.spread)).toEqual([4138, 862]);
    expect(workBill(bill({ total: 772 }))).toMatch(/make ₹772\.09; the bill says ₹772\.00/);
    expect(workBill(bill({ lines: [{ itemId: rice, storeId: main, quantity: 1, rate: null, gstRate: 5 }] })))
      .toBe("Line 1: type the rate as printed on the bill.");
    expect(workBill(bill({ lines: [{ itemId: rice, storeId: main, quantity: 1, rate: 0, gstRate: 5 }] })))
      .toMatch(/a rate of 0 is not a price/);
  });

  it("saves every line as a receipt into its store, and a credit bill into Supplier dues net of TDS", async () => {
    const input = bill();
    const made = await json(await call(keeper, "POST", "/purchasing/bills", input), 200);
    expect(made.number).toMatch(/^PB-/);
    expect(await held(rice, main)).toBe(51);
    expect(await held(soap, kitchen)).toBe(3);
    const [cost] = await sql(
      "select unit_cost::text, gst_amount::text from stock_movements where document_id = $1 and item_id = $2", [made.id, rice]);
    /* (480 + 41.38) / 12 */
    expect(cost).toEqual({ unit_cost: "43.45", gst_amount: "24.00" });
    const [due] = await sql("select amount::text from supplier_bills where stock_document_id = $1", [made.id]);
    expect(due.amount).toBe("762.09");
    expect((await json(await call(keeper, "POST", "/purchasing/bills", { ...input }), 409)).reason)
      .toMatch(/is already recorded, as PB-/);
    /* A viewer records no bill. */
    expect((await call(viewer, "POST", "/purchasing/bills", bill())).status).toBe(403);

    /* A return: no more than came, then part of it, with the credit note. */
    const doc = await json(await call(keeper, "GET", `/stores/documents/${made.id}`), 200);
    const riceLine = doc.lines.find((l: any) => l.itemId === rice);
    expect((await json(await call(keeper, "POST", `/purchasing/bills/${made.id}/return`, {
      creditNoteNo: "CN-1", creditNoteDate: "2026-01-05", lines: [{ lineId: riceLine.id, quantity: 13 }] }), 409)).reason)
      .toMatch(/12 kg came and is not yet returned/);
    const back = await json(await call(keeper, "POST", `/purchasing/bills/${made.id}/return`, {
      creditNoteNo: "CN-1", creditNoteDate: "2026-01-05", lines: [{ lineId: riceLine.id, quantity: 3 }] }), 200);
    /* 3 of 12: 480 × 3/12 = 120, GST 6. */
    expect(back.total).toBe(126);
    expect(await held(rice, main)).toBe(48);
    const [note] = await sql("select amount::text, note_no, bill_id is not null as on_bill from supplier_credit_notes where stock_document_id = $1",
      [back.id]);
    expect(note).toEqual({ amount: "126.00", note_no: "CN-1", on_bill: true });

    /* The bill is not undone while its return stands; the return is. */
    expect((await json(await call(keeper, "POST", `/purchasing/documents/${made.id}/undo`, { reason: "x" }), 409)).reason)
      .toMatch(/Undo its return DN-/);
    await json(await call(keeper, "POST", `/purchasing/documents/${back.id}/undo`, { reason: "Wrong note" }), 200);
    expect(await held(rice, main)).toBe(51);

    /* The register: the bill, with GST by rate, CGST and SGST (same state). */
    const reg = await json(await call(accountant, "GET", "/purchasing/register?from=2026-01-01&to=2026-01-31"), 200);
    const row = reg.rows.find((r: any) => r.id === made.id);
    expect(row.byRate).toEqual({ 0: { taxable: 100, gst: 0 }, 5: { taxable: 480, gst: 24 }, 18: { taxable: 99.99, gst: 18 } });
    expect([row.cgst, row.sgst, row.igst, row.total, row.tds, row.payable]).toEqual([21, 21, null, 772.09, 10, 762.09]);

    await json(await call(keeper, "POST", `/purchasing/documents/${made.id}/undo`, { reason: "Entered twice" }), 200);
    expect(await held(rice, main)).toBe(39);
    expect((await sql("select count(*)::int as n from supplier_reversals where bill_id = (select id from supplier_bills where stock_document_id = $1)",
      [made.id]))[0].n).toBe(1);
  });

  it("a supplier from another state is IGST in the register", async () => {
    const made = await json(await call(keeper, "POST", "/purchasing/bills", {
      supplierId: outside, billNo: "KA-1", billDate: "2026-01-03", payment: "cash", gstClaimable: true,
      lines: [{ itemId: dal, storeId: main, quantity: 2, rate: 100, gstRate: 5 }], total: 210 }), 200);
    const reg = await json(await call(keeper, "GET", "/purchasing/register?from=2026-01-03&to=2026-01-03"), 200);
    const row = reg.rows.find((r: any) => r.id === made.id);
    expect([row.cgst, row.igst, row.place]).toEqual([null, 10, "inter"]);
  });
});

describe("the registers", () => {
  it("the stock register and an item's ledger agree, opening to closing", async () => {
    const day = (await sql("select to_char(app.business_date($1), 'YYYY-MM-DD') as d", [hotelId]))[0].d as string;
    const reg = await json(await call(viewer, "GET", `/stores/register?from=${day}&to=${day}&store=${main}`), 200);
    const r = reg.items.find((i: any) => i.id === rice);
    const inn = r.received.qty + r.movedIn.qty + r.correctedUp.qty;
    const out = r.issued.qty + r.movedOut.qty + r.wasted.qty + r.returned.qty + r.correctedDown.qty;
    expect(r.closing.qty).toBe(r.opening.qty + inn - out);
    expect(r.closing.qty).toBe(await held(rice, main));
    const ledger = await json(await call(viewer, "GET", `/stores/items/${rice}/ledger?from=${day}&to=${day}&store=${main}`), 200);
    expect(ledger.rows.at(-1).balance).toBe(r.closing.qty);
    expect((await json(await call(viewer, "GET", `/stores/register?from=${day}&to=2000-01-01`), 409)).reason)
      .toBe("From is after To. Swap them.");
    const book = await json(await call(viewer, "GET", `/stores/day-book?from=${day}&to=${day}`), 200);
    expect(book.entries.some((e: any) => e.kind === "ask")).toBe(true);
    expect(book.totals.received).toBeGreaterThan(0);
  });
});
