import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import * as storage from "../../../src/storage.ts";
import { openDrawer } from "../../drawer.ts";

/* ══════════════════════════════════════════════════════════════════
   THE FLOAT KEPT AND THE CASH DEPOSITS LOG - D27-190, D27-191

   A close keeps a float and the rest is cash to deposit, plus what went to
   the safe, less change brought from it. The GM records each deposit
   against the day it banks; only the owner or the accountant verifies,
   and only with the slip's photo and once the day adds up or is explained.
   Append-only. Everything is tagged CASHDEP and put away afterwards; the
   days used are 200 days back, which nothing else in the suite touches.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "CASHDEP";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64");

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

const people: Record<string, string> = {};
let hotel = "";
let day = "";       // a closed day with the float kept at every close
let before = "";    // a close from before the release: no float kept
let restaurant = "";

type Day = { date: string; points: { point: string; amount: number | null }[];
             toDeposit: number | null; deposited: number; difference: number | null; red: boolean };
type View = { canRecord: boolean; canVerify: boolean; days: Day[];
              deposits: { id: string; amount: number; verifiedAt: string | null; reversed: boolean }[] };
const view = async (who = people["gm"]!) => (await (await as(who, "GET", "/cash-deposits")).json()) as View;
const dayOf = async (date = day) => (await view()).days.find((d) => d.date === date);

beforeAll(async () => {
  hotel = (await sql<{ id: string }>("select id::text from hotels where code = '5EL'"))[0]!.id;
  const [dates] = await sql<{ d: string; b: string }>(
    `select (app.business_date($1) - 200)::text as d, (app.business_date($1) - 201)::text as b`, [hotel]);
  day = dates!.d;
  before = dates!.b;
  people["owner"] = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  for (const role of ["gm", "hotel_manager", "front_desk", "finance", "read_only"]) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`cashdep-${role}@fidato.in`, `${TAG} ${role}`, `test-uid-cashdep-${role}`]);
    people[role] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
  }
  const gm = people["gm"]!;
  const [outlet] = await sql<{ id: string; name: string }>(
    "select id::text, name from pos_outlets where hotel_id = $1 and code = 'REST'", [hotel]);
  restaurant = outlet!.name;
  for (const d of [day, before]) {
    await sql("delete from cashier_shifts where hotel_id = $1 and business_date = $2::date", [hotel, d]);
    await sql("delete from pos_cash_movements where hotel_id = $1 and business_date = $2::date", [hotel, d]);
    await sql("delete from pos_day_ends where hotel_id = $1 and business_date = $2::date", [hotel, d]);
  }

  /* The desk: 11,000 counted, 1,000 kept, 3,000 sent to the safe, 500 of
     change brought from it = 12,500. A handover keeps the whole drawer = 0. */
  const [shift] = await sql<{ id: string }>(
    `insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash,
                                 kept_cash, closed_by, closed_at)
     values ($1, $2, $3::date, 1000, 11000, 1000, $2, now()) returning id::text`, [hotel, gm, day]);
  await sql(`insert into cashier_movements (hotel_id, shift_id, kind, amount, reason, recorded_by)
             values ($1, $2, 'withdrawal', 3000, '${TAG} to the safe', $3),
                    ($1, $2, 'top_up', 500, '${TAG} change', $3)`, [hotel, shift!.id, gm]);
  await sql(`insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash,
                                         kept_cash, handed_to, closed_by, closed_at)
             values ($1, $2, $3::date, 0, 2000, 2000, $4, $4, now())`,
    [hotel, people["hotel_manager"], day, gm]);
  /* The restaurant: 6,000 counted, 1,000 kept = 5,000. */
  await sql(`insert into pos_day_ends (hotel_id, outlet_id, business_date, opening_cash, counted_cash,
                                       kept_cash, closed_by, closed_at)
             values ($1, $2, $3::date, 1000, 6000, 1000, $4, now())`, [hotel, outlet!.id, day, gm]);
  /* Before the release: a close with no float kept. */
  await sql(`insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash,
                                         closed_by, closed_at)
             values ($1, $2, $3::date, 0, 4000, $2, now())`, [hotel, gm, before]);
});

