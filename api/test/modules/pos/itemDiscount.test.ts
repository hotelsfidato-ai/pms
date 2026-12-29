import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { restaurantTakings } from "../../../src/modules/night-audit/nightAudit.ts";
import { openTillDay } from "../../drawer.ts";

/* ══════════════════════════════════════════════════════════════════
   A DISCOUNT ON ONE ITEM OF A BILL (the owner, 28 December; 353)

   "Need to apply discount on specific item in the bill." Percent or rupees
   on one line, with a reason, by the GM, the owner or an Admin; anybody else
   sends it to the GM. The item's discount first, then the bill's discount or
   coupon on what is left, then the service charge, then GST or VAT.

   Every figure below was worked out by hand on two dishes at 5% GST (₹200
   and ₹100) and a drink at 10% VAT (₹300).
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "ITDISC";
let hotel = "";
let day = "";
let owner = "";
let gm = "";
let waiter = "";
let kofta = "";
let roti = "";
let section = "";
let addon = "";
const table: Record<string, string> = {};
let putAwayTillDay: () => Promise<void>;

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const post = (who: string, path: string, body: unknown = {}) => call(who, "POST", path, body);
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;

type Part = { net: number; discount: number; service: number; taxable: number; tax: number };
type Line = { id: string; name: string; qty: number; unitPrice: number; voided: boolean; kotStatus: string; packing: boolean; addedBy: string | null; parentLineId: string | null;
  discount: { type: string; value: number; amount: number; reason: string; by: string | null } | null };
type Order = {
  id: string; orderNo: string; status: string; net: number; discount: number; serviceCharge: number;
  taxable: number; tax: number; gross: number; roundOff: number; payable: number;
  lines: Line[]; parts: { food: Part; liquor: Part };
  requests: { kind: string; lineId: string | null; status: string; summary: string }[];
};
const read = async (id: string) => (await (await call(gm, "GET", `/till/orders/${id}`)).json()) as Order;
const ok = async (res: Response) => {
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as Order;
};
const line = (o: Order, name: string) => o.lines.find((l) => l.name === `${TAG} ${name}` && !l.voided)!;
const off = (who: string, o: Order, name: string, type: "percent" | "fixed", value: number, why = "Late from the kitchen") =>
  post(who, `/till/orders/${o.id}/lines/${line(o, name).id}/discount`, { type, value, reason: why });
const clear = (o: Order, name: string) => post(gm, `/till/orders/${o.id}/lines/${line(o, name).id}/discount/clear`);

/** Two Kofta at 200 and one Roti at 100: ₹500 of food at 5% GST. */
async function food(name: string, on: { tableId?: string } = {}): Promise<Order> {
  const { id } = (await ok(await post(owner, "/till/orders",
    { outlet: "REST", ...(on.tableId ? on : { table: `${TAG} ${name}` }) })));
  await ok(await post(owner, `/till/orders/${id}/lines`, { itemId: kofta, qty: 2 }));
  return ok(await post(owner, `/till/orders/${id}/lines`, { itemId: roti, qty: 1 }));
}
/** The same, and one drink at ₹300 under 10% VAT. */
async function mixed(name: string): Promise<Order> {
  const o = await food(name);
  await sql(
    `insert into pos_order_lines (hotel_id, order_id, name, qty, unit_price, tax_rate, tax_scheme, added_by)
     values ($1, $2, $3, 1, 300, 10, 'vat', $4)`, [hotel, o.id, `${TAG} Whisky`, owner]);
  return read(o.id);
}

