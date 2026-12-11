import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { openTillDay } from "../../drawer.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 42, LANE POS (migration 317)

   1. A KOT IS PRINTED ONLY WHEN THE PRINTER SAYS SO. The station claims a
      slip with `confirms`, then reports printed, sent (cannot say) or
      failed with the printer's reason. Failed - or a claim never answered -
      it is due again; the screens read "not printed" per kind with why.
   2. A STOP SLIP: a dish the kitchen has, struck, waits at its kind's
      station as a reprint naming the struck line, confirmed the same way.
   3. A UPI REFERENCE, COMPULSORY ONLY WHEN THE HOTEL SAYS SO.
   4. BILL HISTORY PAGED, with a time on From and To and a total per way of
      payment over every bill matched.

   Everything is tagged KOTCONF and removed afterwards; 5EL's switch is put
   back off.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "KOTCONF";
const PC = "device-kotconf-kitchen";

async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

let owner = "";
let chef = "";
let waiter = "";
let tikka = "";
let kitchen = "";
let putAwayTillDay: () => Promise<void>;
const orders: string[] = [];

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

type Slip = { orderId: string; kotNo: number; kindId: string; outcome?: string | null };
type Job = Slip & { id: string; stopLineId?: string | null };
const poll = async () =>
  (await (await call(chef, "POST", "/till/kot-stations/poll", { device: PC })).json()) as {
    due: Slip[]; recent: Slip[]; reprints: Job[];
  };
const dueFor = async (id: string) => (await poll()).due.filter((s) => s.orderId === id);
const printed = (id: string, kotNo: number, body: Record<string, unknown>) =>
  call(chef, "POST", `/till/orders/${id}/kot/${kotNo}/printed`, { device: PC, kind: kitchen, ...body });
const kitchenLine = async () => {
  const setup = (await (await call(owner, "GET", `/till/kot-setup?device=${PC}`)).json()) as {
    kinds: { id: string; notPrinted?: number; notPrintedWhy?: string | null; unconfirmed?: boolean }[];
  };
  return setup.kinds.find((k) => k.id === kitchen)!;
};

async function person(role: string): Promise<string> {
  const id = (await sql<{ id: string }>(
    `insert into staff (email, full_name) values ($1, $2)
     on conflict (email) do update set is_active = true returning id::text`,
    [`kotconf-${role}@fidato.in`, `${TAG} ${role}`]))[0]!.id;
  await sql("delete from staff_hotels where staff_id = $1", [id]);
  await sql(`insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'`, [id, role]);
  return id;
}

/** A Paneer Tikka on its own order, sent to the kitchen. */
async function sent(qty = 1): Promise<{ id: string; kotNo: number; lineId: string }> {
  const opened = await call(owner, "POST", "/till/orders", { outlet: "REST", table: `${TAG} ${orders.length}` });
  expect(opened.status, await opened.clone().text()).toBe(200);
  const { id } = (await opened.json()) as { id: string };
  orders.push(id);
  expect((await call(owner, "POST", `/till/orders/${id}/lines`, { itemId: tikka, qty })).status).toBe(200);
  const kot = await call(owner, "POST", `/till/orders/${id}/kot`);
  expect(kot.status, await kot.clone().text()).toBe(200);
  const [l] = await sql<{ id: string }>("select id::text from pos_order_lines where order_id = $1", [id]);
  return { id, kotNo: ((await kot.json()) as { kotNo: number }).kotNo, lineId: l!.id };
}

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  chef = await person("chef");
  waiter = await person("pos");
  const menu = (await (await call(owner, "GET", "/till/menu")).json()) as {
    categories: { items: { id: string; name: string }[] }[];
  };
  tikka = menu.categories.flatMap((c) => c.items).find((i) => i.name === "Paneer Tikka")!.id;
  kitchen = (await sql<{ id: string }>(
    `select id::text from pos_kot_kinds where hotel_id = (select id from hotels where code = '5EL') and role = 'food'`))[0]!.id;
  const res = await call(owner, "POST", "/till/kot-setup/this-computer",
    { device: PC, name: "KOTCONF Kitchen PC", kindIds: [kitchen], bills: false });
  expect(res.status, await res.clone().text()).toBe(200);
  putAwayTillDay = await openTillDay("5EL");
});

afterAll(async () => {
  await putAwayTillDay();
  await sql("update hotels set payment_reference_required = false where code = '5EL'");
  await sql("delete from pos_kot_reprints where order_id = any($1::uuid[])", [orders]);
  await sql("delete from pos_kot_prints where order_id = any($1::uuid[])", [orders]);
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("alter table pos_order_lines disable trigger pos_order_lines_frozen");
    await db.query("alter table pos_order_tenders disable trigger pos_order_tenders_no_delete_settled");
    await db.query("delete from pos_order_tenders where order_id = any($1::uuid[])", [orders]);
    await db.query("delete from pos_order_lines where order_id = any($1::uuid[])", [orders]);
    await db.query("delete from pos_orders where id = any($1::uuid[])", [orders]);
  } finally {
    await db.query("alter table pos_order_tenders enable trigger pos_order_tenders_no_delete_settled");
    await db.query("alter table pos_order_lines enable trigger pos_order_lines_frozen");
    await db.end();
  }
  await sql(`update pos_kot_kinds set station_id = null, station_since = null
              where station_id in (select id from pos_kot_stations where device = $1)`, [PC]);
  await sql("update pos_kot_stations set is_active = false where device = $1", [PC]);
  for (const id of [chef, waiter]) await sql("delete from staff_hotels where staff_id = $1", [id]);
  await closePool();
});

