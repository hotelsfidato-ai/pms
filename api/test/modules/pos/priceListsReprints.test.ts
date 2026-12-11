import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 44, LANE POS2 (migrations 328, 329)

   A HOME DELIVERY PRICE (329). An area rings the list it picks; a dish
   with no delivery price is REFUSED there - never rung at zero, never at
   its menu price - and a blank or a 0 typed is no price. A bill on no
   table rings its outlet's list. Existing dishes keep their one price.

   A DUPLICATE SAYS WHY (328). Restaurant setup's list is never emptied
   and only its people change it; the Duplicate prints report reads every
   paid bill printed again, with who and why. (The refusal of a duplicate
   without a reason: kotSection.test.ts, "the bill printer".)

   Settling ticked bills together is the screen's (the Till's one settle,
   per bill): src/modules/pos/unsettledBills.test.tsx.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "PL44";
const OUTLET = "PL44-R";
let outletId = "";
let owner = "";
let waiter = "";
let categoryId = "";
let sectionId = "";
/* One table per test: a table holds one open bill. */
let tables: string[] = [];
const dish: Record<string, string> = {};
const orders: string[] = [];

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;

async function openOn(table?: string, outlet = "REST"): Promise<string> {
  const res = await call(owner, "POST", "/till/orders",
    table ? { outlet, tableId: table } : { outlet, parcel: { name: `${TAG} parcel` } });
  expect(res.status, await res.clone().text()).toBe(200);
  const id = ((await res.json()) as { id: string }).id;
  orders.push(id);
  return id;
}
const ring = (orderId: string, itemId: string, variationId?: string) =>
  call(owner, "POST", `/till/orders/${orderId}/lines`, { itemId, ...(variationId ? { variationId } : {}) });
const rung = async (orderId: string) => (await sql<{ name: string; unit_price: string }>(
  "select name, unit_price::text from pos_order_lines where order_id = $1 order by id", [orderId]))
  .map((l) => `${l.name.replace(`${TAG} `, "")} ${l.unit_price}`);

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const [s] = await sql<{ id: string }>(
    `insert into staff (email, full_name) values ('pl44-waiter@fidato.in', '${TAG} Waiter')
     on conflict (email) do update set is_active = true returning id::text`);
  waiter = s!.id;
  await sql(
    `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'pos' from hotels where code = '5EL'
     on conflict (staff_id, hotel_id) do update set role = excluded.role`, [waiter]);

  categoryId = ((await (await call(owner, "POST", "/till/menu/categories", { name: `${TAG} section` })).json()) as
    { id: string }).id;
  for (const name of ["Thali", "Lassi", "Biryani"]) {
    const res = await call(owner, "POST", "/till/menu/items", { categoryId, name: `${TAG} ${name}`, price: "300", taxRate: 5 });
    expect(res.status, await res.clone().text()).toBe(200);
    dish[name] = ((await res.json()) as { id: string }).id;
  }
  const v = await call(owner, "PUT", `/till/menu/items/${dish["Biryani"]}/variations`, { types: [{ kind: "size", choices: [
    { label: "Half", price: "180", delivery: "210" }, { label: "Full", price: "320" }] }] });
  expect(v.status, await v.clone().text()).toBe(200);

  outletId = (await sql<{ id: string }>(
    `insert into pos_outlets (hotel_id, code, name, category, staff_id)
     select id, '${OUTLET}', '${TAG} Outlet', 'food', $1 from hotels where code = '5EL' returning id::text`, [owner]))[0]!.id;
  expect((await call(owner, "POST", "/till/setup/sections", { name: `${TAG} Delivery` })).status).toBe(200);
  sectionId = (await sql<{ id: string }>("select id::text from pos_sections where name = $1", [`${TAG} Delivery`]))[0]!.id;
  const t = await call(owner, "POST", `/till/setup/sections/${sectionId}/tables`, { prefix: TAG, from: "1", to: "3", seats: "" });
  expect(t.status, await t.clone().text()).toBe(200);
  tables = (await sql<{ id: string }>("select id::text from pos_tables where section_id = $1 order by label", [sectionId]))
    .map((r) => r.id);
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("delete from pos_bill_prints where order_id = any($1::uuid[])", [orders]);
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders disable trigger pos_order_tenders_no_delete_settled");
    try {
      await db.query("delete from pos_order_lines where order_id = any($1::uuid[])", [orders]);
      await db.query("delete from pos_order_tenders where order_id = any($1::uuid[])", [orders]);
    } finally {
      await db.query("alter table pos_order_tenders enable trigger pos_order_tenders_no_delete_settled");
      await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    }
    await db.query("delete from pos_orders where id = any($1::uuid[])", [orders]);
    await db.query("delete from pos_outlets where id = $1", [outletId]);
    await db.query("delete from pos_tables where section_id = $1", [sectionId]);
    await db.query("delete from pos_sections where id = $1", [sectionId]);
    await db.query("delete from pos_item_variations where item_id = any($1::uuid[])", [Object.values(dish)]);
    await db.query("delete from pos_menu_items where category_id = $1", [categoryId]);
    await db.query("delete from pos_menu_categories where id = $1", [categoryId]);
    await db.query(`update pos_outlets set reprint_reasons = '{"Guest asked","Printer jam","Lost copy"}'
                     where hotel_id = (select id from hotels where code = '5EL')`);
    await db.query("delete from staff_hotels where staff_id = $1", [waiter]);
  } finally { await db.end(); }
  await closePool();
});