beforeAll(async () => {
  const [h] = await sql<{ id: string; d: string }>(
    "select id::text, to_char(app.business_date(id), 'YYYY-MM-DD') as d from hotels where code = '5EL'");
  hotel = h!.id;
  day = h!.d;
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const person = async (key: string, role: string) => {
    const [s] = await sql<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [`itdisc-${key}@fidato.in`, `${TAG} ${key}`]);
    await sql(`insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)
               on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s!.id, hotel, role]);
    return s!.id;
  };
  gm = await person("gm", "gm");
  waiter = await person("waiter", "pos");
  const [cat] = await sql<{ id: string }>(
    "insert into pos_menu_categories (hotel_id, name, tax_kind) values ($1, $2, 'restaurant') returning id::text", [hotel, `${TAG} Mains`]);
  const dish = async (name: string, price: number) => (await sql<{ id: string }>(
    "insert into pos_menu_items (hotel_id, category_id, name, price, tax_rate) values ($1, $2, $3, $4, 5) returning id::text",
    [hotel, cat!.id, `${TAG} ${name}`, price]))[0]!.id;
  [kofta, roti] = [await dish("Kofta", 200), await dish("Roti", 100)];
  addon = (await sql<{ id: string }>(
    `insert into pos_numbered_addons (hotel_id, number, name, price) values ($1, 947, $2, 60) returning id::text`,
    [hotel, `${TAG} Cream`]))[0]!.id;
  section = (await sql<{ id: string }>(
    `insert into pos_sections (hotel_id, outlet_id, name) select hotel_id, id, $1 from pos_outlets
      where hotel_id = $2 and code = 'REST' returning id::text`, [`${TAG} Hall`, hotel]))[0]!.id;
  for (const l of ["A", "B", "C"]) {
    table[l] = (await sql<{ id: string }>(
      "insert into pos_tables (hotel_id, section_id, label) values ($1, $2, $3) returning id::text", [hotel, section, `${TAG}${l}`]))[0]!.id;
  }
  await sql("update pos_outlets set service_charge_pct = 5 where hotel_id = $1 and code = 'REST'", [hotel]);
  putAwayTillDay = await openTillDay("5EL");
});

afterAll(async () => {
  await putAwayTillDay();
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  const mine = `select id from pos_orders where table_ref like '${TAG}%'`;
  try {
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders disable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table vat_bills disable trigger vat_bills_immutable");
    await db.query("alter table stock_movements disable trigger stock_movements_append_only");
    await db.query("alter table pos_orders disable trigger pos_orders_joined_stays");
    await db.query(`delete from pos_requests where order_id in (${mine})`);
    await db.query("delete from approvals where requested_by = any($1::uuid[])", [[waiter, gm]]);
    await db.query(`delete from pos_table_moves where order_id in (${mine})`);
    await db.query(`delete from pos_kot_prints where order_id in (${mine})`);
    await db.query(`delete from stock_movements where pos_line_id in (select id from pos_order_lines where order_id in (${mine}))`);
    await db.query(`delete from pos_order_tenders where order_id in (${mine})`);
    await db.query(`delete from vat_bills where pos_order_id in (${mine})`);
    await db.query(`delete from pos_order_lines where order_id in (${mine})`);
    await db.query(`update pos_orders set joined_into = null, status = 'abandoned', abandoned_reason = 'test'
                     where id in (${mine}) and status = 'joined'`);
    /* A bill charged to a room keeps its order: its ticket is on the guest's bill. */
    await db.query(`delete from pos_orders where id in (${mine}) and ticket_id is null`);
    await db.query(`update pos_orders set table_id = null, table_ref = 'was a test' where id in (${mine})`);
    await db.query("delete from pos_promotions where code like 'ITD%'");
    await db.query("delete from pos_numbered_addons where number = 947");
    await db.query("delete from pos_menu_items where name like $1", [`${TAG}%`]);
    await db.query("delete from pos_menu_categories where name like $1", [`${TAG}%`]);
    await db.query("delete from pos_sections where id = $1", [section]);
    await db.query("update pos_outlets set service_charge_pct = null where hotel_id = $1 and code = 'REST'", [hotel]);
    await db.query("update hotels set owner_allowance_monthly = null, owner_allowance_off_pct = null where id = $1", [hotel]);
    await db.query("delete from cashier_shifts where staff_id = any($1::uuid[])", [[gm, waiter]]);
    await db.query("delete from staff_hotels where staff_id = any($1::uuid[])", [[gm, waiter]]);
  } finally {
    await db.query("alter table pos_orders enable trigger pos_orders_joined_stays");
    await db.query("alter table stock_movements enable trigger stock_movements_append_only");
    await db.query("alter table vat_bills enable trigger vat_bills_immutable");
    await db.query("alter table pos_order_tenders enable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    await db.end();
  }
  await closePool();
});

const paise = (n: number) => Math.round(n * 100) / 100;

describe("who gives it, and what is refused", () => {
  it("the GM and the owner; a waiter is refused by the server, putting it on and taking it off", async () => {
    const o = await food("who");
    expect((await off(waiter, o, "Kofta", "percent", 10)).status).toBe(403);
    expect((await post(waiter, `/till/orders/${o.id}/lines/${line(o, "Kofta").id}/discount/clear`)).status).toBe(403);
    expect((await read(o.id)).discount).toBe(0);
    const given = await ok(await off(gm, o, "Kofta", "percent", 10));
    expect(line(given, "Kofta").discount).toEqual({ type: "percent", value: 10, amount: 40, reason: "Late from the kitchen", by: `${TAG} gm` });
    expect(line(given, "Roti").discount).toBeNull();
    expect((await ok(await off(owner, o, "Roti", "fixed", 25))).discount).toBe(65);
  });

  it("needs a reason, a figure, and no more than the item", async () => {
    const o = await food("refused");
    expect(await reason(await off(gm, o, "Kofta", "percent", 10, " "))).toMatch(/^Why is this discounted/);
    expect(await reason(await off(gm, o, "Kofta", "percent", 0))).toBe("How much is the discount?");
    expect(await reason(await off(gm, o, "Kofta", "percent", 101))).toBe("More than 100% is a refund, not a discount.");
    expect(await reason(await off(gm, o, "Kofta", "fixed", 400.5))).toBe(`₹400.5 is more than ${TAG} Kofta's ₹400.`);
    expect(await reason(await post(gm, `/till/orders/${o.id}/lines/999999999/discount`, { type: "percent", value: 5, reason: "x" })))
      .toBe("That line is struck, or is not here.");
    expect((await read(o.id)).discount).toBe(0);
    /* The whole item may go: ₹400 off a ₹400 line. */
    expect((await ok(await off(gm, o, "Kofta", "fixed", 400))).payable).toBe(105);
  });

  it("a waiter sends it to the GM, naming the item; approved, it goes on that item", async () => {
    const o = await food("asked");
    const ask = (body: Record<string, unknown>) => post(waiter, `/till/orders/${o.id}/requests`,
      { kind: "discount", type: "percent", value: 25, reason: "Cold when it came", ...body });
    expect(await reason(await ask({ lineId: "999999999" }))).toBe("That dish is struck, or is not on this bill.");
    expect(await reason(await ask({ lineId: line(o, "Roti").id, type: "fixed", value: 101 }))).toBe(`₹101.00 is more than ${TAG} Roti's ₹100.00.`);
    expect((await ask({ lineId: line(o, "Roti").id })).status).toBe(200);
    expect(await reason(await ask({ lineId: line(o, "Roti").id }))).toBe("This is already with the GM.");
    /* Another item, and the bill itself, are their own requests. */
    expect((await ask({ lineId: line(o, "Kofta").id })).status).toBe(200);
    expect((await ask({})).status).toBe(200);
    const list = (await (await call(gm, "GET", "/approvals?status=all")).json()) as { rows: { id: string; kind: string; detail: string | null }[] };
    const a = list.rows.find((x) => (x.detail ?? "").includes(`one item, 1 x ${TAG} Roti ₹100.00 - ${TAG} asked`))!;
    expect(a.detail).toContain("Discount 25% on one item");
    expect((await post(gm, `/approvals/${a.id}/approved`)).status).toBe(200);
    const after = await read(o.id);
    expect(line(after, "Roti").discount).toMatchObject({ amount: 25, by: `${TAG} gm`, reason: "Cold when it came (asked, approved)" });
    expect(line(after, "Kofta").discount).toBeNull();
    expect(after.discount).toBe(25);
  });
});

