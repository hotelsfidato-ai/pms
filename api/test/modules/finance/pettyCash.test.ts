import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { EXPENSE_CATEGORIES } from "../../../src/modules/finance/index.ts";

/* ══════════════════════════════════════════════════════════════════
   THE PETTY CASH BOOK - the owner's D27-370

   A paid-out from the desk's drawer or a restaurant's tin: a category of
   five, required of a new one; a photo of its bill, optional, stored and
   read back; and the Petty cash report, both places together, its totals
   counting what the drawer counts (approved, D27-242). Tagged PETTY.

   3 DECEMBER (the owner): money in says who gave it, with its slip's photo;
   the report is the petty cash book per cash point - opening, every line,
   the running balance, closing; and a hotel's switch makes the bill's photo
   required of an expense, refused by the server without it.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "PETTY";
async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const as = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64");
const upload = (who: string, path: string, bytes: Buffer, type: string) => {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(bytes)], "bill.png", { type }));
  return app.request(`/api/hotels/5EL${path}`, { method: "POST", headers: { "x-dev-staff-id": who }, body: form });
};
const reasonOf = async (res: Response) => ((await res.json()) as { reason: string }).reason;

const people: Record<string, string> = {};
const ids: Record<string, string> = {};

beforeAll(async () => {
  for (const role of ["front_desk", "gm", "housekeeping", "revenue_manager", "finance"]) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`petty-${role}@fidato.in`, `${TAG} ${role}`, `test-uid-petty-${role}`]);
    people[role] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'",
      [p!.id, role]);
  }
});

afterAll(async () => {
  const staff = Object.values(people);
  await sql("update hotels set expense_photo_required = false where code = '5EL'");
  const moved = `select id from cashier_movements where reason like $1 union all select id from pos_cash_movements where reason like $1`;
  await sql(`delete from approvals where subject_id in (${moved})`, [`${TAG}%`]);
  await sql(`delete from attachments where subject_id in (${moved})`, [`${TAG}%`]);
  await sql("delete from cashier_shifts where staff_id = any($1)", [staff]);
  await sql("delete from pos_cash_movements where reason like $1", [`${TAG}%`]);
  await sql("delete from staff_hotels where staff_id = any($1)", [staff]);
  await sql("update staff set is_active = false where id = any($1)", [staff]);
  await closePool();
});

describe("one list of five, and the database's the same five", () => {
  it("the server's list is the database's check, word for word", async () => {
    for (const table of ["pos_cash_movements", "cashier_movements"]) {
      const [c] = await sql<{ def: string }>(
        `select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1`, [`${table}_category_known`]);
      expect(c, table).toBeTruthy();
      expect([...c!.def.matchAll(/'(\w+)'::text/g)].map((m) => m[1]).filter((w) => w !== "expense"))
        .toEqual([...EXPENSE_CATEGORIES]);
    }
  });

  it("the restaurant's tin refuses any other word, and a category on money in", async () => {
    const [o] = await sql<{ id: string; hotel: string }>(
      "select o.id::text, o.hotel_id::text as hotel from pos_outlets o join hotels h on h.id = o.hotel_id where h.code = '5EL' limit 1");
    for (const [kind, category] of [["expense", "Food"], ["top_up", "Office"]]) {
      await expect(sql(
        `insert into pos_cash_movements (hotel_id, outlet_id, business_date, kind, amount, reason, recorded_by, category)
         values ($1, $2, current_date, $3, 1, $4, $5, $6)`, [o!.hotel, o!.id, kind, `${TAG} db`, people["gm"], category]))
        .rejects.toThrow(/category_known/);
    }
  });
});

describe("the front desk's paid-out (Cashiering)", () => {
  it("is refused without a category, or with another word, and nothing is written", async () => {
    const desk = people["front_desk"]!;
    const none = await as(desk, "POST", "/cashier-shift/movements", { kind: "expense", amount: 90, reason: `${TAG} none` });
    expect(none.status).toBe(409);
    expect(await reasonOf(none)).toMatch(/Which kind of expense/);
    const food = await as(desk, "POST", "/cashier-shift/movements",
      { kind: "expense", amount: 90, reason: `${TAG} none`, category: "Food" });
    expect(food.status).toBe(409);
    const cashIn = await as(desk, "POST", "/cashier-shift/movements",
      { kind: "top_up", amount: 90, reason: `${TAG} none`, category: "Office" });
    expect(await reasonOf(cashIn)).toMatch(/Only money paid out/);
    expect(await sql("select 1 from cashier_movements where reason = $1", [`${TAG} none`])).toHaveLength(0);
  });

  it("is recorded with its category, and shown with it", async () => {
    const desk = people["front_desk"]!;
    const res = await as(desk, "POST", "/cashier-shift/movements",
      { kind: "expense", amount: 250, reason: `${TAG} courier`, category: "Office" });
    expect(res.status, await res.clone().text()).toBe(200);
    ids["desk"] = ((await res.json()) as { id: string }).id;
    const d = (await (await as(desk, "GET", "/cashier-shift")).json()) as
      { shift: { movements: { id: string; category: string | null; photo: boolean }[] } };
    expect(d.shift.movements.find((m) => m.id === ids["desk"])).toMatchObject({ category: "Office", photo: false });
  });

  it("takes a photo of its bill afterwards, and gives the same bytes back", async () => {
    const desk = people["front_desk"]!;
    const path = `/cashier-shift/movements/${ids["desk"]}/photo`;
    expect((await upload(desk, path, Buffer.from("not a bill"), "text/plain")).status).toBe(409);
    const put = await upload(desk, path, PNG, "image/png");
    expect(put.status, await put.clone().text()).toBe(200);
    const got = await app.request(`/api/hotels/5EL${path}`, { headers: { "x-dev-staff-id": people["gm"]! } });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect([got.headers.get("content-security-policy"), got.headers.get("x-content-type-options")],
      "SEC-37").toEqual(["default-src 'none'; sandbox", "nosniff"]);
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
    const d = (await (await as(desk, "GET", "/cashier-shift")).json()) as
      { shift: { movements: { id: string; photo: boolean }[] } };
    expect(d.shift.movements.find((m) => m.id === ids["desk"])!.photo).toBe(true);
  });

  it("refuses the photo to who does not run a drawer, and on money to the safe; takes a Cash in's slip", async () => {
    const path = `/cashier-shift/movements/${ids["desk"]}/photo`;
    expect((await upload(people["housekeeping"]!, path, PNG, "image/jpeg")).status).toBe(403);
    const safe = await as(people["front_desk"]!, "POST", "/cashier-shift/movements",
      { kind: "withdrawal", amount: 10, reason: `${TAG} to safe` });
    const { id } = (await safe.json()) as { id: string };
    const res = await upload(people["front_desk"]!, `/cashier-shift/movements/${id}/photo`, PNG, "image/png");
    expect(res.status).toBe(409);
    expect(await reasonOf(res)).toMatch(/No such expense/);
    /* 3 December: a Cash in's slip takes the expense's door. */
    const cashIn = await as(people["front_desk"]!, "POST", "/cashier-shift/movements",
      { kind: "top_up", amount: 10, reason: `${TAG} change`, source: "other" });
    const { id: inId } = (await cashIn.json()) as { id: string };
    expect((await upload(people["front_desk"]!, `/cashier-shift/movements/${inId}/photo`, PNG, "image/png")).status)
      .toBe(200);
  });

  it("the desk's drawer refuses any other word, and a category on money in", async () => {
    const [shift] = await sql<{ id: string; hotel: string }>(
      "select id::text, hotel_id::text as hotel from cashier_shifts where staff_id = $1", [people["front_desk"]]);
    for (const [kind, category] of [["expense", "Food"], ["top_up", "Office"]]) {
      await expect(sql(
        `insert into cashier_movements (hotel_id, shift_id, kind, amount, reason, recorded_by, category)
         values ($1, $2, $3, 1, $4, $5, $6)`, [shift!.hotel, shift!.id, kind, `${TAG} db`, people["front_desk"], category]))
        .rejects.toThrow(/category_known/);
    }
  });
});

