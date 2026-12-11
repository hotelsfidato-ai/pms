import { describe, it, expect, beforeAll, afterAll } from "vitest";
import ExcelJS from "exceljs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → IMPORT DATA: A STANDARD TEMPLATE PER KIND (the owner,
   5 December; migration 297)

   Every template downloads as an .xlsx with its headings, one example row
   and an Instructions sheet; the template, filled in Excel, imports; a bad
   row is listed by Check and Check writes nothing; the opening stock
   becomes receipts marked "Opening stock"; the menu's Kitchen station and
   Course land; a past stay's amount is history only - no booking, no bill.

   ITS OWN HOTEL, IMX (MEMORY 493): never 5EL or a demo hotel.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "IMPORTX";
const CODE = "IMX";
let hotel = "";
let main = "";
const people: Record<string, string> = {};

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const at = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** The kind's template from the server, with these rows added under its example. */
async function filled(kind: string, rows: string[][]): Promise<{ name: string; data: string }> {
  const res = await at(people["owner"]!, "GET", `/import-templates/${kind}`);
  expect(res.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  for (const r of rows) wb.worksheets[0]!.addRow(r);
  return { name: `${TAG}-${kind}.xlsx`, data: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64") };
}

type Report = { ok: boolean; reason?: string; verdicts: { line: number; name: string; action: string; detail: string }[];
                creates: number; updates: number; rejected: number };
const send = async (who: string, path: string, file: unknown, dryRun: boolean) => {
  const res = await at(who, "POST", path, { file, dryRun });
  return { status: res.status, body: (await res.json()) as Report };
};

beforeAll(async () => {
  const [owner] = await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'");
  people["owner"] = owner!.id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner!.id]);
    hotel = (await db.query("select app.provision_property_unchecked($1, 'Import Templates Test', 'Nowhere')::text as id",
      [CODE])).rows[0].id as string;
  } finally { await db.end(); }
  for (const [key, role] of Object.entries({ desk: "front_desk", cook: "kitchen_manager" })) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`importx-${key}@fidato.in`, `${TAG} ${key}`, `test-uid-importx-${key}`]);
    people[key] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
  }
  /* A new hotel has its Main store; a Bar store is this test's. */
  await sql(`insert into locations (hotel_id, name, kind) values ($1, 'Main store', 'store'), ($1, 'Bar store', 'store')
             on conflict do nothing`, [hotel]);
  main = (await sql<{ id: string }>(
    "select id::text from locations where hotel_id = $1 and name = 'Main store'", [hotel]))[0]!.id;
});

afterAll(async () => {
  const staff = Object.entries(people).filter(([k]) => k !== "owner").map(([, id]) => id);
  await sql("delete from staff_hotels where staff_id = any($1)", [staff]);
  await sql("update staff set is_active = false where id = any($1)", [staff]);
  const guests = `select guest_id from imported_stays where hotel_id = '${hotel}'`;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    /* The ledgers' guards are off only for these deletes. */
    await db.query("alter table stock_movements disable trigger user");
    await db.query("alter table guests disable trigger guests_no_delete");
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("delete from stock_movements where hotel_id = $1", [hotel]);
    const gone = (await db.query(`select array_agg(guest_id) as ids from (${guests}) g`)).rows[0].ids as string[] | null;
    await db.query("delete from imported_stays where hotel_id = $1", [hotel]);
    await db.query("delete from data_import_items where import_id in (select id from data_imports where hotel_id = $1)", [hotel]);
    await db.query("delete from data_imports where hotel_id = $1", [hotel]);
    await db.query("delete from guests where id = any($1::uuid[])", [gone ?? []]);
    await db.query("delete from hotels where id = $1", [hotel]);
  } finally {
    await db.query("alter table stock_movements enable trigger user");
    await db.query("alter table guests enable trigger guests_no_delete");
    await db.query("alter table hotels enable trigger hotels_no_delete");
    await db.end();
  }
  await closePool();
});