describe("the order of the arithmetic", () => {
  it("the item's, then the bill's on what is left, then the service charge, then the tax", async () => {
    const o = await food("order");
    await ok(await off(gm, o, "Kofta", "percent", 10));                      // 500 - 40 = 460
    await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular" })); // 46
    const b = await ok(await post(waiter, `/till/orders/${o.id}/service-charge`, { on: true, agreed: true }));    // 5% of 414
    expect(b).toMatchObject({ net: 500, discount: 86, serviceCharge: 20.7, taxable: 434.7, tax: 21.74, gross: 456.44 });
  });

  it("the other way round gives the same bill: a bill percentage follows, rupees stay as typed", async () => {
    const o = await food("round");
    expect((await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular" }))).discount).toBe(50);
    expect((await ok(await off(gm, o, "Kofta", "percent", 10))).discount).toBe(86);
    expect((await ok(await clear(o, "Kofta"))).discount).toBe(50);
    await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "fixed", value: 50, reason: "Regular" }));
    expect((await ok(await off(gm, o, "Kofta", "percent", 10))).discount).toBe(90);
    /* The bill's own cannot be more than what is left after the items'. */
    expect(await reason(await post(gm, `/till/orders/${o.id}/discount`, { type: "fixed", value: 461, reason: "Regular" })))
      .toBe("₹461 is more than this bill's ₹460. To give it free, use No charge (NC).");
    /* ₹50 off a bill whose items then come to ₹20 takes ₹20, never below nothing. */
    await ok(await off(gm, o, "Kofta", "percent", 100));
    const least = await ok(await off(gm, o, "Roti", "percent", 80));
    expect(least).toMatchObject({ net: 500, discount: 500, taxable: 0, payable: 0 });
  });

  it("food and alcohol: each under its own tax, and each paper its own items' discounts", async () => {
    const o = await mixed("liquor");
    await ok(await off(gm, o, "Kofta", "percent", 10));
    await ok(await off(gm, o, "Whisky", "fixed", 50));                       // 800 - 90 = 710
    await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular" })); // 71: 46 and 25
    await ok(await post(waiter, `/till/orders/${o.id}/service-charge`, { on: true, agreed: true }));
    const b = await ok(await post(waiter, `/till/orders/${o.id}/separate-bills`, { on: true }));
    expect(b).toMatchObject({ net: 800, discount: 161, taxable: 659.7, tax: 44.24, gross: 703.94 });
    expect(b.parts.food).toMatchObject({ net: 500, discount: 86, service: 20.7, taxable: 434.7, tax: 21.74 });
    expect(b.parts.liquor).toMatchObject({ net: 300, discount: 75, service: 0, taxable: 225, tax: 22.5 });
    /* Paid by card: the VAT bill is the liquor paper, to the paisa. */
    await ok(await post(owner, `/till/orders/${o.id}/settle`, { method: "card" }));
    const [v] = await sql<{ taxable: string; vat: string }>(
      "select sum(taxable)::text as taxable, sum(tax)::text as vat from app.pos_order_by_tax($1) where tax_scheme = 'vat'", [o.id]);
    expect([Number(v!.taxable), Number(v!.vat)]).toEqual([225, 22.5]);
  });

  it("a coupon is on what is left, and so is its least bill, when it goes on and when the bill is paid", async () => {
    const coupon = (code: string, minBill: number) => post(gm, "/till/promotions",
      { code, name: `${TAG} ${code}`, kind: "percent", value: 10, coupon: { from: day, to: day, minBill } });
    expect((await coupon("ITDONE", 400)).status).toBe(200);
    expect((await coupon("ITDBIG", 480)).status).toBe(200);
    const o = await food("coupon");
    await ok(await off(gm, o, "Kofta", "percent", 10));
    expect(await reason(await post(gm, `/till/orders/${o.id}/promotion`, { code: "ITDBIG" })))
      .toBe(`${TAG} ITDBIG is for a bill of at least ₹480; this one is ₹460.`);
    await expect(sql("update pos_orders set promotion_id = (select id from pos_promotions where code = 'ITDBIG') where id = $1", [o.id]))
      .rejects.toThrow(/needs a bill of at least/);
    expect((await ok(await post(gm, `/till/orders/${o.id}/promotion`, { code: "ITDONE" }))).discount).toBe(86);
    await ok(await off(gm, o, "Kofta", "percent", 50));                      // 300 left
    expect(await reason(await post(waiter, `/till/orders/${o.id}/settle`, { method: "card" })))
      .toBe(`${TAG} ITDONE is for a bill of at least ₹400; this one is now ₹300. Take the coupon off, or add to the bill.`);
  });
});