describe("the restaurant's paid-out (Close restaurant day, Cash)", () => {
  it("is refused without a category, and recorded with one, with its photo", async () => {
    const gm = people["gm"]!;
    const none = await as(gm, "POST", "/till/day-end/movements",
      { outlet: "REST", kind: "expense", amount: 80, reason: `${TAG} veg` });
    expect(none.status).toBe(409);
    expect(await reasonOf(none)).toMatch(/Which kind of expense/);
    expect(await sql("select 1 from pos_cash_movements where reason = $1", [`${TAG} veg`])).toHaveLength(0);

    const res = await as(gm, "POST", "/till/day-end/movements",
      { outlet: "REST", kind: "expense", amount: 80, reason: `${TAG} veg`, category: "Kitchen" });
    expect(res.status, await res.clone().text()).toBe(200);
    ids["till"] = ((await res.json()) as { id: string }).id;
    const path = `/till/day-end/movements/${ids["till"]}/photo`;
    expect((await upload(gm, path, PNG, "image/png")).status).toBe(200);
    const got = await app.request(`/api/hotels/5EL${path}`, { headers: { "x-dev-staff-id": gm } });
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
    const day = (await (await as(gm, "GET", "/till/day-end?outlet=REST")).json()) as
      { movements: { id: string; category: string | null; photo: boolean }[] };
    expect(day.movements.find((m) => m.id === ids["till"])).toMatchObject({ category: "Kitchen", photo: true });
  });
});