describe("a Home delivery price (329)", () => {
  it("is typed above zero; a blank clears it to none, and a 0 is refused", async () => {
    const set = (price: unknown, who = owner) => call(who, "POST", `/till/menu/items/${dish["Thali"]}/delivery-price`, { price });
    expect((await set("350", waiter)).status, "a waiter does not change the menu").toBe(403);
    expect(await reason(await set("0"))).toBe("A Home delivery price is a figure above 0, or left empty for none - never 0.");
    expect((await set("350")).status).toBe(200);
    expect((await set("")).status).toBe(200);
    expect((await sql<{ p: string | null }>("select delivery_price::text as p from pos_menu_items where id = $1",
      [dish["Thali"]]))[0]!.p).toBeNull();
    expect((await set("350")).status).toBe(200);
  });

  it("an area on the menu price rings the dish's one price, as before", async () => {
    const order = await openOn(tables[0]);
    expect((await ring(order, dish["Thali"]!)).status).toBe(200);
    expect((await ring(order, dish["Lassi"]!)).status).toBe(200);
    expect(await rung(order)).toEqual(["Thali 300.00", "Lassi 300.00"]);
  });

  it("an area on Home delivery rings the delivery price, and refuses a dish with none", async () => {
    expect((await call(waiter, "PATCH", `/till/setup/sections/${sectionId}`, { priceList: "home_delivery" })).status,
      "a waiter does not set up the restaurant").toBe(403);
    expect(await reason(await call(owner, "PATCH", `/till/setup/sections/${sectionId}`, { priceList: "cheap" })))
      .toBe("Standard or Home delivery?");
    expect((await call(owner, "PATCH", `/till/setup/sections/${sectionId}`, { priceList: "home_delivery" })).status).toBe(200);

    const order = await openOn(tables[1]);
    expect((await ring(order, dish["Thali"]!)).status).toBe(200);
    const lassi = await ring(order, dish["Lassi"]!);
    expect(lassi.status).toBe(409);
    expect(await reason(lassi)).toBe(`${TAG} Lassi has no Home delivery price, and this bill rings the Home delivery list. `
      + "Type it on the Menu - a blank is not zero.");
    const [half, full] = (await sql<{ id: string }>(
      "select id::text from pos_item_variations where item_id = $1 order by label desc", [dish["Biryani"]]));
    expect((await ring(order, dish["Biryani"]!, half!.id)).status).toBe(200);
    expect(await reason(await ring(order, dish["Biryani"]!, full!.id))).toContain(`${TAG} Biryani (Full) has no Home delivery price`);
    expect(await rung(order), "nothing at zero, nothing at the menu price").toEqual(["Thali 350.00", "Biryani (Half) 210.00"]);
    /* The bill says which list it rings, so the Till and the Terminal show those prices. */
    const read = (await (await call(owner, "GET", `/till/orders/${order}`)).json()) as { priceList?: string };
    expect(read.priceList).toBe("home_delivery");
  });

  it("a bill on no table rings the outlet's list", async () => {
    /* The route sets the restaurant's; put back at once, as other files ring
       parcels at 5EL's restaurant meanwhile. */
    expect((await call(waiter, "POST", "/till/setup/price-list", { list: "home_delivery" })).status).toBe(403);
    expect(await reason(await call(owner, "POST", "/till/setup/price-list", { list: "cheap" }))).toBe("Standard or Home delivery?");
    expect((await call(owner, "POST", "/till/setup/price-list", { list: "home_delivery" })).status).toBe(200);
    expect((await call(owner, "POST", "/till/setup/price-list", { list: "standard" })).status).toBe(200);

    /* The ringing, on an outlet of this test's own. */
    const parcel = await openOn(undefined, OUTLET);
    expect((await ring(parcel, dish["Thali"]!)).status).toBe(200);
    await sql("update pos_outlets set price_list = 'home_delivery' where id = $1", [outletId]);
    const half = (await sql<{ id: string }>(
      "select id::text from pos_item_variations where item_id = $1 and label = 'Half'", [dish["Biryani"]]))[0]!.id;
    expect((await ring(parcel, dish["Biryani"]!, half)).status).toBe(200);
    expect(await reason(await ring(parcel, dish["Lassi"]!))).toContain("has no Home delivery price");
    expect(await rung(parcel), "a line already rung keeps its price").toEqual(["Thali 300.00", "Biryani (Half) 210.00"]);
  });

  it("the menu says each price, and whether any list is Home delivery", async () => {
    const menu = (await (await call(owner, "GET", "/till/menu")).json()) as {
      homeDelivery: boolean;
      categories: { id: string; items: { name: string; price: number; deliveryPrice: number | null;
        variations: { label: string; deliveryPrice: number | null }[] }[] }[];
    };
    expect(menu.homeDelivery, "the test's section rings Home delivery").toBe(true);
    const mine = menu.categories.find((c) => c.id === categoryId)!.items;
    expect(mine.map((i) => [i.name.replace(`${TAG} `, ""), i.price, i.deliveryPrice])).toEqual(
      expect.arrayContaining([["Thali", 300, 350], ["Lassi", 300, null]]));
    expect(mine.find((i) => i.name.endsWith("Biryani"))!.variations.map((v) => [v.label, v.deliveryPrice]))
      .toEqual(expect.arrayContaining([["Half", 210], ["Full", null]]));
  });
});

