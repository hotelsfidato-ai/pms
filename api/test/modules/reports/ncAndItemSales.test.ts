import { describe, it, expect, beforeAll, afterAll } from "vitest";
import ExcelJS from "exceljs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { openTillDay } from "../../drawer.ts";

/* ══════════════════════════════════════════════════════════════════
   NC BILLS AND ITEM SALES (the owner, 16 November)

   NC bills: every bill given free over a range of days, with its reason,
   the waiter who asked, the GM who said yes and the comment on the yes.
   Item sales: each item sold, how many and for how much, whose category
   totals are the Manager report's. Each is made through the till's own
   routes and read back; a waiter is refused both. Everything this file
   adds to 5EL is removed afterwards (MEMORY 476).
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "NCITEM";
let gm = "";
let waiter = "";
let tikka = "";
let tikkaCategory = "";
let day = "";
let outlet = "";
let putAwayTillDay: () => Promise<void>;

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (who: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, body === undefined
    ? { headers: { "x-dev-staff-id": who } }
    : { method: "POST", headers: { "x-dev-staff-id": who, "content-type": "application/json" }, body: JSON.stringify(body) });

/** The Owner: a group administrator, rostered at no hotel, so a GM cannot read their `staff` row (MEMORY 518). */
const theOwner = async () => {
  const [owner] = await sql<{ id: string; name: string }>(
    `select s.id::text, s.full_name as name from staff s
      where s.is_group_admin and s.is_active
        and not exists (select 1 from staff_hotels sh where sh.staff_id = s.id)
      order by s.created_at, s.id limit 1`);
  expect(owner, "the demo has a group administrator rostered at no hotel").toBeTruthy();
  return owner!;
};

type Order = { id: string; payable: number; lines: { id: string; qty: number; unitPrice: number }[] };
type Cells = Record<string, string | number | null>;
type Doc = { sections: { key: string; rows: { kind: string; cells: Cells; links?: Record<string, string> }[] }[] };
const readDoc = async (key: string, who = gm) => {
  const res = await call(who, `/reports/${key}?from=${day}&asOn=${day}`);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as Doc;
};
async function openBill(table: string, qty: number): Promise<Order> {
  const res = await call(waiter, "/till/orders/batch",
    { outlet: "REST", table: `${TAG} ${table}`, lines: [{ itemId: tikka, qty }], send: true });
  expect(res.status, await res.clone().text()).toBe(200);
  return (await (await call(gm, `/till/orders/${((await res.json()) as { id: string }).id}`)).json()) as Order;
}

/** The Paneer Tikka line under this outlet's category, as the report has it. */
const tikkaRow = (doc: Doc) => {
  let band = "";
  for (const r of doc.sections.find((s) => s.key === "item-sales-items")!.rows) {
    if (r.kind === "band") band = String(r.cells["item"]);
    else if (band === `${outlet}, ${tikkaCategory}` && r.cells["item"] === "Paneer Tikka") return r.cells;
  }
  return { qty: 0, gross: 0, discount: 0 };
};

let before: Cells;
let asked: Order;
let given: Order;
let sold: Order[];