describe("what happens to the line after", () => {
  it("fewer keeps it and it shrinks; one more is a new line at full price", async () => {
    const o = await food("qty");
    await ok(await off(gm, o, "Kofta", "fixed", 250));
    const qty = (o2: Order, n: number) => post(waiter, `/till/orders/${o.id}/lines/${line(o2, "Kofta").id}/qty`, { qty: n });
    const one = await ok(await qty(o, 1));                                   // a ₹200 line: ₹250 off is ₹200
    expect(line(one, "Kofta").discount!.amount).toBe(200);
    const two = await ok(await qty(one, 2));
    const koftas = two.lines.filter((l) => l.name === `${TAG} Kofta` && !l.voided);
    expect(koftas.map((l) => [l.qty, l.discount?.amount ?? 0]).sort()).toEqual([[1, 0], [1, 200]]);
    expect(two.discount).toBe(200);
    /* Tapped on the menu it joins the full-price line, never the discounted one. */
    const three = await ok(await post(waiter, `/till/orders/${o.id}/lines`, { itemId: kofta, qty: 1 }));
    expect(three.lines.filter((l) => l.name === `${TAG} Kofta` && !l.voided).map((l) => l.qty).sort()).toEqual([1, 2]);
    expect(three.discount).toBe(200);
  });

  it("struck, its discount goes with it; after the kitchen has it, fewer still follows", async () => {
    const o = await food("struck");
    await ok(await off(gm, o, "Kofta", "percent", 50));
    await ok(await off(gm, o, "Roti", "fixed", 30));
    const struck = await ok(await post(waiter, `/till/orders/${o.id}/lines/${line(o, "Roti").id}/void`));
    expect(struck).toMatchObject({ net: 400, discount: 200 });
    await ok(await post(waiter, `/till/orders/${o.id}/kot`));
    const fewer = await ok(await post(gm, `/till/orders/${o.id}/lines/${line(o, "Kofta").id}/qty`, { qty: 1, reason: "One came back" }));
    expect(fewer).toMatchObject({ net: 200, discount: 100, payable: 105 });
  });

  it("add-ons: those priced into the dish are in its discount, one on a line of its own is not; customise says take it off first", async () => {
    const o = await food("addons");
    const id = line(o, "Roti").id;
    await ok(await post(waiter, `/till/orders/${o.id}/lines/${id}/numbered-addons`, { numberedAddons: [{ id: addon, qty: 1 }] }));
    const with1 = await ok(await post(waiter, `/till/orders/${o.id}/lines/${id}/extras`, { extras: [{ name: "Papad", price: 40, qty: 1 }] }));
    const roti1 = with1.lines.find((l) => l.id === id)!;
    expect(roti1.unitPrice).toBe(160);
    const b = await ok(await post(gm, `/till/orders/${o.id}/lines/${id}/discount`, { type: "percent", value: 50, reason: "Burnt" }));
    expect(b.discount).toBe(80);
    expect(await reason(await post(waiter, `/till/orders/${o.id}/lines/${id}/numbered-addons`, { numberedAddons: [] })))
      .toBe(`${TAG} Roti has a discount. Take it off, customise the dish, then give the discount again.`);
    /* The papad's own. */
    const papad = b.lines.find((l) => l.parentLineId === id)!;
    expect((await ok(await post(gm, `/till/orders/${o.id}/lines/${papad.id}/discount`, { type: "fixed", value: 10, reason: "Burnt" }))).discount).toBe(90);
  });

  it("moves with its table, and joins with its line", async () => {
    const o = await food("", { tableId: table["A"]! });
    await ok(await off(gm, o, "Kofta", "percent", 10));
    await ok(await post(waiter, `/till/orders/${o.id}/move`, { tableId: table["B"] }));
    expect(await read(o.id)).toMatchObject({ net: 500, discount: 40 });
    const other = await food("", { tableId: table["C"]! });
    await ok(await off(gm, other, "Roti", "fixed", 60));
    const res = await post(waiter, `/till/orders/${o.id}/join`, { tableId: table["C"] });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(o.id)).toMatchObject({ net: 1000, discount: 100, taxable: 900, tax: 45 });
  });
});

describe("paid, given free, charged", () => {
  it("part cash and part card, rounded; then paid, it never changes", async () => {
    const o = await food("part");
    await ok(await off(gm, o, "Kofta", "fixed", 33.33));                     // 466.67 + 23.33 = 490.00
    const b = await read(o.id);
    expect(b).toMatchObject({ taxable: 466.67, tax: 23.33, payable: 490 });
    const paid = await ok(await post(waiter, `/till/orders/${o.id}/settle`,
      { tenders: [{ method: "cash", amount: 200 }, { method: "card", amount: 290 }] }));
    expect(paid).toMatchObject({ status: "settled", discount: 33.33, payable: 490 });
    expect(await reason(await off(gm, o, "Kofta", "percent", 50))).toBe("This order is settled and cannot be changed.");
    expect(await reason(await clear(o, "Kofta"))).toBe("This order is settled and cannot be changed.");
    await expect(sql("update pos_order_lines set discount_value = 1 where id = $1", [line(o, "Kofta").id])).rejects.toThrow();
    expect(await read(o.id)).toMatchObject({ discount: 33.33, payable: 490 });
  });

  it("cash is taken to the rupee, on what the discount left", async () => {
    const o = await food("cash");
    await ok(await off(gm, o, "Roti", "percent", 15));                       // 485 + 24.25 = 509.25
    const paid = await ok(await post(waiter, `/till/orders/${o.id}/settle`, { method: "cash" }));
    expect(paid).toMatchObject({ gross: 509.25, roundOff: -0.25, payable: 509 });
  });

  it("NC keeps the value at menu prices", async () => {
    const o = await food("nc");
    await ok(await off(gm, o, "Kofta", "percent", 50));
    const nc = await ok(await post(gm, `/till/orders/${o.id}/no-charge`, { reason: "Owner's guest" }));
    expect(nc).toMatchObject({ status: "no_charge", net: 500 });
  });

  it("the owner's allowance asks for the discount to come off first, as for the bill's", async () => {
    await sql("update hotels set owner_allowance_monthly = 5000, owner_allowance_off_pct = 20 where id = $1", [hotel]);
    const o = await food("allowance");
    await ok(await off(gm, o, "Kofta", "percent", 50));
    const res = await post(gm, `/till/orders/${o.id}/settle`, { method: "allowance", rest: { method: "cash" } });
    expect(res.status).toBe(409);
    expect(await reason(res)).toMatch(/[Cc]lear the discount/);
    expect((await read(o.id)).status).toBe("open");
  });

  it("charged to a room, the guest's bill takes exactly what is left", async () => {
    const o = await mixed("room");
    await ok(await off(gm, o, "Kofta", "percent", 10));
    await ok(await off(gm, o, "Whisky", "fixed", 50));                       // 460 + 23, 250 + 25
    const { rooms } = (await (await call(waiter, "GET", "/till/rooms")).json()) as { rooms: { room: string; folioId: string }[] };
    const onFolio = async () => Number((await sql<{ due: string }>(
      `select coalesce(sum(amount + tax_amount), 0)::text as due from folio_postings where folio_id = $1`, [rooms[0]!.folioId]))[0]!.due);
    const before = await onFolio();
    const paid = await ok(await post(waiter, `/till/orders/${o.id}/settle`, { method: "room", room: rooms[0]!.room, folioId: rooms[0]!.folioId }));
    expect(paid.payable).toBe(758);
    expect(paise((await onFolio()) - before)).toBe(758);
  });
});