type Doc = { sections: Section[] };

type Row = { kind: string; cells: Record<string, string | number | null>; links?: Record<string, string> };
type Section = { key: string; title: string; note?: string; rows: Row[] };
const report = async (who: string, q = "") =>
  (await (await as(who, "GET", `/reports/petty-cash${q}`)).json()) as Doc & { sections: Section[]; facts: { label: string; value: unknown }[] };

describe("the Petty cash report", () => {
  it("lists both places in their books, by category, its totals counting only what is approved", async () => {
    /* The desk's courier is approved by the GM; the tin's veg waits. */
    const [ap] = await sql<{ id: string }>(
      "select id::text from approvals where subject_id = $1", [ids["desk"]]);
    expect((await as(people["gm"]!, "POST", `/approvals/${ap!.id}/approved`, {})).status).toBe(200);

    const res = await as(people["finance"]!, "GET", "/reports/petty-cash");
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = (await res.json()) as Doc & { sections: Section[] };
    const desk = doc.sections.find((s) => s.key === "book-desk")!;
    const tin = doc.sections.find((s) => s.key !== "book-desk" && s.rows.some((r) => r.cells["reason"] === `${TAG} veg`))!;
    const courier = desk.rows.find((r) => r.cells["reason"] === `${TAG} courier`)!;
    const veg = tin.rows.find((r) => r.cells["reason"] === `${TAG} veg`)!;
    expect(courier.cells).toMatchObject({ line: "Paid out", from: "Office", out: 250, approval: "Approved", photo: "Yes" });
    expect(courier.links!["photo"]).toBe(`/reports/petty-cash?photo=desk.${ids["desk"]}`);
    expect(veg.cells).toMatchObject({ from: "Kitchen", out: 80, approval: "Waiting", photo: "Yes" });

    const byCat = doc.sections.find((s) => s.key === "by-category")!.rows;
    const kitchen = byCat.find((r) => r.cells["category"] === "Kitchen")!;
    expect(Number(kitchen.cells["waiting"])).toBeGreaterThanOrEqual(80);
    /* Each book's closing row adds up its counted lines. */
    for (const book of [desk, tin]) {
      const lines = book.rows.filter((r) => r.kind === "row" && r.cells["line"] !== "Opening balance");
      const close = book.rows.at(-1)!;
      const counted = lines.filter((r) => r.cells["line"] === "Paid out"
        && (r.cells["approval"] === "Approved" || r.cells["approval"] === "Not asked"));
      expect(close.cells["out"]).toBeCloseTo(counted.reduce((s, r) => s + Number(r.cells["out"]), 0), 2);
    }
  });

  it("is refused to the revenue manager, on screen and as a file (D27-147, as Cashier shift)", async () => {
    expect((await as(people["revenue_manager"]!, "GET", "/reports/petty-cash")).status).toBe(403);
    expect((await as(people["revenue_manager"]!, "GET", "/reports/petty-cash.csv")).status).toBe(403);
    const csv = await as(people["finance"]!, "GET", "/reports/petty-cash.csv");
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain(`${TAG} courier`);
  });
});

/* ══ 3 December: money in, the book's balance, the proof ══════════ */