beforeAll(async () => {
  const person = async (email: string, name: string, role: string) => {
    const [s] = await sql<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [email, name]);
    await sql(
      `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'
       on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s!.id, role]);
    return s!.id;
  };
  gm = await person("ncitem-gm@fidato.in", "NCITEM Manager", "gm");
  waiter = await person("ncitem-waiter@fidato.in", "NCITEM Waiter", "pos");
  const [h] = await sql<{ bd: string; outlet: string }>(
    `select to_char(app.business_date(h.id), 'YYYY-MM-DD') as bd, o.name as outlet
       from hotels h join pos_outlets o on o.hotel_id = h.id where h.code = '5EL' and o.code = 'REST'`);
  day = h!.bd;
  outlet = h!.outlet;
  const menu = (await (await call(gm, "/till/menu")).json()) as
    { categories: { name: string; items: { id: string; name: string }[] }[] };
  const cat = menu.categories.find((c) => c.items.some((i) => i.name === "Paneer Tikka"))!;
  tikkaCategory = cat.name;
  tikka = cat.items.find((i) => i.name === "Paneer Tikka")!.id;
  putAwayTillDay = await openTillDay("5EL");
  before = tikkaRow(await readDoc("item-sales"));

  /* NC asked for by the waiter, the GM saying yes with a comment... */
  asked = await openBill("asked", 2);
  expect((await call(waiter, `/till/orders/${asked.id}/requests`,
    { kind: "no_charge", reason: `${TAG} staff meal` })).status).toBe(200);
  const list = (await (await call(gm, "/approvals?status=all")).json()) as
    { rows: { id: string; kind: string; detail: string | null }[] };
  const a = list.rows.find((x) => x.kind === "pos_request" && (x.detail ?? "").includes(`${TAG} asked`))!;
  const ok = await call(gm, `/approvals/${a.id}/approved`, { note: `${TAG} fine, once` });
  expect(ok.status, await ok.clone().text()).toBe(200);
  /* ...and one the GM gives at the till, asked by nobody. */
  given = await openBill("given", 1);
  const nc = await call(gm, `/till/orders/${given.id}/no-charge`, { reason: `${TAG} owner's guest` });
  expect(nc.status, await nc.clone().text()).toBe(200);

  /* Two paid bills of Paneer Tikka: 2, then 1, the second 10% off. */
  sold = [await openBill("paid one", 2), await openBill("paid two", 1)];
  const off = await call(gm, `/till/orders/${sold[1]!.id}/discount`, { type: "percent", value: 10, reason: `${TAG} regular` });
  expect(off.status, await off.clone().text()).toBe(200);
  for (const o of sold) expect((await call(gm, `/till/orders/${o.id}/settle`, { method: "cash" })).status).toBe(200);
});

afterAll(async () => {
  await putAwayTillDay();
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders disable trigger pos_order_tenders_no_delete_settled");
    const mineOrders = "select id from pos_orders where table_ref like $1";
    await db.query(`delete from pos_requests where order_id in (${mineOrders})`, [`${TAG}%`]);
    await db.query("delete from approvals where requested_by = any($1::uuid[])", [[waiter, gm]]);
    await db.query(`delete from pos_kot_prints where order_id in (${mineOrders})`, [`${TAG}%`]);
    await db.query(`delete from pos_order_tenders where order_id in (${mineOrders})`, [`${TAG}%`]);
    await db.query(`delete from vat_bills where pos_order_id in (${mineOrders})`, [`${TAG}%`]);
    await db.query(`delete from pos_order_lines where order_id in (${mineOrders})`, [`${TAG}%`]);
    await db.query("delete from pos_orders where table_ref like $1", [`${TAG}%`]);
    await db.query("delete from cashier_shifts where staff_id = any($1::uuid[])", [[gm, waiter]]);
    await db.query("delete from staff_hotels where staff_id = any($1::uuid[])", [[gm, waiter]]);
  } finally {
    await db.query("alter table pos_order_tenders enable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    await db.end();
  }
  await closePool();
});

describe("NC bills", () => {
  const mine = async () => (await readDoc("nc-bills")).sections.find((s) => s.key === "nc-detail")!.rows
    .filter((r) => r.kind === "row" && String(r.cells["table"] ?? "").startsWith(TAG)).map((r) => r.cells);

  it("lists a bill the waiter asked for: its value, reason, who asked, who approved and the comment", async () => {
    const row = (await mine()).find((r) => r["table"] === `${TAG} asked`)!;
    const l = asked.lines[0]!;
    expect(row).toMatchObject({
      value: l.qty * l.unitPrice, asked: "NCITEM Waiter", given: "NCITEM Manager", note: `${TAG} fine, once`,
    });
    expect(String(row["reason"])).toContain(`${TAG} staff meal`);
  });

  it("lists one the GM gave at the till, with nobody asking and no comment", async () => {
    const row = (await mine()).find((r) => r["table"] === `${TAG} given`)!;
    expect(row).toMatchObject({ reason: `${TAG} owner's guest`, asked: null, given: "NCITEM Manager", note: null });
  });

  it("lists each bill's items, links its number to the bill, and adds the items up by item (2 December)", async () => {
    const doc = await readDoc("nc-bills");
    const detail = doc.sections.find((s) => s.key === "nc-detail")!.rows;
    const row = detail.find((r) => r.cells["table"] === `${TAG} asked`)!;
    expect(row.cells["items"]).toBe("2 × Paneer Tikka");
    expect(row.links).toEqual({ bill: `/pos/5EL/bill-history?order=${asked.id}` });
    const items = doc.sections.find((s) => s.key === "nc-items")!.rows;
    const tikkaGiven = items.find((r) => r.cells["item"] === "Paneer Tikka")!.cells;
    expect(Number(tikkaGiven["qty"])).toBeGreaterThanOrEqual(3);
    const values = items.filter((r) => r.kind === "row").map((r) => Number(r.cells["value"]));
    expect(values, "the most valuable first").toEqual([...values].sort((a, b) => b - a));
    /* Every live line, at menu prices: the items add up to the bills' own value. */
    const billsValue = detail.filter((r) => r.kind === "row").reduce((s, r) => s + Number(r.cells["value"]), 0);
    expect(items.at(-1)!.kind).toBe("total");
    expect(Number(items.at(-1)!.cells["value"])).toBeCloseTo(billsValue, 2);
  });

  it("makes the .xlsx of what the search kept: the items, the bill as a hyperlink, headers frozen with filters", async () => {
    const res = await call(gm, `/reports/nc-bills.xlsx?from=${day}&asOn=${day}&q=${encodeURIComponent(`${TAG} asked`)}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const book = new ExcelJS.Workbook();
    /* `as never`: exceljs types its Buffer against an older @types/node (reportFiles.test.ts trips on the same). */
    await book.xlsx.load(Buffer.from(await res.arrayBuffer()) as never);
    const texts: string[] = [];
    let link = "";
    book.worksheets[0]!.eachRow((r) => r.eachCell((cell) => {
      const v = cell.value;
      if (v && typeof v === "object" && "hyperlink" in v) link = v.hyperlink;
      texts.push(typeof v === "object" && v && "text" in v ? String(v.text) : String(v));
    }));
    expect(texts).toContain(`${TAG} asked`);
    expect(texts).not.toContain(`${TAG} given`);
    expect(texts).toContain("2 × Paneer Tikka");
    expect(texts).toContain("Shown");
    expect(link).toMatch(new RegExp(`/pos/5EL/bill-history\\?order=${asked.id}$`));
    const own = book.worksheets.find((w) => w.name.startsWith("Every NC bill"))!;
    expect(own.views[0]).toMatchObject({ state: "frozen" });
    expect(own.autoFilter).toBeTruthy();
  });

  it("names the Owner where the Owner gave it (D19-2)", async () => {
    const owner = await theOwner();
    const made = await call(owner.id, "/till/orders/batch",
      { outlet: "REST", table: `${TAG} owner gave`, lines: [{ itemId: tikka, qty: 1 }], send: true });
    expect(made.status, await made.clone().text()).toBe(200);
    const { id } = (await made.json()) as { id: string };
    const nc = await call(owner.id, `/till/orders/${id}/no-charge`, { reason: `${TAG} owner's table` });
    expect(nc.status, await nc.clone().text()).toBe(200);
    expect((await mine()).find((r) => r["table"] === `${TAG} owner gave`)).toMatchObject({ given: owner.name });
  });

  it("is refused to a waiter, on the screen's route and the file's", async () => {
    expect((await call(waiter, `/reports/nc-bills?from=${day}&asOn=${day}`)).status).toBe(403);
    expect((await call(waiter, `/reports/nc-bills.pdf?from=${day}&asOn=${day}`)).status).toBe(403);
  });
});

describe("Item sales", () => {
  it("counts each paid bill's item, and not the NC bills", async () => {
    const after = tikkaRow(await readDoc("item-sales"));
    const price = sold[0]!.lines[0]!.unitPrice;
    expect(Number(after["qty"]) - Number(before["qty"])).toBe(3);
    expect(Math.round((Number(after["gross"]) - Number(before["gross"])) * 100) / 100)
      .toBe(Math.round(3 * price * 100) / 100);
  });

  it("adds up, per category, to the Manager report's category for the day", async () => {
    const items = (await readDoc("item-sales")).sections.find((s) => s.key === "item-sales-summary")!.rows
      .find((r) => r.cells["outlet"] === outlet && r.cells["category"] === tikkaCategory)!.cells;
    const res = await call(gm, `/reports/manager?asOn=${day}`);
    const manager = (await res.json()) as { sections: { rows: { kind: string; cells: Cells }[] }[] };
    let band = "";
    let today: number | null = null;
    for (const r of manager.sections.flatMap((s) => s.rows)) {
      if (r.kind === "band") band = String(Object.values(r.cells)[0]);
      else if (band === outlet && r.cells["label"] === `Category - ${tikkaCategory}`) { today = Number(r.cells["today"]); break; }
    }
    expect(today).not.toBeNull();
    expect(Number(items["gross"])).toBe(today);
  });

  it("is refused to a waiter", async () => {
    expect((await call(waiter, `/reports/item-sales?from=${day}&asOn=${day}`)).status).toBe(403);
  });
});

/* ══ Release 44, lane GST ══════════════════════════════════════════ */

type Manager = { sections: { rows: { kind: string; cells: Cells }[] }[] };
/** The Manager report's lines under one outlet's band, today's figure by label. */
const managerToday = async () => {
  const res = await call(gm, `/reports/manager?asOn=${day}`);
  expect(res.status).toBe(200);
  const doc = (await res.json()) as Manager;
  const out = new Map<string, number>();
  let band = "";
  for (const r of doc.sections.flatMap((s) => s.rows)) {
    if (r.kind === "band") band = String(Object.values(r.cells)[0]);
    else if (band === outlet) out.set(String(r.cells["label"]), (out.get(String(r.cells["label"])) ?? 0) + Number(r.cells["today"] ?? 0));
  }
  return out;
};

describe("Item sales in depth", () => {
  const read = async (extra: string) => {
    const res = await call(gm, `/reports/item-sales?from=${day}&asOn=${day}${extra}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Doc & { choices: Record<string, { value: string; label: string }[]> };
  };

  it("shows gross, the bill's discount, net and % share; the discount is the Manager report's", async () => {
    const doc = await read("");
    const row = tikkaRow(doc);
    const price = sold[0]!.lines[0]!.unitPrice;
    expect(Number(row["discount"]) - Number(before["discount"])).toBeCloseTo(Math.round(price * 10) / 100, 1);
    expect(Number(row["net"])).toBeCloseTo(Number(row["gross"]) - Number(row["discount"]), 2);
    const summary = doc.sections.find((s) => s.key === "item-sales-summary")!.rows;
    const all = summary.find((r) => r.kind === "total" && r.cells["outlet"] === `${outlet}, all categories`)!.cells;
    expect(Number(all["discount"])).toBe(-(Number((await managerToday()).get("Discount"))));
    const shares = summary.filter((r) => r.kind === "row").reduce((s, r) => s + Number(r.cells["share"]), 0);
    expect(shares).toBeCloseTo(100, 0);
  });

  it("filters by outlet, bill type, who took the order and kitchen", async () => {
    const all = await read("");
    const id = (k: string, label: string) => all.choices[k]!.find((c) => c.label === label)?.value;
    expect(Number(tikkaRow(await read(`&outlet=${id("outlet", outlet)}`))["qty"])).toBe(Number(tikkaRow(all)["qty"]));
    expect(Number(tikkaRow(await read("&billType=dine_in"))["qty"])).toBe(Number(tikkaRow(all)["qty"]));
    /* Our bills are dine-in: as parcels they are not there. */
    expect(Number(tikkaRow(await read("&billType=parcel"))["qty"])).toBeLessThanOrEqual(Number(tikkaRow(all)["qty"]) - 3);
    const mine = tikkaRow(await read(`&takenBy=${id("takenBy", "NCITEM Waiter")}`));
    expect(Number(mine["qty"])).toBeGreaterThanOrEqual(3);
    const kitchen = await sql<{ id: string }>(
      "select distinct kot_kind_id::text as id from pos_order_lines where order_id = $1", [sold[0]!.id]);
    expect(Number(tikkaRow(await read(`&kitchen=${kitchen[0]!.id}`))["qty"])).toBe(Number(tikkaRow(all)["qty"]));
    const other = all.choices["kitchen"]!.find((c) => c.value !== kitchen[0]!.id);
    if (other) expect(Number(tikkaRow(await read(`&kitchen=${other.value}`))["qty"])).toBe(0);
  });

  it("by group lists the categories only; a bad filter is refused in words, on the screen and the file", async () => {
    const doc = await read("&mode=group");
    expect(doc.sections.map((s) => s.key)).toEqual(["item-sales-summary", "item-sales-nc"]);
    const bad = await call(gm, `/reports/item-sales?from=${day}&asOn=${day}&billType=takeout`);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("The bill type is dine-in, parcel or room service.");
    expect((await call(gm, `/reports/item-sales.csv?from=${day}&asOn=${day}&outlet=nope`)).status).toBe(400);
  });

  it("the file is the screen's question: it names the filter, and by group leaves the items out", async () => {
    const csv = async (extra: string) => {
      const res = await call(gm, `/reports/item-sales.csv?from=${day}&asOn=${day}${extra}`);
      expect(res.status, await res.clone().text()).toBe(200);
      return res.text();
    };
    expect(await csv("")).toContain("Every item sold");
    const grouped = await csv("&billType=parcel&mode=group");
    expect(grouped).toContain("Parcel");
    expect(grouped).not.toContain("Every item sold");
  });
});

describe("Item sales: the items given free (the owner, 28 December)", () => {
  const read = async (extra = "") => {
    const res = await call(gm, `/reports/item-sales?from=${day}&asOn=${day}${extra}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Doc & { choices: Record<string, { value: string; label: string }[]> };
  };
  const nc = (d: Doc) => d.sections.find((s) => s.key === "item-sales-nc")!.rows;
  const freeTikka = (d: Doc) => Number(nc(d).find((r) => r.kind === "row" && r.cells["item"] === "Paneer Tikka")?.cells["qty"] ?? 0);

  it("lists them at menu prices, the NC bills' own total, and in no sales figure", async () => {
    const doc = await read();
    const [t] = await sql<{ qty: string; value: string }>(
      `select sum(l.qty)::text as qty, sum(round(l.qty * l.unit_price, 2))::text as value
         from pos_orders o join pos_order_lines l on l.order_id = o.id and not l.voided join hotels h on h.id = o.hotel_id
        where h.code = '5EL' and o.status = 'no_charge' and o.business_date = $1::date`, [day]);
    expect(nc(doc)[0]).toMatchObject({ kind: "band" });
    expect(nc(doc).at(-1)).toMatchObject({ kind: "total",
      cells: { item: "All items given free", qty: Number(t!.qty), value: Number(t!.value) } });
    expect(freeTikka(doc)).toBeGreaterThanOrEqual(3);
    /* The sales half is the paid bills', to the paisa. */
    const [paid] = await sql<{ gross: string }>(
      `select sum(round(l.qty * l.unit_price, 2))::text as gross
         from pos_orders o join pos_order_lines l on l.order_id = o.id and not l.voided join hotels h on h.id = o.hotel_id
        where h.code = '5EL' and o.status = 'settled' and o.business_date = $1::date`, [day]);
    expect(doc.sections[0]!.rows.filter((r) => r.kind === "total").at(-1)!.cells["gross"]).toBe(Number(paid!.gross));
  });

  it("takes the outlet, bill type, taken by, kitchen and time filters; the till's does not touch it", async () => {
    const all = await read();
    const [g] = await sql<{ clk: string; outlet: string; kitchen: string }>(
      `select app.hotel_clock(o.hotel_id, o.nc_at, 'HH24:MI') as clk, o.outlet_id::text as outlet, l.kot_kind_id::text as kitchen
         from pos_orders o join pos_order_lines l on l.order_id = o.id where o.id = $1`, [given.id]);
    const [h, m] = g!.clk.split(":").map(Number);
    const at = (hours: number) => `${String((h! + hours + 24) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    for (const same of [`&outlet=${g!.outlet}`, "&billType=dine_in", `&kitchen=${g!.kitchen}`, `&till=${waiter}`,
                        `&timeFrom=${at(-1)}&timeTo=${at(1)}`]) {
      expect(freeTikka(await read(same)), same).toBe(freeTikka(all));
    }
    expect(freeTikka(await read(`&takenBy=${waiter}`))).toBe(3);
    expect(freeTikka(await read("&billType=parcel"))).toBe(0);
    expect(freeTikka(await read(`&timeFrom=${at(2)}&timeTo=${at(3)}`))).toBe(0);
  });

  it("by group: the categories only, the same total; and it is in the file", async () => {
    const rows = nc(await read("&mode=group"));
    expect(rows.find((r) => r.cells["category"] === tikkaCategory)!.cells["outlet"]).toBe(outlet);
    expect(rows.some((r) => "item" in r.cells)).toBe(false);
    expect(rows.at(-1)!.cells["value"]).toBe(nc(await read()).at(-1)!.cells["value"]);
    const csv = await (await call(gm, `/reports/item-sales.csv?from=${day}&asOn=${day}`)).text();
    expect(csv).toContain("Items given free (NC)");
    expect(csv).toContain("All items given free");
    for (const ext of ["pdf", "xlsx"]) {
      expect((await call(gm, `/reports/item-sales.${ext}?from=${day}&asOn=${day}`)).status, ext).toBe(200);
    }
  });
});

describe("Item sales: till and time of day (release 45)", () => {
  const read = async (extra: string) => {
    const res = await call(gm, `/reports/item-sales?from=${day}&asOn=${day}${extra}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as Doc & { choices: Record<string, { value: string; label: string }[]>; facts: { label: string; value: string }[] };
  };
  const qty = (d: Doc) => Number(tikkaRow(d)["qty"]);
  /** When our last bill was paid (the first may be a minute earlier), on the hotel's clock, and that clock moved by whole hours. */
  let clk = "";
  const shift = (hours: number) => {
    const [h, m] = clk.split(":").map(Number);
    return `${String((h! + hours + 24) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
  beforeAll(async () => {
    const [r] = await sql<{ c: string }>(
      "select app.hotel_clock(hotel_id, settled_at, 'HH24:MI') as c from pos_orders where id = $1", [sold.at(-1)!.id]);
    clk = r!.c;
  });

  it("keeps the bills paid in the window and drops those paid outside it, naming it on the report", async () => {
    const all = qty(await read(""));
    const inside = await read(`&timeFrom=${shift(-1)}&timeTo=${shift(1)}`);
    expect(qty(inside)).toBe(all);
    expect(inside.facts).toContainEqual({ label: "Time of day", value: `${shift(-1)} to ${shift(1)}`, kind: "text" });
    expect(qty(await read(`&timeFrom=${shift(2)}&timeTo=${shift(3)}`))).toBe(0);
  });

  it("runs a window across midnight: the evening and the small hours, not the middle of the day", async () => {
    /* From an hour on to now: wraps past 24:00 unless now is near the end of the day. */
    expect(qty(await read(`&timeFrom=${shift(1)}&timeTo=${shift(0)}`))).toBe(qty(await read("")));
    expect(qty(await read(`&timeFrom=${shift(1)}&timeTo=${shift(-1)}`))).toBe(0);
  });

  it("filters by till, and offers the cashiers who took a payment", async () => {
    const all = await read("");
    expect(all.choices["till"]!.map((c) => c.label)).toContain("NCITEM Manager");
    const mine = all.choices["till"]!.find((c) => c.label === "NCITEM Manager")!.value;
    /* Our two paid bills, 2 and 1: another file run first may leave a tikka of somebody else's. */
    expect(qty(await read(`&till=${mine}`))).toBe(3);
    expect(qty(await read(`&till=${waiter}`)), "the waiter paid no bill").toBe(0);
    expect((await read(`&till=${mine}`)).facts).toContainEqual({ label: "Till", value: "NCITEM Manager", kind: "text" });
  });

  it("refuses a time that is not a clock time, or only one end, in words, on the screen and the file", async () => {
    for (const bad of ["&timeFrom=25:00&timeTo=26:00", "&timeFrom=9:5&timeTo=10:00", "&till=nobody"]) {
      expect((await call(gm, `/reports/item-sales?from=${day}&asOn=${day}${bad}`)).status, bad).toBe(400);
      expect((await call(gm, `/reports/item-sales.csv?from=${day}&asOn=${day}${bad}`)).status, bad).toBe(400);
    }
    const one = await call(gm, `/reports/item-sales?from=${day}&asOn=${day}&timeFrom=12:00`);
    expect(one.status).toBe(400);
    expect(((await one.json()) as { error: string }).error).toBe("Give both the time to start and the time to end, or neither.");
  });

  it("the file carries the same filters", async () => {
    const res = await call(gm, `/reports/item-sales.csv?from=${day}&asOn=${day}&timeFrom=${shift(-1)}&timeTo=${shift(1)}&mode=group`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.text()).toContain(`${shift(-1)} to ${shift(1)}`);
  });

  /* MEMORY 518: the lists read `staff`, where a GM cannot see a group
     administrator (rostered at no hotel), so the Owner's till could not be picked. */
  it("offers the Owner to the GM, in Till and in Taken by, and filters by them", async () => {
    const owner = await theOwner();
    const made = await call(owner.id, "/till/orders/batch",
      { outlet: "REST", table: `${TAG} owner paid`, lines: [{ itemId: tikka, qty: 4 }], send: true });
    expect(made.status, await made.clone().text()).toBe(200);
    const { id } = (await made.json()) as { id: string };
    const paid = await call(owner.id, `/till/orders/${id}/settle`, { method: "cash" });
    expect(paid.status, await paid.clone().text()).toBe(200);

    const all = await read("");
    for (const list of ["till", "takenBy"]) {
      expect(all.choices[list], list).toContainEqual({ value: owner.id, label: owner.name });
    }
    const theirs = await read(`&till=${owner.id}&takenBy=${owner.id}`);
    expect(qty(theirs)).toBe(4);
    expect(theirs.facts).toContainEqual({ label: "Till", value: owner.name, kind: "text" });
    expect(theirs.facts).toContainEqual({ label: "Taken by", value: owner.name, kind: "text" });
  });
});

describe("GST sales register: the restaurant's bills (REP-21)", () => {
  type Row = { number: string; recipient: string | null; gstin: string | null; type: string;
    taxable: number; cgst: number; sgst: number; total: number };
  const register = async () => {
    const res = await call(gm, `/reports/gst-sales?from=${day}&to=${day}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as { rows: Row[]; restaurant: Row[] };
  };

  it("lists each bill paid at the outlet once, B2C, with its tax split as the bill prints it", async () => {
    const { restaurant } = await register();
    for (const o of sold) {
      const [no] = await sql<{ n: string }>("select order_no as n from pos_orders where id = $1", [o.id]);
      const mine = restaurant.filter((r) => r.number === no!.n);
      expect(mine).toHaveLength(1);
      const [t] = await sql<{ taxable: string; tax: string }>(
        `select sum(taxable)::text as taxable, sum(tax)::text as tax
           from app.pos_order_by_tax($1) where tax_scheme = 'gst'`, [o.id]);
      const r = mine[0]!;
      expect(r).toMatchObject({ gstin: null, type: "B2C", taxable: Number(t!.taxable) });
      expect(r.cgst + r.sgst).toBeCloseTo(Number(t!.tax), 2);
      expect(r.cgst).toBe(Math.round(Number(t!.tax) * 50) / 100);
      expect(r.total).toBeCloseTo(r.taxable + r.cgst + r.sgst, 2);
    }
  });

  it("leaves out NC bills, and its GST ties to the Manager report's restaurant CGST and SGST", async () => {
    const { restaurant } = await register();
    const nos = await sql<{ n: string }>("select order_no as n from pos_orders where id = any($1::uuid[])", [[asked.id, given.id]]);
    for (const n of nos) expect(restaurant.some((r) => r.number === n.n)).toBe(false);
    /* The Manager report counts every settled bill; the register leaves the
       ones charged to a room or a function to that stay's invoice. */
    const [elsewhere] = await sql<{ tax: string }>(
      `select coalesce(sum(r.tax), 0)::text as tax
         from pos_orders o cross join lateral app.pos_order_by_tax(o.id) r
         join hotels h on h.id = o.hotel_id
        where h.code = '5EL' and o.status = 'settled' and o.business_date = $1::date and r.tax_scheme = 'gst'
          and o.payment_method in ('room', 'function')`, [day]);
    const [outlets] = await sql<{ n: number }>(
      "select count(*)::int as n from pos_outlets o join hotels h on h.id = o.hotel_id where h.code = '5EL' and o.is_active");
    let managerGst = 0;
    const res = await call(gm, `/reports/manager?asOn=${day}`);
    for (const r of ((await res.json()) as Manager).sections.flatMap((s) => s.rows)) {
      if (/^Tax - (CGST|SGST) /.test(String(r.cells["label"] ?? ""))) managerGst += Number(r.cells["today"] ?? 0);
    }
    expect(outlets!.n).toBeGreaterThan(0);
    const registerGst = restaurant.reduce((s, r) => s + r.cgst + r.sgst, 0);
    expect(Math.round((registerGst + Number(elsewhere!.tax)) * 100) / 100).toBe(Math.round(managerGst * 100) / 100);
  });
});
