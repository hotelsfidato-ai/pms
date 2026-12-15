import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 44, LANE STORE2 (migrations 326, 327)

   Parcel-only recipe lines (a box taken only on a parcel or delivery bill),
   a preparation with a yield (its cost = what went in / how many it made),
   the register valued at the last purchase cost, and room amenities given
   on a stay (never charged). At 5EL, every row tagged and taken away after
   (MEMORY 476).
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "STORE2";
let hotel = "";
let day = "";
let kitchen = "";
let store = "";
const who: Record<string, string> = {};
const item: Record<string, string> = {};
let dish = "";
const docs: string[] = [];

async function sql<T = Record<string, any>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (as: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": as, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response, status: number) => {
  expect(res.status, await res.clone().text()).toBe(status);
  return res.json() as Promise<Record<string, any>>;
};
const held = async (name: string, at: string) =>
  Number((await sql<{ n: string }>("select app.stock_on_hand($1, $2)::text as n", [item[name], at]))[0]!.n);
const receive = (name: string, at: string, qty: number, cost: number | null) =>
  sql(`insert into stock_movements (hotel_id, item_id, location_id, business_date, kind, quantity, unit_cost, moved_by)
       values ($1, $2, $3, $4::date, 'receipt', $5, $6, $7)`, [hotel, item[name], at, day, qty, cost, who["gm"]]);