/* OTHER CHARGES (the owner, 28 December: "some additional charges in the total
   billing"): a named charge on the bill, taxed as the food, never on a KOT,
   and never the service charge by another name. */
describe("a charge added to the bill", () => {
  const add = (who: string, o: Order, name: unknown, amount: unknown) => post(who, `/till/orders/${o.id}/charges`, { name, amount });

  it("goes on as its own line, taxed as the food, with who added it; blank words, no amount and a service charge are refused", async () => {
    const o = await food("charge");
    for (const [name, amount, why] of [["  ", 100, /What is the charge for/], ["x".repeat(41), 100, /40 letters/],
      ["Decoration", 0, /amount in rupees/], ["Decoration", -5, /amount in rupees/], ["Decoration", "500", /amount in rupees/],
      ["Service charge", 50, /only when the guest agrees/], ["SERVICE  CHARGES 10%", 50, /only when the guest agrees/],
      ["service-charge", 50, /only when the guest agrees/]] as const) {
      const res = await add(waiter, o, name, amount);
      expect(res.status, String(name)).toBe(409);
      expect(await reason(res)).toMatch(why);
    }
    expect((await read(o.id)).net).toBe(500);
    const now = await ok(await add(waiter, o, ` ${TAG}  Decoration `, 500));
    expect(line(now, "Decoration")).toMatchObject({ qty: 1, unitPrice: 500, packing: true, addedBy: `${TAG} waiter`, kotStatus: "pending" });
    expect([now.net, now.taxable, now.tax, now.payable]).toEqual([1000, 1000, 50, 1050]);
  });

  it("is never on a KOT, before or after the dishes go; and the waiter takes it off without a manager", async () => {
    const o = await food("charge kot");
    await ok(await add(waiter, o, `${TAG} Decoration`, 500));
    const sent = (await ok(await post(waiter, `/till/orders/${o.id}/kot`))) as Order & { sent: number; kotNo: number };
    expect(sent.sent).toBe(2);
    const slip = await (await call(gm, "GET", `/till/orders/${o.id}/kot/${sent.kotNo}`)).text();
    expect(slip).toContain(`${TAG} Kofta`);
    expect(slip).not.toContain("Decoration");
    const again = await post(waiter, `/till/orders/${o.id}/kot`);
    expect([again.status, await reason(again)]).toEqual([409, expect.stringMatching(/already with the kitchen/)]);
    const at = `/till/orders/${o.id}/lines/${line(await read(o.id), "Decoration").id}`;
    const more = await post(waiter, `${at}/qty`, { qty: 2 });
    expect([more.status, await reason(more)]).toEqual([409, expect.stringMatching(/A charge has no quantity/)]);
    expect((await post(waiter, `${at}/numbered-addons`, { numberedAddons: [{ id: addon, qty: 1 }] })).status).toBe(409);
    const gone = await ok(await post(waiter, `/till/orders/${o.id}/lines/${line(await read(o.id), "Decoration").id}/void`));
    expect([gone.net, gone.payable]).toEqual([500, 525]);
  });

  it("takes its share of the bill's discount, none of its own, and is on the food paper of separate bills", async () => {
    const o = await mixed("charge apart");
    await ok(await add(gm, o, `${TAG} Decoration`, 200));
    const own = await off(gm, await read(o.id), "Decoration", "percent", 10);
    expect([own.status, await reason(own)]).toEqual([409, expect.stringMatching(/is a charge, not an item/)]);
    const now = await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular" }));
    expect([now.net, now.discount]).toEqual([1000, 100]);
    expect([now.parts.food.net, now.parts.food.taxable, now.parts.liquor.net]).toEqual([700, 630, 300]);
    expect(paise(now.parts.food.tax + now.parts.liquor.tax)).toBe(now.tax);
  });

  it("two bills with a charge each join, and a parcel's packing charge still goes on beside one", async () => {
    await sql("update pos_orders set table_id = null where table_id = any($1::uuid[])", [Object.values(table)]);
    const [a, b] = [await food("ca", { tableId: table["A"]! }), await food("cb", { tableId: table["C"]! })];
    await ok(await add(gm, a, `${TAG} Decoration`, 500));
    await ok(await add(gm, b, `${TAG} Cake cutting`, 250));
    await ok(await post(gm, `/till/orders/${a.id}/join`, { tableId: table["C"] }));
    expect((await read(a.id)).net).toBe(1750);

    await sql("update pos_outlets set packing_charge = 20 where hotel_id = $1 and code = 'REST'", [hotel]);
    try {
      const p = await food("charge parcel");
      await sql("update pos_orders set order_type = 'takeaway' where id = $1", [p.id]);
      await ok(await add(gm, p, `${TAG} Decoration`, 500));
      await ok(await post(gm, `/till/orders/${p.id}/kot`));
      expect((await read(p.id)).net).toBe(1020);
    } finally { await sql("update pos_outlets set packing_charge = null where hotel_id = $1 and code = 'REST'", [hotel]); }
  });

  it("paid, it is under Other charges in Item sales and the Manager report, and cannot be added or taken off after", async () => {
    const o = await food("charge paid");
    await ok(await add(gm, o, `${TAG} Decoration`, 500));
    expect((await ok(await post(gm, `/till/orders/${o.id}/settle`, { method: "card" }))).payable).toBe(1050);
    expect((await add(gm, o, "Late", 10)).status).toBe(409);
    expect((await post(gm, `/till/orders/${o.id}/lines/${line(await read(o.id), "Decoration").id}/void`)).status).toBe(409);

    type Rows = { sections: { key: string; rows: { kind: string; cells: Record<string, unknown> }[] }[] };
    const items = (await (await call(gm, "GET", `/reports/item-sales?from=${day}&asOn=${day}`)).json()) as Rows;
    const rows = items.sections.find((s) => s.key === "item-sales-items")!.rows;
    const at = rows.findIndex((r) => r.kind === "band" && String(r.cells["item"]).endsWith(", Other charges"));
    expect(rows[at + 1]!.cells).toMatchObject({ item: `${TAG} Decoration`, qty: 1, gross: 500, discount: 0, net: 500 });
    const manager = (await (await call(gm, "GET", `/reports/manager?asOn=${day}`)).json()) as Rows;
    expect(manager.sections.flatMap((s) => s.rows).find((r) => r.cells["label"] === "Category - Other charges")!.cells["today"]).toBe(500);
  });

  it("goes by the food's HSN/SAC code on the GSTR-1, never as a dish with none (packing charges too)", async () => {
    const had = await sql<{ sac_code: string }>("select sac_code from tax_sac where hotel_id = $1 and kind = 'restaurant'", [hotel]);
    if (!had[0]) await sql("insert into tax_sac (hotel_id, kind, sac_code) values ($1, 'restaurant', '996331')", [hotel]);
    const code = had[0]?.sac_code ?? "996331";
    const summary = async () => {
      const doc = (await (await call(owner, "GET", `/reports/gstr-1?month=${day.slice(0, 7)}`)).json()) as
        { sections: { key: string; rows: { cells: Record<string, unknown> }[] }[] };
      return Number(doc.sections.find((s) => s.key === "hsn-b2c")!.rows
        .find((r) => r.cells["sac"] === code && Number(r.cells["rt"]) === 5)?.cells["txval"] ?? 0);
    };
    try {
      const before = await summary();
      const o = await food("charge sac");
      await ok(await add(gm, o, `${TAG} Decoration`, 500));
      await ok(await post(gm, `/till/orders/${o.id}/settle`, { method: "card" }));
      expect(paise((await summary()) - before)).toBe(1000);
    } finally { if (!had[0]) await sql("delete from tax_sac where hotel_id = $1 and kind = 'restaurant'", [hotel]); }
  });

  it("given free, its value is in the NC bill's", async () => {
    const o = await food("charge nc");
    await ok(await add(gm, o, `${TAG} Decoration`, 500));
    await ok(await post(gm, `/till/orders/${o.id}/no-charge`, { reason: "The owner's guest" }));
    const doc = (await (await call(gm, "GET", `/reports/item-sales?from=${day}&asOn=${day}&mode=group`)).json()) as
      { sections: { key: string; rows: { cells: Record<string, unknown> }[] }[] };
    expect(doc.sections.find((s) => s.key === "item-sales-nc")!.rows.find((r) => r.cells["category"] === "Other charges")!.cells["value"]).toBe(500);
  });
});

