import { describe, it, expect, afterAll } from "vitest";
import pg from "pg";

/* ══════════════════════════════════════════════════════════════════
   THE PRINTED ARRIVAL IS THE BOOKED DAY (298; Kapil, 4 December)

   A stay booked 2 -> 3 December, checked in in the system on 3 December
   at 14:08, printed "Date of Arrival 03 Dec 2026, 14:08". It prints the
   booked day now; the time is added only when the check-in happened on
   that day. Everything runs in one transaction that is rolled back, so
   no demo stay keeps anything (MEMORY 493).
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const db = new pg.Pool({ connectionString: SUPER, max: 1 });
afterAll(() => db.end());

async function factsWithCheckIn(dayOffset: number) {
  const c = await db.connect();
  try {
    await c.query("begin");
    const { rows: [r] } = await c.query<{ id: string; check_in: string }>(
      `select r.id::text, to_char(r.check_in, 'YYYY-MM-DD') as check_in from reservations r
         where r.status = 'checked_out' and not r.is_day_use order by r.check_in desc limit 1`);
    /* The latest check-in the trail holds: dayOffset days after the booked
       day, at 14:08 on the hotel's clock. */
    await c.query(
      `insert into audit_log (table_name, row_id, action, before, after, at)
       select 'reservations', r.id::text, 'update', '{"status":"confirmed"}', '{"status":"checked_in"}',
              ((r.check_in + $2::int) + time '14:08') at time zone h.timezone
         from reservations r join hotels h on h.id = r.hotel_id where r.id = $1`,
      [r!.id, dayOffset]);
    const { rows: [f] } = await c.query<{ a: string }>("select app.stay_facts($1)->>'arrival' as a", [r!.id]);
    return { arrival: f!.a, booked: r!.check_in };
  } finally {
    await c.query("rollback");
    c.release();
  }
}

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

describe("the arrival on the invoice and the registration card", () => {
  it("is the booked day when the stay was checked in later, never the day it was typed in", async () => {
    const { arrival, booked } = await factsWithCheckIn(1);
    expect(arrival).toBe(day(booked));
  });

  it("keeps the time when the guest was checked in on the booked day", async () => {
    const { arrival, booked } = await factsWithCheckIn(0);
    expect(arrival).toBe(`${day(booked)}, 14:08`);
  });
});
