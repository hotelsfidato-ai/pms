import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   BULK DELETE ON THE MENU (the owner, 6 December 2026, release 38)

   Ticked dishes never sold are deleted, with their variations; one on a
   bill is only taken off the menu (is_active false). A dry run says the
   split and changes nothing. Another hotel's ids are not touched. Only
   whoever may change the menu may do it. And the import afterwards: a
   deleted dish comes back fresh, a dish taken off comes back on at the
   file's price. The screen's half: src/modules/pos/menuBulkDelete.test.tsx.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "MDEL";
let owner = "";
let waiter = "";
let categoryId = "";
let outletId = "";
let otherCat = "";
const dish: Record<string, string> = {};

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const call = (who: string, path: string, body: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method: "POST",
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const remove = (who: string, ids: string[], dryRun?: boolean) =>
  call(who, "/till/menu/items/delete", dryRun === undefined ? { ids } : { ids, dryRun });

const state = async () => Object.fromEntries((await sql<{ name: string; is_active: boolean }>(
  "select name, is_active from pos_menu_items where id = any($1::uuid[])", [Object.values(dish)],
)).map((r) => [r.name.replace(`${TAG} `, ""), r.is_active]));

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const [s] = await sql<{ id: string }>(
    `insert into staff (email, full_name) values ('mdel-waiter@fidato.in', '${TAG} Waiter')
     on conflict (email) do update set is_active = true returning id::text`);
  waiter = s!.id;
  await sql(
    `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'pos' from hotels where code = '5EL'
     on conflict (staff_id, hotel_id) do update set role = excluded.role`, [waiter]);

  categoryId = ((await (await call(owner, "/till/menu/categories", { name: `${TAG} section` })).json()) as
    { id: string }).id;
  for (const name of ["Paneer", "Dal", "Thali"]) {
    const res = await call(owner, "/till/menu/items", { categoryId, name: `${TAG} ${name}`, price: "300", taxRate: 5 });
    expect(res.status, await res.clone().text()).toBe(200);
    dish[name] = ((await res.json()) as { id: string }).id;
  }
  await sql(
    `insert into pos_item_variations (hotel_id, item_id, label, price, kind)
     select hotel_id, id, 'Half', 180, 'size' from pos_menu_items where id = $1`, [dish["Paneer"]]);

  /* The Thali is on a bill. */
  outletId = (await sql<{ id: string }>(
    `insert into pos_outlets (hotel_id, code, name, staff_id)
     select id, 'MDEL-R', '${TAG} Restaurant', $1 from hotels where code = '5EL' returning id::text`, [owner]))[0]!.id;
  const [order] = await sql<{ id: string }>(
    `insert into pos_orders (hotel_id, outlet_id, order_no, business_date, opened_by)
     select hotel_id, id, 'MDEL-1', current_date, $2 from pos_outlets where id = $1 returning id::text`,
    [outletId, owner]);
  await sql(
    `insert into pos_order_lines (hotel_id, order_id, item_id, name, qty, unit_price, tax_rate, added_by)
     select hotel_id, $1, $2, 'Thali', 1, 300, 5, $3 from pos_orders where id = $1`,
    [order!.id, dish["Thali"], owner]);

  /* Another hotel's dish. */
  otherCat = (await sql<{ id: string }>(
    `insert into pos_menu_categories (hotel_id, name) select id, '${TAG} elsewhere' from hotels where code <> '5EL' order by code limit 1
     returning id::text`))[0]!.id;
  dish["Elsewhere"] = (await sql<{ id: string }>(
    `insert into pos_menu_items (hotel_id, category_id, name, price, tax_rate)
     select hotel_id, id, '${TAG} Elsewhere', 100, 5 from pos_menu_categories where id = $1 returning id::text`,
    [otherCat]))[0]!.id;
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    try {
      await db.query("delete from pos_order_lines where order_id in (select id from pos_orders where outlet_id = $1)", [outletId]);
    } finally {
      await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    }
    await db.query("delete from pos_orders where outlet_id = $1", [outletId]);
    await db.query("delete from pos_outlets where id = $1", [outletId]);
    await db.query("delete from pos_menu_items where category_id = any($1::uuid[])", [[categoryId, otherCat]]);
    await db.query("delete from pos_menu_categories where id = any($1::uuid[])", [[categoryId, otherCat]]);
    await db.query("delete from staff_hotels where staff_id = $1", [waiter]);
  } finally { await db.end(); }
  await closePool();
});

describe("deleting ticked dishes", () => {
  const all = () => [dish["Paneer"]!, dish["Dal"]!, dish["Thali"]!, dish["Elsewhere"]!];

  it("is refused to a waiter, and changes nothing", async () => {
    expect((await remove(waiter, all(), false)).status).toBe(403);
    expect(await state()).toEqual({ Paneer: true, Dal: true, Thali: true, Elsewhere: true });
  });

  it("a dry run says the split and changes nothing (the default is a dry run)", async () => {
    for (const dry of [true, undefined]) {
      const res = await remove(owner, all(), dry);
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await res.json()).toEqual({
        ok: true, dryRun: true, deleted: [`${TAG} Dal`, `${TAG} Paneer`], takenOff: [`${TAG} Thali`],
      });
    }
    expect(await state()).toEqual({ Paneer: true, Dal: true, Thali: true, Elsewhere: true });
  });

  it("deletes the dishes never sold with their variations, takes the sold one off, leaves another hotel's", async () => {
    const res = await remove(owner, all(), false);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ deleted: [`${TAG} Dal`, `${TAG} Paneer`], takenOff: [`${TAG} Thali`] });
    expect(await state()).toEqual({ Thali: false, Elsewhere: true });
    const [v] = await sql<{ n: number }>(
      "select count(*)::int as n from pos_item_variations where item_id = $1", [dish["Paneer"]]);
    expect(v!.n, "the Paneer's Half went with it").toBe(0);
    const [line] = await sql<{ item_id: string }>(
      "select item_id::text from pos_order_lines where item_id = $1", [dish["Thali"]]);
    expect(line?.item_id, "the bill still names its Thali").toBe(dish["Thali"]);
  });

  it("a corrected file then adds the deleted dish fresh and puts the Thali back at its price", async () => {
    const rows = [
      { category: `${TAG} section`, name: `${TAG} Dal`, price: "250" },
      { category: `${TAG} section`, name: `${TAG} Thali`, price: "350" },
    ];
    const res = await call(owner, "/till/menu/import", { rows, dryRun: false });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await res.json()) as { verdicts: { action: string }[] }).verdicts.map((v) => v.action))
      .toEqual(["create", "update"]);
    const back = await sql<{ name: string; price: string; is_active: boolean; id: string }>(
      "select name, price::text, is_active, id::text from pos_menu_items where category_id = $1 order by name",
      [categoryId]);
    expect(back.map((r) => [r.name, Number(r.price), r.is_active])).toEqual([
      [`${TAG} Dal`, 250, true], [`${TAG} Thali`, 350, true]]);
    expect(back[0]!.id, "a new row").not.toBe(dish["Dal"]);
  });
});
