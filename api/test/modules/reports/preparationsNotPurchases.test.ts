import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import type { ReportDoc } from "../../../src/modules/reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   A PREPARATION IS NOT A PURCHASE (release 44, lane REP3)

   A preparation (326) brings what it made into a store as a receipt. It
   was bought from nobody: the Input tax credit list (gst.ts) and Supplier
   spend (stock.ts) leave it out. One property of its own (RPP): one
   delivery from a supplier, with GST, and one preparation the same day.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const CODE = "RPP";
let keeper = "";
let day = "";

const report = async (path: string) => {
  const res = await app.request(`/api/hotels/${CODE}/reports/${path}`, { headers: { "x-dev-staff-id": "dev-owner" } });
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as ReportDoc;
};

beforeAll(async () => {
  const owner = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id as string;
  const pg = new (await import("pg")).default.Client({ connectionString: SUPER });
  await pg.connect();
  try {
    await pg.query("select set_config('app.user_id', $1, false)", [owner]);
    const hotel = (await pg.query(
      "select app.provision_property_unchecked($1, 'Preparations Test', 'Nowhere')::text as id", [CODE])).rows[0].id as string;
    day = (await pg.query("select app.business_date($1)::text as d", [hotel])).rows[0].d as string;
    keeper = (await pg.query(
      `insert into staff (email, full_name) values ('rep3-stores@fidato.in', 'REP3 stores')
       on conflict (email) do update set is_active = true returning id::text`)).rows[0].id as string;
    await pg.query("delete from staff_hotels where staff_id = $1", [keeper]);
    await pg.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'stores')", [keeper, hotel]);
    const main = (await pg.query("select id::text from locations where hotel_id = $1 and name = 'Main store'", [hotel])).rows[0].id;
    const kitchen = (await pg.query("select id::text from locations where hotel_id = $1 and name = 'Kitchen store'", [hotel])).rows[0].id;
    const item = async (name: string) => (await pg.query(
      "insert into stock_items (hotel_id, name, unit) values ($1, $2, 'kg') returning id::text", [hotel, name])).rows[0].id as string;
    const tomato = await item("Tomato");
    const sauce = await item("Sauce");
    /* The one purchase: 10 kg at 40 from Veg Co, GST 5% = 20, claimable. */
    await pg.query(
      `insert into stock_movements (hotel_id, item_id, location_id, business_date, kind, quantity, unit_cost, supplier,
                                    moved_by, gst_rate, gst_amount, gst_claimable)
       values ($1, $2, $3, $4::date, 'receipt', 10, 40, 'Veg Co', $5, 5, 20, true)`, [hotel, tomato, main, day, keeper]);
    await pg.end();
    /* The preparation, through the Store's own door: 4 kg of tomato make 3 kg of sauce. */
    const res = await app.request(`/api/hotels/${CODE}/stores/notes`, {
      method: "POST", headers: { "x-dev-staff-id": keeper, "content-type": "application/json" },
      body: JSON.stringify({ kind: "prep", storeId: main, toStoreId: kitchen, madeItemId: sauce, madeQuantity: 3,
        lines: [{ itemId: tomato, quantity: 4 }] }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
  } catch (e) {
    await pg.end().catch(() => {});
    throw e;
  }
});

afterAll(async () => {
  /* The property stays in this run's scratch database (the ledger is append-only); its keeper is let go. */
  await sql("delete from staff_hotels where staff_id = $1", [keeper]);
  await sql("update staff set is_active = false where id = $1", [keeper]);
  await closePool();
});

describe("a preparation is not a purchase", () => {
  it("is not in Supplier spend: one delivery, from Veg Co, and no 'Not named'", async () => {
    const d = await report(`supplier-spend?from=${day}&asOn=${day}`);
    const rows = d.sections.find((s) => s.key === "suppliers")!.rows.map((r) => ({ kind: r.kind, ...r.cells }));
    expect(rows).toEqual([
      { kind: "row", supplier: "Veg Co", deliveries: 1, value: 400, gst: 20, claimable: 20 },
      { kind: "total", supplier: "Total", deliveries: 1, value: 400, gst: 20, claimable: 20 },
    ]);
    const prices = d.sections.find((s) => s.key === "prices")!.rows.map((r) => r.cells["item"]);
    expect(prices).toEqual(["Tomato"]);
  });

  it("is not in the Input tax credit list, nor counted as a delivery with no GST", async () => {
    const d = await report(`input-tax-credit?month=${day.slice(0, 7)}`);
    const items = d.sections.flatMap((s) => s.rows.filter((r) => r.kind === "row").map((r) => r.cells["item"]));
    expect(items).toEqual(["Tomato"]);
    expect(d.footnotes[1]).toMatch(/^0 deliveries this month recorded no GST/);
  });
});