describe("a KOT is printed only when the printer says so (317)", () => {
  it("failed: due again, said per kind with the printer's reason; printed: done", async () => {
    const o = await sent();
    expect(await dueFor(o.id)).toHaveLength(1);
    expect(await (await printed(o.id, o.kotNo, { confirms: true })).json()).toEqual({ ok: true, claimed: true });
    expect(await dueFor(o.id), "claimed and printing: not due twice").toHaveLength(0);
    expect(await (await printed(o.id, o.kotNo, { confirms: true })).json(), "a second tab is told no")
      .toEqual({ ok: true, claimed: false });

    await printed(o.id, o.kotNo, { outcome: "failed", reason: "The printer is out of paper." });
    expect(await dueFor(o.id), "failed: on the list again").toHaveLength(1);
    const line = await kitchenLine();
    expect(line.notPrinted).toBeGreaterThanOrEqual(1);
    expect(line.notPrintedWhy).toBe("The printer is out of paper.");

    expect(await (await printed(o.id, o.kotNo, { confirms: true })).json(), "tried again")
      .toEqual({ ok: true, claimed: true });
    await printed(o.id, o.kotNo, { outcome: "printed" });
    expect(await dueFor(o.id)).toHaveLength(0);
    expect((await poll()).recent.find((s) => s.orderId === o.id)?.outcome).toBe("printed");
  });

  it("a claim never answered is due again after two minutes", async () => {
    const o = await sent();
    await printed(o.id, o.kotNo, { confirms: true });
    await sql("update pos_kot_prints set printed_at = now() - interval '3 minutes' where order_id = $1", [o.id]);
    expect(await dueFor(o.id)).toHaveLength(1);
    await printed(o.id, o.kotNo, { confirms: true });
    await printed(o.id, o.kotNo, { outcome: "printed" });
  });

  it("a page from before 317 (no confirms) is 'sent': done, and the kind says not confirmed", async () => {
    const o = await sent();
    expect(await (await printed(o.id, o.kotNo, {})).json()).toEqual({ ok: true, claimed: true });
    expect(await dueFor(o.id)).toHaveLength(0);
    expect((await kitchenLine()).unconfirmed).toBe(true);
  });

  it("refuses an outcome it does not know, in words", async () => {
    const o = await sent();
    const res = await printed(o.id, o.kotNo, { outcome: "maybe" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toBe("Printed, sent or failed?");
  });
});

describe("a STOP slip when a sent dish is struck (317)", () => {
  it("the cross on a sent dish waits at the kitchen's computer, naming the line, and is confirmed", async () => {
    const o = await sent();
    const struck = await call(owner, "POST", `/till/orders/${o.id}/lines/${o.lineId}/void`, { reason: "Guest changed mind" });
    expect(struck.status, await struck.clone().text()).toBe(200);
    const job = (await poll()).reprints.find((r) => r.orderId === o.id);
    expect(job?.stopLineId).toBe(o.lineId);
    const docket = (await (await call(chef, "GET", `/till/orders/${o.id}/kot/${o.kotNo}?kind=${kitchen}`)).json()) as {
      struck: { id: string; reason: string }[];
    };
    expect(docket.struck.find((s) => s.id === o.lineId)?.reason).toBe("Guest changed mind");

    const claim = (body: Record<string, unknown>) =>
      call(chef, "POST", `/till/kot-reprints/${job!.id}/printed`, { device: PC, ...body });
    expect(await (await claim({ confirms: true })).json()).toEqual({ ok: true, claimed: true });
    await claim({ outcome: "failed", reason: "The printer's cover is open." });
    expect((await poll()).reprints.some((r) => r.id === job!.id), "failed: waits again").toBe(true);
    await claim({ confirms: true });
    await claim({ outcome: "printed" });
    expect((await poll()).reprints.some((r) => r.id === job!.id)).toBe(false);
  });

  it("one fewer of a sent dish makes one too; a dish never sent makes none", async () => {
    const o = await sent(2);
    const fewer = await call(owner, "POST", `/till/orders/${o.id}/lines/${o.lineId}/qty`, { qty: 1, reason: "Too many" });
    expect(fewer.status, await fewer.clone().text()).toBe(200);
    expect((await poll()).reprints.filter((r) => r.orderId === o.id && r.stopLineId)).toHaveLength(1);

    const opened = await call(owner, "POST", "/till/orders", { outlet: "REST", table: `${TAG} unsent` });
    const { id } = (await opened.json()) as { id: string };
    orders.push(id);
    await call(owner, "POST", `/till/orders/${id}/lines`, { itemId: tikka, qty: 1 });
    const [l] = await sql<{ id: string }>("select id::text from pos_order_lines where order_id = $1", [id]);
    expect((await call(owner, "POST", `/till/orders/${id}/lines/${l!.id}/void`, {})).status).toBe(200);
    expect((await poll()).reprints.filter((r) => r.orderId === id)).toHaveLength(0);
  });
});

describe("a UPI reference, compulsory when the hotel says so (317)", () => {
  it("off: a UPI bill settles with no reference; on: refused in words; with one, settled and listed", async () => {
    const a = await sent();
    expect((await call(owner, "POST", `/till/orders/${a.id}/settle`, { method: "upi" })).status).toBe(200);

    expect((await call(waiter, "POST", "/till/setup/payment-reference", { required: true })).status,
      "a waiter may not turn it on").toBe(403);
    expect((await call(owner, "POST", "/till/setup/payment-reference", { required: true })).status).toBe(200);
    expect(((await (await call(owner, "GET", "/till/setup")).json()) as { paymentReferenceRequired: boolean })
      .paymentReferenceRequired).toBe(true);

    const b = await sent();
    const refused = await call(owner, "POST", `/till/orders/${b.id}/settle`, { method: "upi" });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { reason: string }).reason).toMatch(/UPI payment's reference/);
    const owed = ((await (await call(owner, "GET", `/till/orders/${b.id}`)).json()) as { payable: number }).payable;
    const split = await call(owner, "POST", `/till/orders/${b.id}/settle`,
      { tenders: [{ method: "upi", amount: owed - 1 }, { method: "card", amount: 1, reference: "APPR 9" }] });
    expect(((await split.json()) as { reason: string }).reason, "a split's UPI part too").toMatch(/UPI payment's reference/);
    const ok = await call(owner, "POST", `/till/orders/${b.id}/settle`, { method: "upi", reference: " UTR 4521 " });
    expect(ok.status, await ok.clone().text()).toBe(200);
    const [t] = await sql<{ reference: string }>("select reference from pos_order_tenders where order_id = $1", [b.id]);
    expect(t!.reference).toBe("UTR 4521");
    /* A card's reference is asked, never compulsory. */
    const c = await sent();
    expect((await call(owner, "POST", `/till/orders/${c.id}/settle`, { method: "card" })).status).toBe(200);
    await call(owner, "POST", "/till/setup/payment-reference", { required: false });
  });
});

describe("Bill history paged, with times and the settlement register (P1 item 10)", () => {
  const ask = async (q: string) => {
    const res = await call(owner, "GET", `/till/bills?table=${TAG}&${q}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as {
      bills: { id: string; references: string[] }[]; capped: boolean; matched: number | null; offset: number;
      totals: { method: string; bills: number; amount: number }[];
    };
  };
  it("pages through every bill, counts them all, totals each way over all of them", async () => {
    const all = await ask("limit=500");
    expect(all.matched).toBe(3);
    const first = await ask("limit=2");
    const second = await ask("limit=2&offset=2");
    expect([first.bills.length, first.capped, second.bills.length, second.capped]).toEqual([2, true, 1, false]);
    expect(new Set([...first.bills, ...second.bills].map((b) => b.id)).size).toBe(3);
    expect(first.totals, "the register covers every page")
      .toEqual(all.totals);
    const upi = all.totals.find((t) => t.method === "upi");
    expect(upi?.bills).toBe(2);
    expect(all.bills.flatMap((b) => b.references)).toContain("upi UTR 4521");
  });
  it("a time narrows to when the bill was settled; a time without its date is refused", async () => {
    const [d] = await sql<{ d: string }>("select to_char(app.business_date(id), 'YYYY-MM-DD') as d from hotels where code = '5EL'");
    /* One bill settled at 08:00 on the hotel's clock, the others at 20:00. */
    const settled = await sql<{ id: string }>(
      "select id::text from pos_orders where table_ref like $1 and status = 'settled' order by opened_at", [`${TAG}%`]);
    const at = (id: string, hhmm: string) => sql(
      `update pos_orders o set settled_at = (o.business_date + $2::time) at time zone h.timezone
         from hotels h where h.id = o.hotel_id and o.id = $1`, [id, hhmm]);
    for (const [i, b] of settled.entries()) await at(b.id, i === 0 ? "08:00" : "20:00");
    expect((await ask(`from=${d!.d}&to=${d!.d}&fromTime=09:00`)).bills.map((b) => b.id).sort())
      .toEqual(settled.slice(1).map((b) => b.id).sort());
    expect((await ask(`from=${d!.d}&to=${d!.d}&toTime=08:30`)).bills.map((b) => b.id)).toEqual([settled[0]!.id]);
    const none = await call(owner, "GET", `/till/bills?table=${TAG}&fromTime=10:00`);
    expect(((await none.json()) as { reason: string }).reason).toBe("A time needs its date.");
    const bad = await call(owner, "GET", `/till/bills?table=${TAG}&from=${d!.d}&fromTime=25:00`);
    expect(((await bad.json()) as { reason: string }).reason).toBe("Times are written 18:30.");
  });
});