describe("why a paid bill is printed again (328)", () => {
  it("the list is never emptied, and only Restaurant setup's people change it", async () => {
    const set = (reasons: unknown, who = owner) => call(who, "POST", "/till/setup/reprint-reasons", { reasons });
    expect((await set(["Guest asked"], waiter)).status).toBe(403);
    expect(await reason(await set(["  ", ""]))).toBe("Keep at least one reason: a bill printed again says why.");
    expect((await set(["Guest asked", "Printer jam", "Lost copy", "Audit"])).status).toBe(200);
    const setup = (await (await call(owner, "GET", "/till/setup")).json()) as { restaurant: { reprintReasons: string[] } };
    expect(setup.restaurant.reprintReasons).toEqual(["Guest asked", "Printer jam", "Lost copy", "Audit"]);
    /* Put back at once: kotSection.test.ts reads the three. */
    expect((await set(["Guest asked", "Printer jam", "Lost copy"])).status).toBe(200);
  });

  it("the Duplicate prints report lists each, with who and why; a bill's first print is not one", async () => {
    const order = await openOn(tables[2]);
    expect((await ring(order, dish["Thali"]!)).status).toBe(200);
    const paid = await call(owner, "POST", `/till/orders/${order}/settle`, { method: "card" });
    expect(paid.status, await paid.clone().text()).toBe(200);
    const here = (why?: string) => call(owner, "POST", `/till/orders/${order}/bill-print/here`, why ? { reason: why } : {});
    expect(((await (await here()).json()) as { heading: string }).heading).toBe("bill");
    const bare = await here();
    expect(bare.status, "a duplicate printed here says why too").toBe(409);
    expect(((await bare.json()) as { reasons: string[] }).reasons).toContain("Lost copy");
    expect(((await (await here("Lost copy")).json()) as { heading: string }).heading).toBe("duplicate");

    const [today] = await sql<{ d: string }>(
      "select to_char(now() at time zone timezone, 'YYYY-MM-DD') as d from hotels where code = '5EL'");
    const res = await call(owner, "GET", `/till/reprints?from=${today!.d}&to=${today!.d}`);
    expect(res.status).toBe(200);
    const mine = ((await res.json()) as { reprints: { orderId: string; reason: string; by: string; amount: number; where: string | null }[] })
      .reprints.filter((r) => r.orderId === order);
    expect(mine.map((r) => [r.reason, r.where])).toEqual([["Lost copy", null]]);
    expect(mine[0]!.by).toBeTruthy();
    expect(mine[0]!.amount).toBeGreaterThan(0);
    expect(await reason(await call(owner, "GET", "/till/reprints?from=2026-12-10&to=2026-12-01")))
      .toBe("The first date is after the last.");
  });
});
