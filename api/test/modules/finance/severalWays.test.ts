import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { openDrawer } from "../../drawer.ts";

/* ══════════════════════════════════════════════════════════════════
   ONE PAYMENT, SEVERAL WAYS (the owner, 2 December 2026)

   ₹1,000 as Cash ₹500 and UPI ₹500: each line its own payment posting,
   one receipt id on both, in one transaction - all of them or none. The
   lines must add up to the amount, each above 0, each way once. The drawer
   expects only the cash line; Payments lists each line by its method.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
let owner = "";
let stay = "";
let putAway: () => Promise<void> = async () => {};
const keys = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const pay = (body: unknown, key: string) =>
  app.request(`/api/hotels/5EL/stays/${stay}/payments`, {
    method: "POST",
    headers: { "x-dev-staff-id": owner, "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(body),
  });

/** The lines of one receipt, as written. */
const receipt = (id: string) => sql<{ posting: string; amount: string; method: string; label: string }>(
  `select fp.id::text as posting, fp.amount::text, p.method, p.method_label as label
     from payments p join folio_postings fp on fp.id = p.posting_id
    where p.receipt_id = $1::uuid order by fp.id`, [id]);

const written = async (key: string) => Number((await sql<{ n: string }>(
  `select (select count(*) from folio_postings where idempotency_key = $1::uuid)
        + (select count(*) from payments where receipt_id = $1::uuid) as n`, [key]))[0]!.n);

const expected = async () => Number((await sql<{ e: string }>(
  `select app.cashier_expected_cash(cs.id)::text as e from cashier_shifts cs
    where cs.staff_id = $1 and cs.closed_at is null
      and cs.hotel_id = (select id from hotels where code = '5EL')`, [owner]))[0]!.e);

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  stay = (await sql<{ id: string }>(
    `select r.id::text from reservations r
       join folios f on f.reservation_id = r.id and f.status = 'open'
      where r.hotel_id = (select id from hotels where code = '5EL') and r.status = 'checked_in'
      limit 1`))[0]!.id;
  /* A fresh drawer of our own, so what it expects is only this file's cash. */
  await sql("delete from cashier_shifts where staff_id = $1 and closed_at is null", [owner]);
  putAway = await openDrawer("5EL", owner);
});

afterAll(async () => {
  await putAway();
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    const { rows } = await db.query<{ id: string }>(
      "select posting_id::text as id from payments where receipt_id = any($1::uuid[])", [keys]);
    await db.query("delete from payments where receipt_id = any($1::uuid[])", [keys]);
    await db.query("alter table folio_postings disable trigger folio_postings_append_only");
    await db.query("delete from folio_postings where id = any($1::bigint[])", [rows.map((r) => r.id)]);
  } finally {
    await db.query("alter table folio_postings enable trigger folio_postings_append_only");
    await db.end();
  }
  await closePool();
});

describe("one payment in several ways", () => {
  it("posts each line as its own payment, under one receipt", async () => {
    const before = await expected();
    const res = await pay({
      amount: 1000, heldAsCredit: true,
      lines: [{ method: "Cash", amount: 500 }, { method: "UPI", amount: 500 }],
    }, keys[0]!);
    expect(res.status, await res.clone().text()).toBe(200);
    const lines = await receipt(keys[0]!);
    expect(lines.map((l) => [l.method, l.label, Number(l.amount)]))
      .toEqual([["cash", "Cash", -500], ["upi", "UPI", -500]]);
    /* The drawer expects the cash line only. */
    expect(await expected()).toBe(before + 500);
  });

  it("lists each line by its method on Payments, and on the bill with its receipt", async () => {
    const ids = (await receipt(keys[0]!)).map((l) => l.posting);
    const list = await (await app.request("/api/hotels/5EL/payments",
      { headers: { "x-dev-staff-id": owner } })).json() as { id: string; method: string; amount: number }[];
    expect(list.filter((p) => ids.includes(p.id)).map((p) => [p.method, p.amount]).sort())
      .toEqual([["Cash", 500], ["UPI", 500]]);
    const bill = await (await app.request(`/api/hotels/5EL/stays/${stay}/postings`,
      { headers: { "x-dev-staff-id": owner } })).json() as { id: string; receiptId?: string }[];
    expect(bill.filter((l) => ids.includes(l.id)).map((l) => l.receiptId)).toEqual([keys[0], keys[0]]);
  });

  it("takes a second press of the same payment once", async () => {
    const res = await pay({
      amount: 1000, heldAsCredit: true,
      lines: [{ method: "Cash", amount: 500 }, { method: "UPI", amount: 500 }],
    }, keys[0]!);
    expect(res.status).toBe(200);
    expect(await receipt(keys[0]!)).toHaveLength(2);
  });

  it("refuses lines that do not add up to the amount, and writes nothing", async () => {
    const res = await pay({
      amount: 1000, heldAsCredit: true,
      lines: [{ method: "Cash", amount: 500 }, { method: "UPI", amount: 400 }],
    }, keys[1]!);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toBe("The lines come to ₹900.00, not ₹1,000.00.");
    expect(await written(keys[1]!)).toBe(0);
  });

  it("refuses a bad line: no amount, a way the hotel does not take, a way twice", async () => {
    const bad = [
      [{ method: "Cash", amount: 1000 }, { method: "UPI", amount: 0 }],
      [{ method: "Cash", amount: 500 }, { method: "Bitcoin", amount: 500 }],
      [{ method: "UPI", amount: 500 }, { method: "UPI", amount: 500 }],
    ];
    for (const lines of bad) {
      const res = await pay({ amount: 1000, heldAsCredit: true, lines }, keys[2]!);
      expect(res.status).toBe(409);
    }
    expect(await written(keys[2]!)).toBe(0);
  });

  it("takes none when a later line is refused: the first is undone", async () => {
    /* UPI ₹1 is taken, then cash of ₹2,50,000 is over the s.186 limit. */
    const res = await pay({
      amount: 250001, heldAsCredit: true,
      lines: [{ method: "UPI", amount: 1 }, { method: "Cash", amount: 250000 }],
    }, keys[3]!);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/^Cash ₹2,50,000\.00: Cash of ₹2,00,000 or more/);
    expect(await written(keys[3]!)).toBe(0);
  });

  it("takes a payment in one way as before, with no receipt id", async () => {
    const res = await pay({ method: "UPI", amount: 10, heldAsCredit: true, receiptId: keys[4] }, keys[4]!);
    expect(res.status, await res.clone().text()).toBe(200);
    const [row] = await sql<{ receipt_id: string | null }>(
      `select p.receipt_id::text from payments p join folio_postings fp on fp.id = p.posting_id
        where fp.idempotency_key = $1::uuid`, [keys[4]]);
    expect(row).toEqual({ receipt_id: null });
    await sql("delete from payments where posting_id in (select id from folio_postings where idempotency_key = $1::uuid)", [keys[4]]);
    const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
    try {
      await db.query("alter table folio_postings disable trigger folio_postings_append_only");
      await db.query("delete from folio_postings where idempotency_key = $1::uuid", [keys[4]]);
    } finally {
      await db.query("alter table folio_postings enable trigger folio_postings_append_only");
      await db.end();
    }
  });
});
