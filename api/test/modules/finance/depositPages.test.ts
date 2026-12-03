import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   CASH DEPOSITS, TEN SLIPS A PAGE (the owner, 3 December)

   The recorded slips are read a page at a time, newest first, with how many
   there are in all; a slip covering several days is one slip, whole on its
   page. Another hotel's slips are never counted. Two hotels other than the
   demo's 5EL, so the deposits test's own log is untouched. Tagged PAGES.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

let gm = "";
let here = { id: "", code: "" };
let there = { id: "", code: "" };

type View = { slips: number; page: number; pageSize: number; deposits: { slipNo: string; batch: string; businessDate: string }[] };
const read = async (q: string) => {
  const res = await app.request(`/api/hotels/${here.code}/cash-deposits${q}`, { headers: { "x-dev-staff-id": gm } });
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as View;
};
const slipsOn = (v: View) => [...new Set(v.deposits.map((d) => d.batch))].length;

beforeAll(async () => {
  [here, there] = await sql<{ id: string; code: string }>(
    "select id::text, code from hotels where code <> '5EL' and is_active order by code limit 2") as [typeof here, typeof there];
  const [p] = await sql<{ id: string }>(
    `insert into staff (email, full_name, firebase_uid) values ('pages-gm@fidato.in', 'PAGES gm', 'test-uid-pages-gm')
     on conflict (email) do update set is_active = true returning id::text`);
  gm = p!.id;
  await sql("delete from staff_hotels where staff_id = $1", [gm]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'gm')", [gm, here.id]);
  /* 25 slips here, each its own statement (its own recorded_at): 24 of one
     day, and the newest covering two days. 3 at the other hotel. */
  for (let i = 1; i <= 24; i++) {
    await sql(
      `insert into cash_deposits (hotel_id, business_date, amount, deposited_on, bank, slip_no, recorded_by)
       values ($1, current_date - 2, 100, current_date, 'SBI', $2, $3)`, [here.id, `PAGES-${i}`, gm]);
  }
  await sql(
    `insert into cash_deposits (hotel_id, business_date, amount, deposited_on, bank, slip_no, recorded_by)
     values ($1, current_date - 3, 100, current_date, 'SBI', 'PAGES-25', $2),
            ($1, current_date - 2, 100, current_date, 'SBI', 'PAGES-25', $2)`, [here.id, gm]);
  for (let i = 1; i <= 3; i++) {
    await sql(
      `insert into cash_deposits (hotel_id, business_date, amount, deposited_on, bank, slip_no, recorded_by)
       values ($1, current_date - 2, 100, current_date, 'SBI', $2, $3)`, [there.id, `ELSEWHERE-${i}`, gm]);
  }
});

afterAll(async () => {
  /* The log is append-only (163): the scratch database goes with the run. */
  await sql("delete from staff_hotels where staff_id = $1", [gm]);
  await sql("update staff set is_active = false where id = $1", [gm]);
  await closePool();
});

describe("cash deposits, ten slips a page (3 December)", () => {
  it("page 1 has 10 slips, newest first, a slip of two days whole; the total says 25", async () => {
    const v = await read("");
    expect(v).toMatchObject({ slips: 25, page: 1, pageSize: 10 });
    expect(slipsOn(v)).toBe(10);
    expect(v.deposits[0]!.slipNo).toBe("PAGES-25");
    expect(v.deposits.filter((d) => d.slipNo === "PAGES-25")).toHaveLength(2);
    expect(v.deposits.every((d) => d.slipNo.startsWith("PAGES-"))).toBe(true);
  });

  it("page 3 has the last 5, the oldest last; no slip is on two pages", async () => {
    const pages = await Promise.all([1, 2, 3].map((n) => read(`?page=${n}`)));
    expect(pages.map(slipsOn)).toEqual([10, 10, 5]);
    expect(pages[2]!.deposits.at(-1)!.slipNo).toBe("PAGES-1");
    const all = pages.flatMap((p) => p.deposits.map((d) => d.batch));
    expect(new Set(all).size).toBe(25);
    expect(slipsOn(await read("?page=4"))).toBe(0);
  });

  it("one slip number asked: that slip alone, counted as one", async () => {
    const v = await read("?slip=PAGES-25");
    expect(v.slips).toBe(1);
    expect(v.deposits.map((d) => d.slipNo)).toEqual(["PAGES-25", "PAGES-25"]);
    expect((await read(`?slip=ELSEWHERE-1`)).slips, "another hotel's slip").toBe(0);
  });
});