describe("the templates", () => {
  it("every kind downloads as an .xlsx: headings, one example row, an Instructions sheet", async () => {
    const want: Record<string, string> = {
      items: "Item*", "opening-stock": "Quantity*", suppliers: "Name*", menu: "Kitchen station",
      guests: "Guest name*", bookings: "Amount", companies: "Old bill no.",
    };
    for (const [kind, heading] of Object.entries(want)) {
      const res = await at(people["desk"]!, "GET", `/import-templates/${kind}`);
      expect(res.status, kind).toBe(200);
      expect(res.headers.get("content-type")).toContain("spreadsheetml");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await res.arrayBuffer());
      const [data, help] = wb.worksheets;
      const headings = (data!.getRow(1).values as unknown[]).slice(1).map(String);
      expect(headings, kind).toContain(heading);
      expect(String(data!.getRow(2).getCell(1).value)).toMatch(/^Example: /);
      expect(data!.rowCount).toBe(2);
      expect(help!.name).toBe("Instructions");
    }
    expect((await at(people["desk"]!, "GET", "/import-templates/toString")).status).toBe(404);
  });

  it("the files in docs/templates are what the API serves (npm run templates makes them)", async () => {
    const { ALL_TEMPLATES } = await import("../../../src/modules/admin/importFields.ts");
    const { readFile } = await import("node:fs/promises");
    const sheet = async (bytes: ArrayBuffer | Buffer) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes as ArrayBuffer);
      return wb.worksheets.map((w) => w.getSheetValues().map((r) => JSON.stringify(r)));
    };
    for (const [kind, spec] of Object.entries(ALL_TEMPLATES)) {
      const served = await (await at(people["desk"]!, "GET", `/import-templates/${kind}`)).arrayBuffer();
      const file = await readFile(new URL(`../../../../docs/templates/${spec.filename}.xlsx`, import.meta.url));
      expect(await sheet(file), kind).toEqual(await sheet(served));
    }
  });
});

describe("suppliers, items and the opening stock, from the filled templates", () => {
  it("suppliers import, and a second file updates rather than doubles", async () => {
    const file = await filled("suppliers", [
      ["Sharma Traders", "Ravi", "9876543210", "", "09AAACS1234F1Z5", "Agra", ""],
      ["Gupta Dairy", "", "", "", "", "", ""],
    ]);
    const saved = await send(people["owner"]!, "/suppliers/import", file, false);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.creates).toBe(2);
    const again = await send(people["owner"]!, "/suppliers/import", file, false);
    expect(again.body.updates).toBe(2);
    expect((await sql("select 1 from suppliers where hotel_id = $1", [hotel])).length).toBe(2);
  });

  it("a bad row is listed by Check with its line, and Check writes nothing", async () => {
    const file = await filled("items", [
      ["RICE-01", "Basmati rice", "Kitchen", "Grains", "kg", "", "50", "20", "", "5", "1006", "Sharma Traders", ""],
      ["", "Toilet soap", "Housekeeping", "", "piece", "", "", "", "0", "", "", "", ""],
      ["", "Mystery", "", "", "kg", "", "", "", "", "", "", "Nobody & Sons", ""],
    ]);
    const check = await send(people["owner"]!, "/stores/import", file, true);
    expect(check.status, JSON.stringify(check.body)).toBe(200);
    const bad = check.body.verdicts.filter((v) => v.action === "rejected");
    expect(bad.map((v) => v.line)).toEqual([4, 5]);
    expect(bad[0]!.detail).toContain("0 is not a cost");
    expect(bad[1]!.detail).toContain("Nobody & Sons");
    expect((await sql("select 1 from stock_items where hotel_id = $1", [hotel])).length).toBe(0);
  });

  it("the filled items import: code, sub-category, supplier, par level, and a blank cost stays a dash", async () => {
    const file = await filled("items", [
      ["RICE-01", "Basmati rice", "Kitchen", "Grains", "kg", "", "50", "20", "", "5", "1006", "Sharma Traders", ""],
      ["", "Plates", "Restaurant", "", "piece", "Bar store", "", "", "120", "18", "", "", "yes"],
    ]);
    const saved = await send(people["owner"]!, "/stores/import", file, false);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.creates).toBe(2);
    const [rice] = await sql<{ code: string; sub_category: string; default_cost: string | null; gst_rate: string;
                               hsn: string; supplier: string; par: string; warn: string }>(
      `select i.code, i.sub_category, i.default_cost::text, i.gst_rate::text, i.hsn, s.name as supplier,
              l.par_level::text as par, l.reorder_level::text as warn
         from stock_items i join suppliers s on s.id = i.supplier_id
         join stock_levels l on l.item_id = i.id and l.location_id = $2
        where i.hotel_id = $1 and i.name = 'Basmati rice'`, [hotel, main]);
    expect(rice).toMatchObject({ code: "RICE-01", sub_category: "Grains", default_cost: null, gst_rate: "5.00",
                                 hsn: "1006", supplier: "Sharma Traders", par: "50.000", warn: "20.000" });
    const [plates] = await sql<{ crockery: boolean; default_cost: string }>(
      "select crockery, default_cost::text from stock_items where hotel_id = $1 and name = 'Plates'", [hotel]);
    expect(plates).toEqual({ crockery: true, default_cost: "120.00" });
    /* Nothing gets a quantity from the item list. */
    expect((await sql("select 1 from stock_movements where hotel_id = $1", [hotel])).length).toBe(0);
  });

  it("is refused to reception, and a code two items would share is listed", async () => {
    const file = await filled("items", [["RICE-01", "Brown rice", "", "", "kg", "", "", "", "", "", "", "", ""]]);
    expect((await send(people["desk"]!, "/stores/import", file, true)).status).toBe(403);
    const check = await send(people["owner"]!, "/stores/import", file, true);
    expect(check.body.verdicts[0]!.detail).toContain("Basmati rice");
  });

  it("the opening stock becomes receipts marked Opening stock, once", async () => {
    const day = (await sql<{ d: string }>("select app.business_date($1)::text as d", [hotel]))[0]!.d;
    const counted = day.split("-").reverse().join("/");
    const file = await filled("opening-stock", [
      ["Basmati rice", "Main store", "40", "92", counted, "31/05/2099"],
      ["Plates", "Bar store", "60", "", "", ""],
      ["Basmati rice", "Cellar", "5", "", "", ""],
    ]);
    const check = await send(people["cook"]!, "/stores/opening-stock", file, true);
    expect(check.status, JSON.stringify(check.body)).toBe(200);
    expect(check.body.rejected).toBe(1);
    expect((await sql("select 1 from stock_movements where hotel_id = $1", [hotel])).length).toBe(0);

    const saved = await send(people["cook"]!, "/stores/opening-stock", file, false);
    expect(saved.body.creates).toBe(2);
    const moved = await sql<{ kind: string; quantity: string; unit_cost: string | null; reference: string;
                              business_date: string; expires_on: string | null }>(
      `select kind, quantity::text, unit_cost::text, reference, business_date::text, expires_on::text
         from stock_movements where hotel_id = $1 order by quantity`, [hotel]);
    expect(moved).toEqual([
      { kind: "receipt", quantity: "40.000", unit_cost: "92.00", reference: "Opening stock",
        business_date: day, expires_on: "2099-05-31" },
      { kind: "receipt", quantity: "60.000", unit_cost: null, reference: "Opening stock",
        business_date: day, expires_on: null },
    ]);
    const twice = await send(people["cook"]!, "/stores/opening-stock", file, true);
    expect(twice.body.creates).toBe(0);
    expect(twice.body.verdicts.filter((v) => v.detail.includes("already")).length).toBe(2);
  });
});

