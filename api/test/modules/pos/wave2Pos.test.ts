import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   WAVE 2, THE RESTAURANT (D27-400, the council's plan)

   UXO-32  Close early stops every new order: Restaurant setup's people
           only. The till's rule let any waiter shut the restaurant.
   UXO-09  The restaurant's ready-made reasons: the GM's list, empty by
           default, carried on every order for the void, NC and Close
           unpaid boxes.
   Wave 1  At a hotel on automatic round-off the order says so, and a
           card settle takes what the button showed: the rupee.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "W2POS";
let hotel = "";
let owner = "";
let waiter = "";
let tikka = "";
let roundOffWas = "manual";

async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (as: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": as, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const post = (as: string, path: string, body: unknown = {}) => call(as, "POST", path, body);
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;

interface Order { id: string; status: string; gross: number; payable: number; autoRoundOff: boolean; reasons: string[] }

beforeAll(async () => {
  hotel = (await sql<{ id: string }>("select id::text from hotels where code = '5EL'"))[0]!.id;
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const [s] = await sql<{ id: string }>(
    `insert into staff (email, full_name) values ('w2pos-waiter@fidato.in', '${TAG} waiter')
     on conflict (email) do update set is_active = true returning id::text`);
  await sql(`insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'pos')
             on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s!.id, hotel]);
  waiter = s!.id;
  roundOffWas = (await sql<{ r: string }>("select pos_round_off as r from hotels where id = $1", [hotel]))[0]!.r;
  const menu = (await (await call(owner, "GET", "/till/menu")).json()) as
    { categories: { items: { id: string; name: string }[] }[] };
  tikka = menu.categories.flatMap((c) => c.items).find((i) => i.name === "Paneer Tikka")!.id;
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  const mine = "select id from pos_orders where table_ref like $1";
  try {
    await db.query("update hotels set pos_round_off = $2 where id = $1", [hotel, roundOffWas]);
    await db.query("update pos_outlets set reasons = '{}', closed_until = null, closed_reason = null where hotel_id = $1", [hotel]);
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders disable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table stock_movements disable trigger stock_movements_append_only");
    await db.query(`delete from stock_movements where pos_line_id in
                      (select id from pos_order_lines where order_id in (${mine}))`, [`${TAG}%`]);
    await db.query(`delete from pos_order_lines where order_id in (${mine})`, [`${TAG}%`]);
    await db.query(`delete from pos_order_tenders where order_id in (${mine})`, [`${TAG}%`]);
    await db.query(`delete from pos_orders where id in (${mine})`, [`${TAG}%`]);
    await db.query("delete from staff_hotels where staff_id = $1", [waiter]);
  } finally {
    await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders enable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table stock_movements enable trigger stock_movements_append_only");
    await db.end();
  }
  await closePool();
});

describe("Close early (UXO-32)", () => {
  it("refuses a waiter, closing or reopening; the owner closes and reopens", async () => {
    const shut = await post(waiter, "/till/outlet/REST/closed", { closed: true, until: "2h", reason: "power cut" });
    expect(shut.status).toBe(403);
    expect((await post(waiter, "/till/outlet/REST/closed", { closed: false })).status).toBe(403);
    const [still] = await sql<{ closed_until: string | null }>(
      "select closed_until::text from pos_outlets where hotel_id = $1 and code = 'REST'", [hotel]);
    expect(still!.closed_until).toBeNull();

    const byOwner = await post(owner, "/till/outlet/REST/closed", { closed: true, until: "2h", reason: "power cut" });
    expect(byOwner.status, await byOwner.clone().text()).toBe(200);
    expect((await post(owner, "/till/outlet/REST/closed", { closed: false })).status).toBe(200);
  });
});

describe("the restaurant's ready-made reasons (UXO-09)", () => {
  it("start empty, are the GM's to type, and travel with every order", async () => {
    await sql("update pos_outlets set reasons = '{}' where hotel_id = $1", [hotel]);
    const setup = (await (await call(owner, "GET", "/till/setup")).json()) as { restaurant: { reasons: string[] } };
    expect(setup.restaurant.reasons).toEqual([]);

    expect((await post(waiter, "/till/setup/reasons", { reasons: ["Walkout"] })).status).toBe(403);
    const bad = await post(owner, "/till/setup/reasons", { reasons: "Walkout" });
    expect(bad.status).toBe(409);
    const many = await post(owner, "/till/setup/reasons", { reasons: Array.from({ length: 21 }, (_, i) => `R${i}`) });
    expect(await reason(many)).toBe("At most 20 reasons.");
    const long = await post(owner, "/till/setup/reasons", { reasons: ["x".repeat(61)] });
    expect(long.status).toBe(409);

    const saved = await post(owner, "/till/setup/reasons",
      { reasons: [" Guest changed mind ", "", "Walkout", "Walkout"] });
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(((await saved.json()) as { reasons: string[] }).reasons).toEqual(["Guest changed mind", "Walkout"]);

    const opened = await post(waiter, "/till/orders", { outlet: "REST", table: `${TAG} R1` });
    expect(opened.status, await opened.clone().text()).toBe(200);
    expect(((await opened.json()) as Order).reasons).toEqual(["Guest changed mind", "Walkout"]);
  });
});

describe("automatic round-off on the pay buttons (Wave 1's open point)", () => {
  it("the order says so, and a card settle takes the rupee the button showed", async () => {
    await sql("update hotels set pos_round_off = 'manual' where id = $1", [hotel]);
    const opened = await post(owner, "/till/orders", { outlet: "REST", table: `${TAG} A1` });
    const { id } = (await opened.json()) as Order;
    const added = await post(owner, `/till/orders/${id}/lines`, { itemId: tikka, qty: 3 });
    expect(added.status, await added.clone().text()).toBe(200);
    expect(((await added.json()) as Order).autoRoundOff).toBe(false);

    await sql("update hotels set pos_round_off = 'automatic' where id = $1", [hotel]);
    const o = (await (await call(owner, "GET", `/till/orders/${id}`)).json()) as Order;
    expect(o.autoRoundOff).toBe(true);
    const paid = await post(owner, `/till/orders/${id}/settle`, { method: "card" });
    expect(paid.status, await paid.clone().text()).toBe(200);
    const after = (await paid.json()) as { order: Order } & Order;
    const settled = after.order ?? after;
    /* What the screen's Card button showed: toPay("card", payable, true). */
    expect(settled.payable).toBe(Math.round(o.gross));
  });
});