const form = (who: string, path: string, fields: Record<string, string>, bytes?: Buffer) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (bytes) f.set("file", new File([new Uint8Array(bytes)], "bill.png", { type: "image/png" }));
  return app.request(`/api/hotels/5EL${path}`, { method: "POST", headers: { "x-dev-staff-id": who }, body: f });
};
const countOf = async (reason: string) =>
  (await sql("select 1 from cashier_movements where reason = $1 union all select 1 from pos_cash_movements where reason = $1",
    [reason])).length;

it("migration 290 runs twice over itself", async () => {
  const file = readFileSync(new URL("../../../../db/migrations/290_petty_cash_money_in_and_proof.sql", import.meta.url), "utf8");
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("begin");
    await db.query(file);
    await db.query(file);
    const { rows } = await db.query(
      "select count(*)::int as n from app.test_hotel_hotels_columns() where column_name = 'expense_photo_required'");
    expect(rows[0].n).toBe(1);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
});

describe("money in says who gave it (3 December)", () => {
  it("is refused without who, with another word, or with a who on money out - at both cash points", async () => {
    const desk = people["front_desk"]!, gm = people["gm"]!;
    const r = `${TAG} in refused`;
    for (const [who, path, extra] of [[desk, "/cashier-shift/movements", {}], [gm, "/till/day-end/movements", { outlet: "REST" }]] as const) {
      const none = await as(who, "POST", path, { ...extra, kind: "top_up", amount: 100, reason: r });
      expect(none.status).toBe(409);
      expect(await reasonOf(none)).toMatch(/Who gave it/);
      expect((await as(who, "POST", path, { ...extra, kind: "top_up", amount: 100, reason: r, source: "safe" })).status).toBe(409);
      const out = await as(who, "POST", path, { ...extra, kind: "withdrawal", amount: 100, reason: r, source: "owner" });
      expect(await reasonOf(out)).toMatch(/Only money in/);
    }
    expect(await countOf(r)).toBe(0);
  });

  it("is recorded with who gave it and its slip's photo, and shown with them", async () => {
    const desk = people["front_desk"]!, gm = people["gm"]!;
    const res = await form(desk, "/cashier-shift/movements",
      { kind: "top_up", amount: "1000", reason: `${TAG} float from owner`, source: "owner" }, PNG);
    expect(res.status, await res.clone().text()).toBe(200);
    ids["in-desk"] = ((await res.json()) as { id: string }).id;
    const d = (await (await as(desk, "GET", "/cashier-shift")).json()) as
      { photoRequired: boolean; shift: { movements: { id: string; source: string | null; photo: boolean }[] } };
    expect(d.photoRequired).toBe(false);
    expect(d.shift.movements.find((m) => m.id === ids["in-desk"])).toMatchObject({ source: "owner", photo: true });

    const till = await as(gm, "POST", "/till/day-end/movements",
      { outlet: "REST", kind: "top_up", amount: 500, reason: `${TAG} from the bank`, source: "bank" });
    expect(till.status, await till.clone().text()).toBe(200);
    const day = (await (await as(gm, "GET", "/till/day-end?outlet=REST")).json()) as
      { movements: { reason: string; source: string | null }[] };
    expect(day.movements.find((m) => m.reason === `${TAG} from the bank`)!.source).toBe("bank");
  });

  it("the database refuses any other word, and a who on anything but money in", async () => {
    const [shift] = await sql<{ id: string; hotel: string }>(
      "select id::text, hotel_id::text as hotel from cashier_shifts where staff_id = $1", [people["front_desk"]]);
    for (const [kind, source] of [["top_up", "safe"], ["expense", "owner"]]) {
      await expect(sql(
        `insert into cashier_movements (hotel_id, shift_id, kind, amount, reason, recorded_by, source, category)
         values ($1, $2, $3, 1, $4, $5, $6, $7)`,
        [shift!.hotel, shift!.id, kind, `${TAG} db`, people["front_desk"], source, kind === "expense" ? "Other" : null]))
        .rejects.toThrow(/source_known/);
    }
  });
});