beforeAll(async () => {
  hotel = (await sql<{ id: string }>("select id::text from hotels where code = '5EL'"))[0]!.id;
  day = (await sql<{ d: string }>("select app.business_date($1)::text as d", [hotel]))[0]!.d;
  for (const role of ["gm", "stores", "housekeeping", "front_desk", "pos"]) {
    const [s] = await sql<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [`store2-${role}@fidato.in`, `${TAG} ${role}`]);
    await sql(`insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)
               on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s!.id, hotel, role]);
    who[role] = s!.id;
  }
  kitchen = (await sql<{ id: string }>("select id::text from locations where hotel_id = $1 and is_kitchen_store", [hotel]))[0]!.id;
  store = (await sql<{ id: string }>(
    "insert into locations (hotel_id, name, kind) values ($1, $2, 'store') returning id::text", [hotel, `${TAG} Housekeeping store`]))[0]!.id;
  for (const [name, unit] of [["Paneer", "kg"], ["Box", "piece"], ["Tomato", "kg"], ["Oil", "litre"], ["Salt", "kg"],
    ["Sauce", "kg"], ["Rice", "kg"], ["Soap", "piece"], ["Shampoo", "bottle"]] as const) {
    item[name] = (await sql<{ id: string }>(
      "insert into stock_items (hotel_id, name, unit) values ($1, $2, $3) returning id::text", [hotel, `${TAG} ${name}`, unit]))[0]!.id;
  }
  const [cat] = await sql<{ id: string }>(
    "insert into pos_menu_categories (hotel_id, name, tax_kind) values ($1, $2, 'restaurant') returning id::text", [hotel, `${TAG} Mains`]);
  dish = (await sql<{ id: string }>(
    "insert into pos_menu_items (hotel_id, category_id, name, price) values ($1, $2, $3, 300) returning id::text",
    [hotel, cat!.id, `${TAG} Tikka`]))[0]!.id;
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  const c = await db.connect();
  try {
    await c.query("set session_replication_role = replica");
    const mine = "(select id from stock_items where name like $1)";
    await c.query(`delete from stock_movements where item_id in ${mine}`, [`${TAG}%`]);
    await c.query("delete from stock_documents where id = any($1::uuid[])", [docs]);
    await c.query(`delete from recipe_lines where stock_item_id in ${mine}`, [`${TAG}%`]);
    await c.query("delete from pos_order_lines where order_id in (select id from pos_orders where table_ref like $1)", [`${TAG}%`]);
    await c.query("delete from pos_orders where table_ref like $1", [`${TAG}%`]);
    await c.query("delete from pos_menu_items where name like $1", [`${TAG}%`]);
    await c.query("delete from pos_menu_categories where name like $1", [`${TAG}%`]);
    await c.query("delete from stock_items where name like $1", [`${TAG}%`]);
    await c.query("delete from locations where name like $1", [`${TAG}%`]);
    await c.query("delete from staff_hotels where staff_id = any($1::uuid[])", [Object.values(who)]);
    await c.query("set session_replication_role = origin");
  } finally {
    c.release();
    await db.end();
  }
  await closePool();
});

describe("parcel-only recipe lines (327)", () => {
  it("a box is taken by a parcel's KOT and not by a dine-in's", async () => {
    await receive("Paneer", kitchen, 5, 300);
    await receive("Box", kitchen, 10, 8);
    const saved = await call(who["stores"]!, "PUT", "/kitchen-stock/recipes", { itemId: dish, lines: [
      { stockItemId: item["Paneer"], quantity: 0.1 }, { stockItemId: item["Box"], quantity: 1, parcelOnly: true }] });
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect((await json(await call(who["stores"]!, "PUT", "/kitchen-stock/recipes", { itemId: dish, lines: [
      { stockItemId: item["Box"], quantity: 1, parcelOnly: "yes" }] }), 409)).reason).toBe("Each line: for a parcel only, or always.");
    const got = await json(await call(who["stores"]!, "GET", "/kitchen-stock/recipes"), 200);
    const lines = got.owners.find((o: any) => o.itemId === dish && o.kind === "dish").lines;
    expect(lines.map((l: any) => [l.name, l.parcelOnly])).toEqual([[`${TAG} Box`, true], [`${TAG} Paneer`, false]]);
    expect(got.ingredients.some((i: any) => i.id === item["Sauce"]), "a recipe may name a prepared item").toBe(true);

    const sendOne = async (table: string, type: string | null) => {
      const { id } = await json(await call(who["pos"]!, "POST", "/till/orders", { outlet: "REST", table }), 200);
      if (type) await sql("update pos_orders set order_type = $2 where id = $1", [id, type]);
      await sql(`insert into pos_order_lines (order_id, hotel_id, unit_price, tax_rate, added_by, item_id, name, qty)
                 values ($1, $2, 300, 5, $3, $4, 'Tikka', 2)`, [id, hotel, who["pos"], dish]);
      await json(await call(who["pos"]!, "POST", `/till/orders/${id}/kot`, {}), 200);
    };
    await sendOne(`${TAG} 1`, null);
    expect(await held("Paneer", kitchen)).toBeCloseTo(4.8, 3);
    expect(await held("Box", kitchen), "dine-in takes no box").toBe(10);
    await sendOne(`${TAG} 2`, "takeaway");
    expect(await held("Paneer", kitchen)).toBeCloseTo(4.6, 3);
    expect(await held("Box", kitchen), "a parcel takes one box per dish").toBe(8);
    await sendOne(`${TAG} 3`, "room_service");
    expect(await held("Box", kitchen), "room service is not a parcel").toBe(8);
  });
});

describe("a preparation with a yield (326)", () => {
  it("items go out, N of the prepared item come in at what went in divided by N", async () => {
    await receive("Tomato", store, 10, 40);
    await receive("Oil", store, 5, 200);
    const note = (body: Record<string, unknown>) => call(who["stores"]!, "POST", "/stores/notes", { kind: "prep", storeId: store, ...body });
    expect((await json(await note({ toStoreId: kitchen, madeItemId: item["Tomato"], madeQuantity: 3,
      lines: [{ itemId: item["Tomato"], quantity: 2 }] }), 409)).reason).toBe("A preparation cannot use what it makes.");
    expect((await json(await note({ toStoreId: kitchen, madeItemId: item["Sauce"], madeQuantity: 0,
      lines: [{ itemId: item["Tomato"], quantity: 2 }] }), 409)).reason).toMatch(/^How many did it make\?/);
    expect((await json(await note({ toStoreId: kitchen, madeItemId: item["Sauce"], madeQuantity: 3,
      lines: [{ itemId: item["Tomato"], quantity: 11 }] }), 409)).reason).toMatch(/^There are 10 kg of STORE2 Tomato/);
    expect((await json(await call(who["front_desk"]!, "POST", "/stores/notes", { kind: "prep", storeId: store, toStoreId: kitchen,
      madeItemId: item["Sauce"], madeQuantity: 3, lines: [{ itemId: item["Tomato"], quantity: 2 }] }), 403)).reason).toBeTruthy();

    const made = await json(await note({ toStoreId: kitchen, madeItemId: item["Sauce"], madeQuantity: 3,
      lines: [{ itemId: item["Tomato"], quantity: 2 }, { itemId: item["Oil"], quantity: 0.5 }] }), 200);
    docs.push(made.id);
    expect(made.number).toMatch(/^PR-\d{4}-\d{4}$/);
    expect([await held("Tomato", store), await held("Oil", store), await held("Sauce", kitchen)]).toEqual([8, 4.5, 3]);
    const doc = await json(await call(who["stores"]!, "GET", `/stores/documents/${made.id}`), 200);
    /* 2 kg at 40 + 0.5 l at 200 = 180, over 3 kg made. */
    expect([doc.madeItem, doc.madeQuantity, doc.madeUnitCost, doc.toStore]).toEqual([`${TAG} Sauce`, 3, 60, "Kitchen store"]);
    expect(doc.moves.map((m: any) => [m.item, m.quantity])).toEqual([[`${TAG} Tomato`, 2], [`${TAG} Oil`, 0.5]]);
    const [dept] = await sql<{ d: string }>(
      "select string_agg(distinct department, ',') as d from stock_movements where document_id = $1 and kind = 'issue'", [made.id]);
    expect(dept!.d).toBe("Preparation");

    /* The register: made and used to make, valued. */
    const reg = await json(await call(who["stores"]!, "GET", `/stores/register?from=${day}&to=${day}`), 200);
    const row = (n: string) => reg.items.find((r: any) => r.name === `${TAG} ${n}`);
    expect(row("Sauce").made).toEqual({ qty: 3, value: 180 });
    expect(row("Tomato").usedToMake).toEqual({ qty: 2, value: 80 });
    expect(row("Tomato").issued.qty).toBe(0);
    /* The day book: worth what went in, once. */
    const book = await json(await call(who["stores"]!, "GET", `/stores/day-book?from=${day}&to=${day}`), 200);
    const entry = book.entries.find((e: any) => e.id === made.id);
    expect([entry.kind, entry.lines, entry.value]).toEqual(["prep", 2, 180]);

    /* An input nobody priced: the prepared item has no cost - a dash, never zero. */
    await receive("Salt", store, 1, null);
    const unpriced = await json(await note({ toStoreId: store, madeItemId: item["Sauce"], madeQuantity: 1,
      lines: [{ itemId: item["Tomato"], quantity: 1 }, { itemId: item["Salt"], quantity: 0.1 }] }), 200);
    docs.push(unpriced.id);
    expect((await json(await call(who["stores"]!, "GET", `/stores/documents/${unpriced.id}`), 200)).madeUnitCost).toBeNull();

    /* Undone whole, while what it made is still there. */
    await json(await call(who["stores"]!, "POST", `/stores/documents/${made.id}/undo`, { reason: "Wrong batch" }), 200);
    expect([await held("Tomato", store), await held("Oil", store), await held("Sauce", kitchen)]).toEqual([9, 5, 0]);
  });
});

describe("valued at the last purchase cost (decision 4)", () => {
  it("a switch on the register and the ledger; the running average stays the default", async () => {
    await receive("Rice", store, 10, 10);
    await receive("Rice", store, 10, 20);
    await sql(`insert into stock_movements (hotel_id, item_id, location_id, business_date, kind, quantity, moved_by)
               values ($1, $2, $3, $4::date, 'issue', -5, $5)`, [hotel, item["Rice"], store, day, who["gm"]]);
    const rice = async (q: string) => (await json(await call(who["stores"]!, "GET", `/stores/register?from=${day}&to=${day}${q}`), 200))
      .items.find((r: any) => r.name === `${TAG} Rice`);
    const avg = await rice("");
    expect([avg.issued.value, avg.closing]).toEqual([75, { qty: 15, value: 225 }]);
    const last = await rice("&value=last");
    expect([last.received.value, last.issued.value, last.closing]).toEqual([300, 100, { qty: 15, value: 300 }]);
    const ledger = await json(await call(who["stores"]!, "GET", `/stores/items/${item["Rice"]}/ledger?from=${day}&to=${day}&value=last`), 200);
    expect(ledger.rows.at(-1).balanceValue).toBe(300);
    /* Nothing stored moved. */
    expect(Number((await sql<{ c: string }>("select app.stock_unit_cost($1)::text as c", [item["Rice"]]))[0]!.c)).toBe(15);
  });
});

describe("room amenities given on a stay (326)", () => {
  it("from a store to a room, on the stay checked in, never charged; with a report", async () => {
    const [stay] = await sql<{ number: string; id: string; reference: string }>(
      `select rm.number, r.id::text, r.reference from room_assignments ra join reservations r on r.id = ra.reservation_id
         join rooms rm on rm.id = ra.room_id
        where r.hotel_id = $1 and ra.released_at is null and r.status = 'checked_in'
        order by rm.number, r.check_in, r.reference limit 1`, [hotel]);
    const [empty] = await sql<{ number: string }>(
      `select rm.number from rooms rm where rm.hotel_id = $1 and rm.is_active and not exists (
         select 1 from room_assignments ra join reservations r on r.id = ra.reservation_id
          where ra.room_id = rm.id and ra.released_at is null and r.status = 'checked_in') order by rm.number limit 1`, [hotel]);
    expect(stay, "the demo has a stay checked in").toBeTruthy();
    await receive("Soap", store, 20, 12);
    await receive("Shampoo", store, 10, 30);
    const give = (as: string, body: Record<string, unknown>) => call(as, "POST", "/room-amenities", { storeId: store, ...body });
    const lines = [{ itemId: item["Soap"], quantity: 2 }, { itemId: item["Shampoo"], quantity: 1 }];

    expect((await json(await give(who["front_desk"]!, { room: stay!.number, lines }), 403)).reason).toMatch(/^Room amenities are given by/);
    expect((await json(await give(who["housekeeping"]!, { room: empty!.number, lines }), 409)).reason)
      .toBe(`Nobody is checked in to room ${empty!.number}. Amenities are given on a stay.`);
    const before = (await sql<{ n: number }>("select count(*)::int as n from stock_documents where hotel_id = $1", [hotel]))[0]!.n;
    expect((await json(await give(who["housekeeping"]!, { room: stay!.number,
      lines: [{ itemId: item["Soap"], quantity: 2 }, { itemId: item["Shampoo"], quantity: 11 }] }), 409)).reason)
      .toMatch(/^There are 10 bottle of STORE2 Shampoo/);
    expect((await sql<{ n: number }>("select count(*)::int as n from stock_documents where hotel_id = $1", [hotel]))[0]!.n,
      "a refusal after the first line writes nothing").toBe(before);
    expect(await held("Soap", store)).toBe(20);

    const postings = async () => (await sql<{ n: number }>(
      "select count(*)::int as n from folio_postings p join folios f on f.id = p.folio_id where f.reservation_id = $1", [stay!.id]))[0]!.n;
    const charged = await postings();
    const out = await json(await give(who["housekeeping"]!, { room: stay!.number, lines, note: "Arrival set" }), 200);
    docs.push(out.data.id);
    expect(out.data.number).toMatch(/^AM-\d{4}-\d{4}$/);
    expect([await held("Soap", store), await held("Shampoo", store)]).toEqual([18, 9]);
    expect(await postings(), "never on the bill").toBe(charged);

    const doc = await json(await call(who["stores"]!, "GET", `/stores/documents/${out.data.id}`), 200);
    expect([doc.kind, doc.room, doc.stayReference, doc.note]).toEqual(["amenity", stay!.number, stay!.reference, "Arrival set"]);
    expect(doc.guest, "the booking's reference, never the guest's name").toBeUndefined();

    const report = await json(await call(who["stores"]!, "GET", `/room-amenities?from=${day}&to=${day}`), 200);
    const mine = report.given.filter((g: any) => g.documentId === out.data.id);
    expect(mine.map((g: any) => [g.room, g.item, g.quantity, g.value])).toEqual([
      [stay!.number, `${TAG} Shampoo`, 1, 30], [stay!.number, `${TAG} Soap`, 2, 24]]);
    expect(report.stores[0].id, "the Main store first (D15-10), not Bar counter or a housekeeping store")
      .toBe((await sql<{ id: string }>("select app.main_store($1)::text as id", [hotel]))[0]!.id);
    expect(report.stores.map((s: any) => s.id), "and a housekeeping store still offered").toContain(store);

    /* Undone from the Store, whole: the report leaves it out. */
    await json(await call(who["stores"]!, "POST", `/stores/documents/${out.data.id}/undo`, { reason: "Wrong room" }), 200);
    expect(await held("Soap", store)).toBe(20);
    const after = await json(await call(who["housekeeping"]!, "GET", `/room-amenities?from=${day}&to=${day}`), 200);
    expect(after.given.some((g: any) => g.documentId === out.data.id)).toBe(false);
  });
});