describe("the reports tie", () => {
  type Cells = Record<string, string | number | null>;
  type Doc = { sections: { key: string; rows: { kind: string; cells: Cells }[] }[] };
  const doc = async (key: string) => {
    const res = await call(gm, "GET", `/reports/${key}?from=${day}&asOn=${day}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Doc;
  };
  const items = async () => {
    const rows = (await doc("item-sales")).sections.find((s) => s.key === "item-sales-items")!.rows;
    const of = (n: string) => rows.find((r) => r.kind === "row" && r.cells["item"] === `${TAG} ${n}`)?.cells ?? { qty: 0, gross: 0, discount: 0, net: 0 };
    return { kofta: of("Kofta"), roti: of("Roti") };
  };

  it("Item sales puts it on that item alone, and shares out only the bill's own", async () => {
    const before = await items();
    const o = await food("report");
    await ok(await off(gm, o, "Kofta", "percent", 50));                      // 200 off; 300 left: 200 and 100
    await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "fixed", value: 30, reason: "Regular" })); // 20 and 10
    await ok(await post(waiter, `/till/orders/${o.id}/settle`, { method: "card" }));
    const after = await items();
    const moved = (k: "kofta" | "roti", c: string) => Math.round((Number(after[k][c]) - Number(before[k][c])) * 100) / 100;
    expect([moved("kofta", "gross"), moved("kofta", "discount"), moved("kofta", "net")]).toEqual([400, 220, 180]);
    expect([moved("roti", "gross"), moved("roti", "discount"), moved("roti", "net")]).toEqual([100, 10, 90]);
  });

  it("the Manager report, Item sales, the GST register, Bill history and Close restaurant day agree to the paisa", async () => {
    const [t] = await sql<{ discount: string; gst: string }>(
      `select sum(r.discount)::text as discount, sum(r.tax) filter (where r.tax_scheme = 'gst')::text as gst
         from pos_orders o cross join lateral app.pos_order_by_tax(o.id) r
        where o.hotel_id = $1 and o.status = 'settled' and o.business_date = $2::date`, [hotel, day]);
    const discount = Number(t!.discount);
    const total = (await doc("item-sales")).sections.find((s) => s.key === "item-sales-summary")!.rows.filter((r) => r.kind === "total").at(-1)!;
    expect(Number(total.cells["discount"])).toBe(discount);
    const manager = (await (await call(gm, "GET", `/reports/manager?asOn=${day}`)).json()) as Doc;
    const today = manager.sections.flatMap((s) => s.rows).filter((r) => r.cells["label"] === "Discount")
      .reduce((s, r) => s + Number(r.cells["today"] ?? 0), 0);
    expect(-today).toBeCloseTo(discount, 2);
    const night = (await doc("night-audit")).sections.find((s) => s.key === "pos-summary")!.rows.filter((r) => r.kind === "total").at(-1)!.cells;
    const [own] = await sql<{ d: string }>(`select sum(app.pos_order_item_discount(id))::text as d from pos_orders
       where hotel_id = $1 and status = 'settled' and business_date = $2::date`, [hotel, day]);
    expect(Number(own!.d)).toBeGreaterThan(0);
    expect(night["itemDiscount"], "the Night audit report's own column").toBe(-Number(own!.d));
    expect(paise(Number(night["itemDiscount"]) + Number(night["orderDiscount"]))).toBe(-discount);
    /* What Finalize says the restaurant took, by the bills' own sums (NA-17). */
    const [bills] = await sql<{ net: string; tax: string }>(
      `select sum(r.taxable)::text as net, sum(r.tax)::text as tax
         from pos_orders o cross join lateral app.pos_order_by_tax(o.id) r
        where o.hotel_id = $1 and o.status = 'settled' and o.business_date = $2::date`, [hotel, day]);
    const db = new (await import("pg")).default.Client({ connectionString: SUPER });
    await db.connect();
    try {
      expect(await restaurantTakings(db as never, hotel, day)).toMatchObject({ net: Number(bills!.net), tax: Number(bills!.tax) });
    } finally { await db.end(); }
    const [end] = await sql<{ d: string }>(
      `select sum(s.discount_given)::text as d from pos_outlets ou, app.pos_day_summary(ou.id, $2::date) s where ou.hotel_id = $1`, [hotel, day]);
    expect(Number(end!.d)).toBe(discount);
    const [mine] = await sql<{ id: string; no: string; taxable: string }>(
      `select o.id::text, o.order_no as no, (select sum(taxable) from app.pos_order_by_tax(o.id))::text as taxable
         from pos_orders o where o.table_ref = $1`, [`${TAG} report`]);
    const register = (await (await call(gm, "GET", `/reports/gst-sales?from=${day}&to=${day}`)).json()) as
      { restaurant: { number: string; taxable: number }[] };
    expect(register.restaurant.find((r) => r.number === mine!.no)!.taxable).toBe(Number(mine!.taxable));
    const history = (await (await call(gm, "GET", `/till/bills?date=${day}`)).json()) as { bills: { id: string; total?: number; payable?: number }[] };
    const b = history.bills.find((x) => x.id === mine!.id)!;
    expect(b.payable ?? b.total).toBe((await read(mine!.id)).payable);
  });
});

/* A CHARGE WITH NO TAX (the owner, 30 December: "tax should not be applied on
   that ... it's their discretion"; 354): a service charge the guest agreed to,
   the Excise one day liquor permit. The exact rupees typed: no tax, no part of
   the bill's discount or coupon, no percentage service charge on it. */
describe("a charge with no tax", () => {
  const add = (who: string, o: Order, name: string, amount: number, more: object = { taxed: false }) =>
    post(who, `/till/orders/${o.id}/charges`, { name, amount, ...more });
  type Lined = Order & { lines: (Line & { taxScheme: string; taxRate: number })[]; taxes: { scheme: string; rate: number; tax: number }[] };

  it("adds exactly its rupees; the till may still choose GST, and one that says nothing (an open till from before) is taxed", async () => {
    const o = await food("untaxed");
    const now = await ok(await add(waiter, o, `${TAG} Liquor permit`, 100)) as Lined;
    expect(now.lines.find((l) => l.name === `${TAG} Liquor permit`)).toMatchObject({ taxScheme: "none", taxRate: 0, unitPrice: 100, packing: true });
    expect([now.net, now.tax, now.payable, now.taxes]).toEqual([600, 25, 625, [{ scheme: "gst", rate: 5, tax: 25 }]]);
    const taxed = await ok(await add(waiter, o, `${TAG} Cake`, 100, { taxed: true }));
    expect([taxed.net, taxed.tax, taxed.payable]).toEqual([700, 30, 730]);
    const old = await ok(await add(waiter, o, `${TAG} Hall`, 100, {}));
    expect([old.net, old.tax, old.payable]).toEqual([800, 35, 835]);
    expect((await add(waiter, o, `${TAG} Odd`, 100, { taxed: "no" })).status).toBe(409);
    /* The waiter takes it off, no manager. */
    const id = line(old, "Liquor permit").id;
    await ok(await post(waiter, `/till/orders/${o.id}/lines/${id}/void`, { reason: "Not wanted" }));
    expect((await read(o.id)).payable).toBe(735);
  });

  it("a service charge needs the guest's yes, and the bill says it is voluntary", async () => {
    const o = await food("svc untaxed");
    const no = await add(waiter, o, "Service charge", 50);
    expect([no.status, await reason(no)]).toEqual([409, expect.stringMatching(/only when the guest agrees/)]);
    const now = await ok(await add(waiter, o, "Service charge", 50, { taxed: false, agreed: true }));
    expect(now.lines.map((l) => l.name)).toContain("Service charge (voluntary)");
    expect([now.tax, now.payable]).toEqual([25, 575]);
  });

  it("no bill discount, coupon sum or percentage service charge is on it", async () => {
    const o = await mixed("untaxed discount");
    await ok(await add(waiter, o, `${TAG} Permit`, 200));
    /* 10% of 800, never of 1,000: food 450 + 22.50, drink 270 + 27, the permit 200. */
    const b = await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular guest" }));
    expect([b.discount, b.tax, b.gross]).toEqual([80, 49.5, 969.5]);
    /* 5% on the food's 450 alone: 22.50, and its GST. */
    const s = await ok(await post(waiter, `/till/orders/${o.id}/service-charge`, { on: true, agreed: true }));
    expect([s.serviceCharge, s.tax, s.gross]).toEqual([22.5, 50.63, 993.13]);
    /* The two papers add up, the permit whole on the Food bill. */
    expect(s.parts.food.taxable + s.parts.food.tax + s.parts.liquor.taxable + s.parts.liquor.tax).toBeCloseTo(993.13, 2);
    expect(s.parts.food).toMatchObject({ net: 700, discount: 50, service: 22.5 });
    const over = await post(gm, `/till/orders/${o.id}/discount`, { type: "fixed", value: 801, reason: "Too much" });
    expect([over.status, await reason(over)]).toEqual([409, expect.stringMatching(/more than this bill's ₹800/)]);
    /* A discount of the whole of the rest leaves the permit to pay. */
    await ok(await post(waiter, `/till/orders/${o.id}/service-charge`, { on: false }));
    const all = await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 100, reason: "On the house" }));
    expect([all.tax, all.gross]).toEqual([0, 200]);
    expect((await post(gm, `/till/orders/${o.id}/lines/${line(all, "Permit").id}/discount`, { type: "percent", value: 10, reason: "No" })).status).toBe(409);
  });

  it("the owner's allowance: its % off comes off the dishes, never the charge", async () => {
    await sql("update hotels set owner_allowance_monthly = 0, owner_allowance_off_pct = 20 where id = $1", [hotel]);
    const o = await food("untaxed allowance");
    await ok(await add(waiter, o, `${TAG} Permit`, 100));
    /* 20% off all of 625 is 125 with its tax: 119.05 off the 500, so 380.95 + 19.05 + 100. */
    const plan = (await (await call(gm, "GET", `/till/orders/${o.id}/owner-allowance`)).json()) as { before: number; discountNet: number; after: number };
    expect(plan).toMatchObject({ before: 625, discountNet: 119.05, after: 500 });
  });

  it("alone on a bill it can be paid, and there is nothing to discount", async () => {
    const { id } = await ok(await post(owner, "/till/orders", { outlet: "REST", table: `${TAG} alone` }));
    const o = await ok(await add(waiter, { id } as Order, `${TAG} Permit`, 150));
    const d = await post(gm, `/till/orders/${id}/discount`, { type: "percent", value: 10, reason: "None" });
    expect([d.status, await reason(d)]).toEqual([409, expect.stringMatching(/nothing on this order to discount/)]);
    expect([o.tax, o.payable]).toEqual([0, 150]);
    expect(await ok(await post(owner, `/till/orders/${id}/settle`, { method: "upi" }))).toMatchObject({ status: "settled", payable: 150 });
  });

  it("paid, Item sales gives it none of the bill's discount, and the GST report says it apart and taxes nothing", async () => {
    const doc = async (key: string, q: string) => (await (await call(gm, "GET", `/reports/${key}?${q}`)).json()) as {
      footnotes: string[]; sections: { key: string; rows: { cells: Record<string, unknown> }[] }[] };
    const gst = () => doc("gstr-1", `month=${day.slice(0, 7)}`);
    const said = (d: { footnotes: string[] }) => Number((/^₹([\d,.]+) of charges/.exec(d.footnotes[0]!)?.[1] ?? "0").replace(/,/g, ""));
    const b2cs = (d: Awaited<ReturnType<typeof gst>>) => JSON.stringify(d.sections.map((s) => s.rows.filter((r) => Number(r.cells["rate"]) === 0)));
    const before = await gst();
    const o = await food("untaxed paid");
    await ok(await add(waiter, o, `${TAG} Permit paid`, 200));
    await ok(await post(gm, `/till/orders/${o.id}/discount`, { type: "percent", value: 10, reason: "Regular" }));
    await ok(await post(owner, `/till/orders/${o.id}/settle`, { method: "cash" }));
    const rows = (await doc("item-sales", `from=${day}&asOn=${day}`)).sections.flatMap((s) => s.rows);
    const row = rows.find((r) => String(r.cells["item"]).includes(`${TAG} Permit paid`))!;
    expect(Number(row.cells["discount"] ?? 0)).toBe(0);
    const after = await gst();
    expect(said(after) - said(before)).toBeCloseTo(200, 2);
    expect(b2cs(after)).toBe(b2cs(before));
  });

  it("charged to a room it is its own line, no tax, on the guest's bill and on no GST invoice total", async () => {
    const { rooms } = (await (await call(waiter, "GET", "/till/rooms")).json()) as { rooms: { room: string; folioId: string }[] };
    const o = await food("untaxed room");
    await ok(await add(waiter, o, `${TAG} Permit room`, 120));
    expect((await ok(await post(waiter, `/till/orders/${o.id}/settle`, { method: "room", room: rooms[0]!.room, folioId: rooms[0]!.folioId }))).payable).toBe(645);
    const posted = await sql<{ description: string; amount: string; tax_rate: string; tax_amount: string; tax_scheme: string }>(
      `select description, amount::text, tax_rate::text, tax_amount::text, tax_scheme from folio_postings
        where hotel_id = $1 and description like '%' || $2 || '%' order by tax_scheme`, [hotel, o.orderNo]);
    expect(posted.map((p) => [p.tax_scheme, Number(p.amount), Number(p.tax_amount)])).toEqual([["gst", 500, 25], ["none", 120, 0]]);
    expect(posted[1]!.description).toContain(`no tax: ${TAG} Permit room`);
  });

  it("the database keeps 'none' for a charge at 0, whoever writes the row", async () => {
    const o = await food("untaxed db");
    const put = (scheme: string, rate: number, charge: boolean) => sql(
      `insert into pos_order_lines (hotel_id, order_id, name, qty, unit_price, tax_rate, tax_scheme, added_by, packing, charge)
       values ($1, $2, 'X', 1, 50, $3, $4, $5, $6, $6)`, [hotel, o.id, rate, scheme, waiter, charge]);
    await expect(put("none", 0, false)).rejects.toThrow(/tax_scheme_known/);
    await expect(put("none", 5, true)).rejects.toThrow(/tax_scheme_known/);
    await put("none", 0, true);
  });
});