describe("the menu", () => {
  it("Kitchen station sets the section's KOT and Course the dish's; an unknown station is listed", async () => {
    const file = await filled("menu", [
      ["Cocktails", "Mojito", "", "350", "bar", "", "yes", "", "", "Bar", "2"],
      ["Starters", "Papad", "", "40", "restaurant", "", "yes", "", "", "Tandoor", ""],
    ]);
    const saved = await send(people["owner"]!, "/till/menu/import", file, false);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.creates).toBe(1);
    expect(saved.body.verdicts.find((v) => v.action === "rejected")!.detail).toContain("Tandoor");
    const [mojito] = await sql<{ course: number; kot: string }>(
      `select i.course, k.name as kot from pos_menu_items i
         join pos_menu_categories c on c.id = i.category_id join pos_kot_kinds k on k.id = c.kot_kind_id
        where i.hotel_id = $1 and i.name = 'Mojito'`, [hotel]);
    expect(mojito).toEqual({ course: 2, kot: "Bar" });
  });
});

describe("past bookings", () => {
  it("a past stay's amount, nights and status are history only: no booking, no bill", async () => {
    const file = await filled("bookings", [
      ["IMX-1", `${TAG} Ravi`, "9876500001", "", "02/03/2025", "05/03/2025", "", "", "3500", "", "2", "", "", "", "", "",
       "11760", "3", "Checked out"],
    ]);
    const res = await at(people["owner"]!, "POST", "/imports/bookings", { ...file, system: "IDS" });
    const body = (await res.json()) as { ok: boolean; counts: { stays: number } };
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.counts.stays).toBe(1);
    const [stay] = await sql<{ amount: string; nights: number; status: string; guest: string }>(
      "select amount::text, nights, status, guest_id::text as guest from imported_stays where hotel_id = $1", [hotel]);
    expect(stay).toMatchObject({ amount: "11760.00", nights: 3, status: "Checked out" });
    expect((await sql("select 1 from reservations where guest_id = $1", [stay!.guest])).length).toBe(0);
    expect((await sql("select 1 from folios where hotel_id = $1", [hotel])).length).toBe(0);
    expect((await sql("select 1 from folio_postings where hotel_id = $1", [hotel])).length).toBe(0);
    expect((await sql("select 1 from invoices where hotel_id = $1", [hotel])).length).toBe(0);
  });
});