afterAll(async () => {
  const files = await sql<{ storage_key: string }>(
    "select storage_key from attachments where subject_table = 'cash_deposits'");
  for (const f of files) await storage.remove(f.storage_key);
  await sql("delete from attachments where subject_table = 'cash_deposits'");
  await sql("delete from cash_deposit_notes where hotel_id = $1", [hotel]);
  await sql("delete from cash_deposits where reverses_id is not null and hotel_id = $1", [hotel]);
  await sql("delete from cash_deposits where hotel_id = $1", [hotel]);
  for (const d of [day, before]) {
    await sql("delete from cashier_shifts where hotel_id = $1 and business_date = $2::date", [hotel, d]);
    await sql("delete from pos_day_ends where hotel_id = $1 and business_date = $2::date", [hotel, d]);
  }
  const ids = Object.entries(people).filter(([r]) => r !== "owner").map(([, id]) => id);
  await sql("delete from staff_hotels where staff_id = any($1)", [ids]);
  await sql("update staff set is_active = false where id = any($1)", [ids]);
  await closePool();
});

describe("cash to deposit (D27-191)", () => {
  it("is each close's count less its float kept, plus the safe, less the change from it", async () => {
    const d = await dayOf();
    expect(d, "the closed day is listed").toBeTruthy();
    expect(d!.points).toEqual([
      { point: "Front desk", amount: 12500 },
      { point: restaurant, amount: 5000 },
    ]);
    expect(d!.toDeposit).toBe(17500);
    expect(d!.red, "nothing deposited yet").toBe(true);
    /* The log starts from the release: a day whose closes kept no figure is not listed. */
    expect(await dayOf(before)).toBeUndefined();
  });

  it("is not for reception or the hotel manager, who neither see nor record it", async () => {
    expect((await as(people["front_desk"]!, "GET", "/cash-deposits")).status).toBe(403);
    const res = await as(people["hotel_manager"]!, "POST", "/cash-deposits",
      { businessDate: day, amount: 100, depositedOn: day, bank: "SBI", slipNo: "X1" });
    expect(res.status, await res.clone().text()).toBe(403);
    expect(await sql("select 1 from cash_deposits where hotel_id = $1", [hotel])).toHaveLength(0);
    const viewer = await view(people["read_only"]!);
    expect([viewer.canRecord, viewer.canVerify]).toEqual([false, false]);
  });
});