describe("the petty cash book's balance (3 December)", () => {
  it("runs from the first Cash in that says who gave it; a waiting expense leaves it as it was", async () => {
    const desk = people["front_desk"]!;
    const spent = await as(desk, "POST", "/cashier-shift/movements",
      { kind: "expense", amount: 300, reason: `${TAG} plumber`, category: "Maintenance" });
    expect(spent.status).toBe(200);
    const doc = await report(people["finance"]!);
    const book = doc.sections.find((s) => s.key === "book-desk")!;
    const rows = book.rows.filter((r) => r.kind === "row");
    expect(rows[0]!.cells).toMatchObject({ line: "Opening balance", balance: null });
    expect(book.note).toMatch(/starts at its first Cash in/);

    const at = (reason: string) => rows.findIndex((r) => r.cells["reason"] === reason);
    const start = rows.findIndex((r) => r.cells["line"] === "Money in" && r.cells["from"] !== null);
    /* Before the start, no balance; from it, each line moves it by what counts. */
    for (const r of rows.slice(1, start)) expect(r.cells["balance"]).toBeNull();
    let balance = 0;
    for (const r of rows.slice(start)) {
      const counts = r.cells["line"] === "Money in" || ["Approved", "Not asked"].includes(String(r.cells["approval"]));
      if (counts) balance += Number(r.cells["in"] ?? 0) - Number(r.cells["out"] ?? 0);
      expect(r.cells["balance"], String(r.cells["reason"])).toBeCloseTo(balance, 2);
    }
    const owner = rows[at(`${TAG} float from owner`)]!;
    expect(owner.cells).toMatchObject({ from: "The owner", in: 1000, photo: "Yes" });
    const plumber = rows[at(`${TAG} plumber`)]!;
    expect(plumber.cells["approval"]).toBe("Waiting");
    expect(plumber.cells["balance"]).toBe(rows[at(`${TAG} plumber`) - 1]!.cells["balance"]);
    expect(book.rows.at(-1)!.cells["balance"]).toBeCloseTo(balance, 2);

    /* The summary: the front desk's closing, and every point's added up. */
    const all = doc.sections.find((s) => s.key === "in-all")!.rows;
    expect(all.find((r) => r.cells["point"] === "Front desk")!.cells["closing"]).toBeCloseTo(balance, 2);
    expect(all.at(-1)!.kind).toBe("total");
    /* The proof: expenses without a photo are counted. */
    expect(Number(doc.facts.find((f) => f.label === "Expenses without a photo")!.value)).toBeGreaterThanOrEqual(1);
  });

  it("opens the next day on what was left: the opening balance from what is recorded", async () => {
    const d = (await (await as(people["front_desk"]!, "GET", "/cashier-shift")).json()) as { businessDate: string };
    const today = (await report(people["finance"]!)).sections.find((s) => s.key === "book-desk")!.rows.at(-1)!;
    const next = new Date(`${d.businessDate}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const day = next.toISOString().slice(0, 10);
    const doc = await report(people["finance"]!, `?from=${day}&asOn=${day}`);
    const book = doc.sections.find((s) => s.key === "book-desk")!;
    expect(book.rows[0]!.cells["balance"]).toBeCloseTo(Number(today.cells["balance"]), 2);
    expect(book.rows.at(-1)!.cells).toMatchObject({ in: 0, out: 0 });
    expect(book.rows.at(-1)!.cells["balance"]).toBeCloseTo(Number(today.cells["balance"]), 2);
    expect(book.note).toBeUndefined();
  });

  it("never counts another hotel's movement, nor takes a photo onto it through this hotel", async () => {
    const [other] = await sql<{ id: string }>(
      "select id::text from hotels where code <> '5EL' and is_active order by code limit 1");
    const [shift] = await sql<{ id: string }>(
      `insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, opened_by)
       values ($1, $2, current_date, 0, $2) returning id::text`, [other!.id, people["gm"]]);
    const [m] = await sql<{ id: string }>(
      `insert into cashier_movements (hotel_id, shift_id, kind, amount, reason, recorded_by, source)
       values ($1, $2, 'top_up', 777, $3, $4, 'owner') returning id::text`,
      [other!.id, shift!.id, `${TAG} elsewhere`, people["gm"]]);
    const res = await upload(people["front_desk"]!, `/cashier-shift/movements/${m!.id}/photo`, PNG, "image/png");
    expect(res.status).toBe(409);
    expect(await reasonOf(res)).toMatch(/No such expense here/);
    const doc = await report(people["finance"]!);
    expect(JSON.stringify(doc)).not.toContain(`${TAG} elsewhere`);
  });
});

describe("the photo of the bill, required by the hotel's switch (3 December)", () => {
  it("is switched by who sets the money up, not by reception", async () => {
    expect((await as(people["front_desk"]!, "PATCH", "/petty-cash-rules", { photoRequired: true })).status).toBe(403);
    expect((await as(people["gm"]!, "PATCH", "/petty-cash-rules", { photoRequired: "yes" })).status).toBe(409);
    expect((await as(people["gm"]!, "PATCH", "/petty-cash-rules", { photoRequired: true })).status).toBe(200);
    expect(await (await as(people["gm"]!, "GET", "/petty-cash-rules")).json()).toEqual({ photoRequired: true });
  });

  it("on: an expense without its photo is refused at both cash points, and nothing is written", async () => {
    const r = `${TAG} no photo`;
    const desk = await as(people["front_desk"]!, "POST", "/cashier-shift/movements",
      { kind: "expense", amount: 60, reason: r, category: "Office" });
    expect(desk.status).toBe(409);
    expect(await reasonOf(desk)).toMatch(/photo of the bill/);
    const till = await as(people["gm"]!, "POST", "/till/day-end/movements",
      { outlet: "REST", kind: "expense", amount: 60, reason: r, category: "Kitchen" });
    expect(till.status).toBe(409);
    expect(await countOf(r)).toBe(0);
    /* A file that is not a photo is no photo. */
    const text = await form(people["front_desk"]!, "/cashier-shift/movements",
      { kind: "expense", amount: "60", reason: r, category: "Office" }, Buffer.from("not a bill"));
    expect(text.status).toBe(409);
    expect(await countOf(r)).toBe(0);
    /* Money in is not asked for one. */
    expect((await as(people["front_desk"]!, "POST", "/cashier-shift/movements",
      { kind: "top_up", amount: 60, reason: `${TAG} in, no photo`, source: "office" })).status).toBe(200);
  });

  it("on: an expense with its photo in the same request is recorded with it, at both cash points", async () => {
    for (const [who, path, extra, table] of [
      [people["front_desk"]!, "/cashier-shift/movements", {}, "cashier_movements"],
      [people["gm"]!, "/till/day-end/movements", { outlet: "REST" }, "pos_cash_movements"],
    ] as const) {
      const r = `${TAG} with photo ${table}`;
      const res = await form(who, path, { ...extra, kind: "expense", amount: "70", reason: r, category: "Office" }, PNG);
      expect(res.status, await res.clone().text()).toBe(200);
      const { id } = (await res.json()) as { id: string };
      expect(await sql("select 1 from attachments where subject_table = $1 and subject_id = $2", [table, id]))
        .toHaveLength(1);
      expect(await sql("select 1 from approvals where subject_id = $1", [id])).toHaveLength(1);
    }
  });

  it("off again: an expense without a photo is recorded as before", async () => {
    expect((await as(people["gm"]!, "PATCH", "/petty-cash-rules", { photoRequired: false })).status).toBe(200);
    expect((await as(people["front_desk"]!, "POST", "/cashier-shift/movements",
      { kind: "expense", amount: 60, reason: `${TAG} photo later`, category: "Office" })).status).toBe(200);
  });
});

/* D19-2: the name came from `staff` and app.hotel_people; neither shows a
   colleague the Owner, a group administrator rostered at no hotel. */
describe("the Owner by name (D19-2)", () => {
  it("a paid-out the Owner recorded reads the Owner's name to the accountant", async () => {
    const [owner] = await sql<{ id: string; name: string }>(
      `select s.id::text, s.full_name as name from staff s
        where s.is_group_admin and s.is_active
          and not exists (select 1 from staff_hotels sh where sh.staff_id = s.id)
        order by s.created_at, s.id limit 1`);
    expect(owner, "the demo has a group administrator rostered at no hotel").toBeTruthy();
    const res = await as(owner!.id, "POST", "/till/day-end/movements",
      { outlet: "REST", kind: "expense", amount: 60, reason: `${TAG} owner's milk`, category: "Kitchen" });
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = await report(people["finance"]!);
    const line = doc.sections.flatMap((s) => s.rows).find((r) => r.cells["reason"] === `${TAG} owner's milk`)!;
    expect(line.cells).toMatchObject({ out: 60, by: owner!.name });
  });
});