describe("a deposit, recorded and verified (D27-190, D27-191)", () => {
  let id = "";
  it("is recorded by the GM against the day it banks", async () => {
    const res = await as(people["gm"]!, "POST", "/cash-deposits",
      { businessDate: day, amount: 15000, depositedOn: day, bank: "SBI Akkalkot", slipNo: "45021" });
    expect(res.status, await res.clone().text()).toBe(200);
    id = ((await res.json()) as { id: string }).id;
    const d = await dayOf();
    expect([d!.deposited, d!.difference, d!.red]).toEqual([15000, 2500, true]);
  });

  it("is verified by neither the GM, nor anybody without the slip's photo, nor on a red day", async () => {
    expect((await as(people["gm"]!, "POST", `/cash-deposits/${id}/verify`, {})).status).toBe(403);
    const noPhoto = await as(people["finance"]!, "POST", `/cash-deposits/${id}/verify`, {});
    expect(((await noPhoto.json()) as { reason: string }).reason).toMatch(/photo of the bank's slip/);

    const form = new FormData();
    form.set("table", "cash_deposits");
    form.set("id", id);
    form.set("file", new File([new Uint8Array(PNG)], "slip.png", { type: "image/png" }));
    const up = await app.request("/api/hotels/5EL/attachments",
      { method: "POST", headers: { "x-dev-staff-id": people["gm"]! }, body: form });
    expect(up.status, await up.clone().text()).toBe(200);

    const red = await as(people["finance"]!, "POST", `/cash-deposits/${id}/verify`, {});
    expect(red.status).toBe(409);
    expect(((await red.json()) as { reason: string }).reason).toMatch(/nobody has explained/);
  });

  it("is verified by the accountant once the day is explained, once, and never reversed after", async () => {
    const why = await as(people["gm"]!, "POST", `/cash-deposits/days/${day}/explain`,
      { reason: "2,500 kept back for the week's petty cash" });
    expect(why.status, await why.clone().text()).toBe(200);
    expect((await dayOf())!.red).toBe(false);

    const ok = await as(people["finance"]!, "POST", `/cash-deposits/${id}/verify`, {});
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await as(people["owner"]!, "POST", `/cash-deposits/${id}/verify`, {})).status).toBe(409);
    const back = await as(people["gm"]!, "POST", `/cash-deposits/${id}/reverse`, { reason: "wrong" });
    expect(((await back.json()) as { reason: string }).reason).toMatch(/verified deposit cannot be reversed/);
  });

  it("is reversed by a line of its own, once; a later entry asks for the day's explanation again", async () => {
    const more = await as(people["gm"]!, "POST", "/cash-deposits",
      { businessDate: day, amount: 1000, depositedOn: day, bank: "SBI Akkalkot", slipNo: "45022" });
    const extra = ((await more.json()) as { id: string }).id;
    expect((await dayOf())!.red, "explained before this entry").toBe(true);

    expect((await as(people["gm"]!, "POST", `/cash-deposits/${extra}/reverse`, {})).status).toBe(409);
    const rev = await as(people["gm"]!, "POST", `/cash-deposits/${extra}/reverse`, { reason: "typed twice" });
    expect(rev.status, await rev.clone().text()).toBe(200);
    expect((await as(people["gm"]!, "POST", `/cash-deposits/${extra}/reverse`, { reason: "again" })).status).toBe(409);
    const d = await dayOf();
    expect(d!.deposited).toBe(15000);
    expect((await view()).deposits.find((x) => x.id === extra)!.reversed).toBe(true);
  });
});

describe("the log is append-only in the database", () => {
  it("refuses an edit and a delete, even from the app's own connection", async () => {
    const [row] = await sql<{ id: string }>(
      "select id::text from cash_deposits where hotel_id = $1 and reverses_id is null limit 1", [hotel]);
    await expect(withUser(people["gm"]!, (c) =>
      c.query("update cash_deposits set amount = 1 where id = $1", [row!.id]))).rejects.toThrow();
    await expect(withUser(people["gm"]!, (c) =>
      c.query("delete from cash_deposits where id = $1", [row!.id]))).rejects.toThrow();
  });
});

describe("the float kept at every close (D27-191)", () => {
  it("is typed at the desk's close, with a name or without, and only that much is kept (D27-202)", async () => {
    const clerk = people["front_desk"]!;
    await sql("delete from cashier_shifts where staff_id = $1 and closed_at is null", [clerk]);
    /* Opened directly, not by hand: a hand open is refused while anybody
       else's drawer is open (4 December), and 5EL's other files hold some. */
    await openDrawer("5EL", clerk);
    expect((await as(clerk, "POST", "/cashier-shift/count",
      { denominations: [{ value: 500, count: 2 }] })).status).toBe(200);
    const blank = await as(clerk, "POST", "/cashier-shift/close", { varianceReason: `${TAG} found` });
    expect(blank.status).toBe(409);
    expect(((await blank.json()) as { reason: string }).reason).toMatch(/float is kept/);
    /* A name alone keeps nothing by itself: the figure is typed. */
    const named = await as(clerk, "POST", "/cashier-shift/close",
      { varianceReason: `${TAG} found`, handOverTo: people["gm"] });
    expect(named.status).toBe(409);
    const handed = await as(clerk, "POST", "/cashier-shift/close",
      { varianceReason: `${TAG} found`, handOverTo: people["gm"], keptCash: 600 });
    expect(handed.status, await handed.clone().text()).toBe(200);
    const [s] = await sql<{ kept: string }>(
      "select kept_cash::text as kept from cashier_shifts where staff_id = $1 order by closed_at desc limit 1", [clerk]);
    expect(Number(s!.kept)).toBe(600);
    await sql("delete from cashier_shifts where staff_id = $1", [clerk]);
  });
});

/* ══════════════════════════════════════════════════════════════════
   A BANK HOLIDAY: SEVERAL DAYS ON ONE SLIP, AND THE CASH RECONCILIATION
   (the owner, 2 December)

   A week 230 to 226 days back, which nothing else here touches:
     W0  the desk: opened on 500, took 2,000 in cash, gave 300 back on a
         refund, paid out 100; counted 2,100, kept 500 = 1,600 to deposit.
         The restaurant: opened on 1,000, a due of 800 collected in cash,
         50 paid out; counted 1,750, kept 1,000 = 750. Day: 2,350, banked
         day by day on slip R-101.
     W1-W3  the bank holiday: the restaurant alone, 1,000 / 1,200 / 1,400
         collected and counted, nothing kept - banked together on W4, one
         slip, C-4471 (after a wrong C-4470 is reversed).
     W4  the restaurant: 900, not banked; explained.
   ══════════════════════════════════════════════════════════════════ */
describe("a collective slip after a bank holiday, and the cash reconciliation (2 December)", () => {
  const W: string[] = [];
  let shut = "";      // a day no cash point closed on
  let outletId = "";
  let stayId = "";
  let guestId = "";
  let folioId = "";

  async function tx(fn: (q: (t: string, v?: unknown[]) => Promise<{ id: string }[]>) => Promise<void>) {
    const db = new (await import("pg")).default.Client({ connectionString: SUPER });
    await db.connect();
    try {
      await db.query("begin");
      await fn(async (t, v = []) => (await db.query(t, v)).rows as { id: string }[]);
      await db.query("commit");
    } catch (e) { await db.query("rollback"); throw e; } finally { await db.end(); }
  }

  beforeAll(async () => {
    const [d] = await sql<{ w: string[]; shut: string }>(
      `select array(select (app.business_date($1) - 230 + i)::text from generate_series(0, 4) i) as w,
              (app.business_date($1) - 225)::text as shut`, [hotel]);
    W.push(...d!.w);
    shut = d!.shut;
    const gm = people["gm"]!;
    outletId = (await sql<{ id: string }>(
      "select id::text from pos_outlets where hotel_id = $1 and code = 'REST'", [hotel]))[0]!.id;
    for (const x of [...W, shut]) {
      await sql("delete from cashier_shifts where hotel_id = $1 and business_date = $2::date", [hotel, x]);
      await sql("delete from pos_cash_movements where hotel_id = $1 and business_date = $2::date", [hotel, x]);
      await sql("delete from pos_day_ends where hotel_id = $1 and business_date = $2::date", [hotel, x]);
    }

    /* W0's desk: a drawer of the past, a cash payment and a cash refund in it. */
    const [shift] = await sql<{ id: string }>(
      `insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash, kept_cash,
                                   opened_at, closed_by, closed_at)
       values ($1, $2, $3::date, 500, 2100, 500, now() - interval '30 days', $2, now() - interval '29 days')
       returning id::text`, [hotel, gm, W[0]]);
    await sql(`insert into cashier_movements (hotel_id, shift_id, kind, amount, reason, recorded_by)
               values ($1, $2, 'expense', 100, '${TAG} vegetables', $3)`, [hotel, shift!.id, gm]);
    guestId = (await sql<{ id: string }>(`insert into guests (full_name) values ('${TAG} Guest') returning id::text`))[0]!.id;
    stayId = (await sql<{ id: string }>(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 order by code limit 1),
               $3::date, $3::date + 1, 1000, 'checked_out') returning id::text`, [hotel, guestId, W[0]]))[0]!.id;
    folioId = (await sql<{ id: string }>(
      "insert into folios (hotel_id, reservation_id, bill_to) values ($1, $2, 'guest') returning id::text",
      [hotel, stayId]))[0]!.id;
    await tx(async (q) => {
      const [p] = await q(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount,
                                                       posted_by, created_at)
                           values ($1, $2, $3::date, 'payment', 'Paid', -2000, $4, now() - interval '29 days 12 hours')
                           returning id`, [hotel, folioId, W[0], gm]);
      await q("insert into payments (hotel_id, posting_id, method, amount) values ($1, $2, 'cash', 2000)", [hotel, p!.id]);
    });
    await tx(async (q) => {
      const [p] = await q(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount,
                                                       posted_by, created_at)
                           values ($1, $2, $3::date, 'refund', 'Refund', 300, $4, now() - interval '29 days 6 hours')
                           returning id`, [hotel, folioId, W[0], gm]);
      await q(`insert into refunds (hotel_id, posting_id, method, method_label, amount, reason, refunded_by)
               values ($1, $2, 'cash', 'Cash', 300, '${TAG} overpaid', $3)`, [hotel, p!.id, gm]);
    });

    /* The restaurant, every day of the week: day, opening, collected, paid out, kept. */
    const rest: [string, number, number, number, number][] = [
      [W[0]!, 1000, 800, 50, 1000], [W[1]!, 0, 1000, 0, 0], [W[2]!, 0, 1200, 0, 0],
      [W[3]!, 0, 1400, 0, 0], [W[4]!, 0, 900, 0, 0]];
    for (const [day, opening, collected, out, kept] of rest) {
      await sql(`insert into pos_cash_movements (hotel_id, outlet_id, business_date, kind, amount, reason, recorded_by)
                 values ($1, $2, $3::date, 'due_collection', $4, '${TAG} due', $5)`, [hotel, outletId, day, collected, gm]);
      if (out) {
        await sql(`insert into pos_cash_movements (hotel_id, outlet_id, business_date, kind, amount, reason, recorded_by)
                   values ($1, $2, $3::date, 'expense', $4, '${TAG} gas', $5)`, [hotel, outletId, day, out, gm]);
      }
      await sql(`insert into pos_day_ends (hotel_id, outlet_id, business_date, opening_cash, counted_cash, kept_cash,
                                           closed_by, closed_at)
                 values ($1, $2, $3::date, $4, $5, $6, $7, now())`,
        [hotel, outletId, day, opening, opening + collected - out, kept, gm]);
    }
  });

  afterAll(async () => {
    for (const x of [...W, shut]) {
      await sql("delete from cashier_shifts where hotel_id = $1 and business_date = $2::date", [hotel, x]);
      await sql("delete from pos_cash_movements where hotel_id = $1 and business_date = $2::date", [hotel, x]);
      await sql("delete from pos_day_ends where hotel_id = $1 and business_date = $2::date", [hotel, x]);
    }
    /* The guest's bill is append-only; this file's own is put away with it. */
    const db = new (await import("pg")).default.Client({ connectionString: SUPER });
    await db.connect();
    try {
      await db.query("alter table folio_postings disable trigger folio_postings_append_only");
      await db.query("delete from refunds where posting_id in (select id from folio_postings where folio_id = $1)", [folioId]);
      await db.query("delete from payments where posting_id in (select id from folio_postings where folio_id = $1)", [folioId]);
      await db.query("delete from folio_postings where folio_id = $1", [folioId]);
      await db.query("delete from folios where id = $1", [folioId]);
      await db.query("delete from reservations where id = $1", [stayId]);
      /* The guest stays (a guest is never deleted, by the database): a name, nothing else. */
    } finally {
      await db.query("alter table folio_postings enable trigger folio_postings_append_only");
      await db.end();
    }
  });

  type Line = { id: string; businessDate: string; amount: number; slipNo: string | null; batch: string;
                reversesId: string | null; reversed: boolean; verifiedAt: string | null };
  const lines = async () => (await view()).deposits as unknown as Line[];
  const slip = (body: unknown) => as(people["gm"]!, "POST", "/cash-deposits/slip", body);
  const count = async () => (await sql("select 1 from cash_deposits where hotel_id = $1", [hotel])).length;

  it("is refused, and nothing written, unless every day is typed, closed and adds up to the total", async () => {
    const before = await count();
    const base = { slipNo: "C-4470", bank: "SBI Akkalkot", depositedOn: W[4] };
    const days = [{ businessDate: W[1], amount: 1000 }, { businessDate: W[2], amount: 1200 }, { businessDate: W[3], amount: 1400 }];
    const reasons: string[] = [];
    for (const body of [
      { ...base, days, total: 3500 },                                                // does not add up
      { ...base, days: [...days.slice(0, 2), { businessDate: W[3] }], total: 2200 },  // a day with no figure
      { ...base, days: [...days, { businessDate: shut, amount: 10 }], total: 3610, depositedOn: shut }, // a day nobody closed
      { ...base, days, total: 3600, depositedOn: W[2] },                             // banked before the day
    ]) {
      const res = await slip(body);
      expect(res.status, await res.clone().text()).toBe(409);
      reasons.push(((await res.json()) as { reason: string }).reason);
    }
    expect(reasons[0]).toMatch(/add up to 3600.00, not the slip's 3500.00/);
    expect(reasons[1]).toMatch(/How much of .* cash is on the slip/);
    expect(reasons[2]).toMatch(/No cash point closed on/);
    expect(reasons[3]).toMatch(/cannot be made before the day/);
    expect(await count(), "all or nothing").toBe(before);
    const rm = await as(people["hotel_manager"]!, "POST", "/cash-deposits/slip", { ...base, days, total: 3600 });
    expect(rm.status).toBe(403);
  });

  it("writes one line per day under the one slip, in one go, and is reversed whole with one reason", async () => {
    const res = await slip({ slipNo: "C-4470", bank: "SBI Akkalkot", depositedOn: W[4], total: 3500,
      days: [{ businessDate: W[1], amount: 1000 }, { businessDate: W[2], amount: 1200 }, { businessDate: W[3], amount: 1300 }] });
    expect(res.status, await res.clone().text()).toBe(200);
    const id = ((await res.json()) as { id: string }).id;
    const mine = (await lines()).filter((l) => l.slipNo === "C-4470");
    expect(mine.map((l) => [l.businessDate, l.amount]).sort()).toEqual([[W[1], 1000], [W[2], 1200], [W[3], 1300]]);
    expect(new Set(mine.map((l) => l.batch)).size, "one slip").toBe(1);

    const back = await as(people["gm"]!, "POST", `/cash-deposits/${id}/reverse`, { reason: "1,300 typed for 1,400" });
    expect(back.status, await back.clone().text()).toBe(200);
    const after = await lines();
    expect(after.filter((l) => l.slipNo === "C-4470").every((l) => l.reversed), "every day on it").toBe(true);
    const reversals = after.filter((l) => mine.some((m) => m.id === l.reversesId));
    expect(reversals).toHaveLength(3);
    expect(new Set(reversals.map((l) => l.batch)).size, "one reversal, one reason").toBe(1);
    expect((await as(people["gm"]!, "POST", `/cash-deposits/${mine[2]!.id}/reverse`, { reason: "again" })).status).toBe(409);
    for (const x of W.slice(1, 4)) expect((await dayOf(x))!.deposited).toBe(0);
  });

  it("is verified whole, on one photo, once every day on it adds up", async () => {
    const res = await slip({ slipNo: "C-4471", bank: "SBI Akkalkot", depositedOn: W[4], total: 3600,
      days: [{ businessDate: W[3], amount: 1400 }, { businessDate: W[1], amount: 1000 }, { businessDate: W[2], amount: 1200 }] });
    expect(res.status, await res.clone().text()).toBe(200);
    const id = ((await res.json()) as { id: string }).id;
    for (const x of W.slice(1, 4)) expect((await dayOf(x))!.difference).toBe(0);

    const form = new FormData();
    form.set("table", "cash_deposits");
    form.set("id", id);
    form.set("file", new File([new Uint8Array(PNG)], "slip.png", { type: "image/png" }));
    const up = await app.request("/api/hotels/5EL/attachments",
      { method: "POST", headers: { "x-dev-staff-id": people["gm"]! }, body: form });
    expect(up.status, await up.clone().text()).toBe(200);
    const other = (await lines()).find((l) => l.slipNo === "C-4471" && l.id !== id)!;
    const ok = await as(people["finance"]!, "POST", `/cash-deposits/${other.id}/verify`, {});
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await lines()).filter((l) => l.slipNo === "C-4471").every((l) => l.verifiedAt), "all three").toBe(true);
    const back = await as(people["gm"]!, "POST", `/cash-deposits/${id}/reverse`, { reason: "no" });
    expect(((await back.json()) as { reason: string }).reason).toMatch(/verified deposit cannot be reversed/);
  });

  type Doc = { facts: { label: string; value: unknown }[];
               sections: { key: string; rows: { kind: string; cells: Record<string, unknown>; links?: Record<string, string> }[] }[] };

  it("sets the cash beside the deposits, day by day, the collective slip against each day it banks", async () => {
    const day = await as(people["gm"]!, "POST", "/cash-deposits",
      { businessDate: W[0], amount: 2350, depositedOn: W[1], bank: "SBI Akkalkot", slipNo: "R-101" });
    expect(day.status, await day.clone().text()).toBe(200);
    expect((await as(people["gm"]!, "POST", `/cash-deposits/days/${W[4]}/explain`,
      { reason: "Banked with Tuesday's" })).status).toBe(200);

    const res = await as(people["finance"]!, "GET", `/reports/cash-reconciliation?from=${W[0]}&asOn=${W[4]}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = (await res.json()) as Doc;
    const o = doc.facts.find((f) => f.label === "Not yet banked before")!.value as number;
    expect(typeof o, "the log started before this week").toBe("number");
    const byDay = doc.sections.find((s) => s.key === "by-day")!.rows;
    const pick = (r: { cells: Record<string, unknown> }) =>
      [r.cells["date"], r.cells["taken"], r.cells["paid"], r.cells["due"], r.cells["deposited"], r.cells["slips"],
       r.cells["difference"], r.cells["open"], r.cells["note"]];
    expect(byDay.map(pick)).toEqual([
      [W[0], 2500, 150, 2350, 2350, "R-101", 0, o, null],
      [W[1], 1000, 0, 1000, 1000, "C-4471", 0, o, null],
      [W[2], 1200, 0, 1200, 1200, "C-4471", 0, o, null],
      [W[3], 1400, 0, 1400, 1400, "C-4471", 0, o, null],
      [W[4], 900, 0, 900, 0, null, 900, o + 900, "Banked with Tuesday's"],
      ["Total", 7000, 150, 6850, 5950, null, 900, o + 900, null],
    ]);
    expect(byDay[1]!.links).toEqual({ slips: "/h/5EL/cash-deposits?slip=C-4471" });

    const byPoint = doc.sections.find((s) => s.key === "by-point")!.rows
      .filter((r) => r.cells["date"] === W[0]).map((r) => [r.cells["point"], r.cells["taken"], r.cells["paid"], r.cells["due"]]);
    expect(byPoint).toEqual([["Front desk", 1700, 100, 1600], [restaurant, 800, 50, 750]]);

    const slips = doc.sections.find((s) => s.key === "slips")!.rows.map((r) => [r.cells["slip"], r.cells["count"], r.cells["amount"]]);
    expect(slips, "the reversed C-4470 adds to nothing and is left out").toEqual([
      ["R-101", 1, 2350], ["C-4471", 3, 3600], ["Total", 4, 5950]]);
  });

  /* LANE C'S REVIEW (2 December). */
  it("shows a slip that straddles the window whole: its full amount, every day, those outside marked (audit 16)", async () => {
    /* C-4471 banks W1, W2 and W3; the report from W2 holds part of it. */
    const res = await as(people["finance"]!, "GET", `/reports/cash-reconciliation?from=${W[2]}&asOn=${W[4]}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = (await res.json()) as Doc;
    const slips = doc.sections.find((s) => s.key === "slips")!.rows;
    const c4471 = slips.find((r) => r.cells["slip"] === "C-4471")!;
    expect([c4471.cells["count"], c4471.cells["amount"]]).toEqual([3, 3600]);
    expect(String(c4471.cells["days"])).toMatch(/\(outside this report\).*,.*,/);
    expect(slips.find((r) => r.kind === "total")!.cells["amount"]).toBe(3600);
    /* Per day, Deposited is still the day's own. */
    const byDay = doc.sections.find((s) => s.key === "by-day")!.rows;
    expect(byDay.filter((r) => r.kind === "row").map((r) => r.cells["deposited"])).toEqual([1200, 1400, 0]);
  });

  it("starts Not yet banked on the first day whose whole cash is known, not stuck at a dash (audit 14)", async () => {
    /* Long before anything else here: the desk closed with no float kept (a
       dash), the restaurant kept one; the next day both did. */
    const [d] = await sql<{ a: string; b: string }>(
      "select (app.business_date($1) - 900)::text as a, (app.business_date($1) - 899)::text as b", [hotel]);
    const [mixed, known] = [d!.a, d!.b];
    const gm = people["gm"]!;
    try {
      await sql(`insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash, closed_by, closed_at)
                 values ($1, $2, $3::date, 0, 1000, $2, now())`, [hotel, gm, mixed]);
      await sql(`insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, counted_cash, kept_cash, closed_by, closed_at)
                 values ($1, $2, $3::date, 0, 1000, 0, $2, now())`, [hotel, gm, known]);
      for (const x of [mixed, known]) {
        await sql(`insert into pos_day_ends (hotel_id, outlet_id, business_date, opening_cash, counted_cash, kept_cash, closed_by, closed_at)
                   values ($1, $2, $3::date, 0, 500, 0, $4, now())`, [hotel, outletId, x, gm]);
      }
      const res = await as(people["finance"]!, "GET", `/reports/cash-reconciliation?from=${mixed}&asOn=${known}`);
      expect(res.status, await res.clone().text()).toBe(200);
      const doc = (await res.json()) as Doc;
      const open = doc.sections.find((s) => s.key === "by-day")!.rows.filter((r) => r.kind === "row")
        .map((r) => [r.cells["date"], r.cells["open"]]);
      expect(open).toEqual([[mixed, null], [known, 1500]]);
      expect(doc.facts.find((f) => f.label === "Not yet banked at the end")!.value).toBe(1500);
    } finally {
      for (const x of [mixed, known]) {
        await sql("delete from cashier_shifts where hotel_id = $1 and business_date = $2::date", [hotel, x]);
        await sql("delete from pos_day_ends where hotel_id = $1 and business_date = $2::date", [hotel, x]);
      }
    }
  });

  it("refuses an amount that rounds to no paise in a sentence, not a 500 (audit 15)", async () => {
    const one = await as(people["gm"]!, "POST", "/cash-deposits",
      { businessDate: W[4], amount: 0.004, depositedOn: W[4], bank: "SBI Akkalkot", slipNo: "R-TINY" });
    expect(one.status, await one.clone().text()).toBe(409);
    expect(((await one.json()) as { reason: string }).reason).toBe("How much was deposited?");
    const several = await slip({ slipNo: "C-TINY", bank: "SBI Akkalkot", depositedOn: W[4], total: 900.004,
      days: [{ businessDate: W[4], amount: 900 }, { businessDate: W[0], amount: 0.004 }] });
    expect(several.status, await several.clone().text()).toBe(409);
    expect(((await several.json()) as { reason: string }).reason).toBe(`How much of ${W[0]}'s cash is on the slip?`);
  });

  it("is read by who reads Cash deposits, and downloaded by those of them who download reports", async () => {
    const path = `/reports/cash-reconciliation?from=${W[0]}&asOn=${W[4]}`;
    for (const who of ["front_desk", "hotel_manager"]) {
      expect((await as(people[who]!, "GET", path)).status, who).toBe(403);
    }
    expect((await as(people["read_only"]!, "GET", path)).status).toBe(200);
    expect((await as(people["read_only"]!, "GET", path.replace("?", ".csv?"))).status).toBe(403);
    const csv = await as(people["finance"]!, "GET", path.replace("?", ".csv?"));
    expect(csv.status, await csv.clone().text()).toBe(200);
    expect(await csv.text()).toContain("C-4471");
  });
});
