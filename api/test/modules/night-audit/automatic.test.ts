import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { autoAuditHotel } from "../../../src/modules/night-audit/automatic.ts";

/* ══════════════════════════════════════════════════════════════════
   THE NIGHT AUDIT'S AUTOMATIC STEPS (D22D-8, migration 348)

   Every step is a hotel's switch and every switch is off. Asserted:
     · off: nothing set anywhere, and a run is exactly today's - a guest
       due out stops it, an arrival that never came is a no-show
     · check out: a paid guest due out is checked out; one still owing
       stops the run and NOTHING the steps did stands
     · extend: a guest still in stays one more night at the stay's rate,
       and is charged it; no rate, no extension, the day stays open
     · cancel: an arrival that never came is cancelled with the reason
     · the timer: closes the day as "Automatic night audit", once; a stop
       changes nothing, keeps the date and tells the bell; it waits for a
       person's audit
     · only the people who set the hotel up change the switches

   At Pune, like nightAudit.test.ts (files run one at a time): days are
   closed there and left closed. A scratch database per run (with-test-db).
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
let db: import("pg").Pool;
const sql = async <T = Record<string, unknown>>(q: string, p: unknown[] = []) =>
  (await db.query(q, p)).rows as T[];

let ownerId: string;
let clerkId: string;
let puneId: string;
const tag = `AUTO-${process.pid}`;
/* Not a clock time: these bookings stay at Pune, and app.next_reference
   counts on from the highest number a reference ends in (MEMORY 524). */
let stays = 0;

const as = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/PUN${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const day = async () =>
  (await sql<{ d: string }>("select to_char(app.business_date($1), 'YYYY-MM-DD') as d", [puneId]))[0]!.d;
const plus = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const run = async () => {
  const res = await as(ownerId, "/night-audit/run", "POST", { businessDate: await day() });
  return (await res.json()) as Record<string, unknown> & { ok: boolean };
};
const OFF: { auto: boolean; at: string | null; unarrived: string; cancelReason: string | null; extend: boolean; checkOut: boolean } =
  { auto: false, at: null, unarrived: "no_show", cancelReason: null, extend: false, checkOut: false };
const setSwitches = async (s: Partial<typeof OFF>) =>
  as(ownerId, "/night-audit/automatic", "PUT", { ...OFF, ...s });
const status = async (id: string) =>
  (await sql<{ status: string; check_out: string }>(
    "select status, to_char(check_out, 'YYYY-MM-DD') as check_out from reservations where id = $1", [id]))[0]!;

/** A guest in a free room at Pune, arrived `ago` days before today's date. */
async function stay(nights: number, ago: number, rate: number | null, status = "checked_in") {
  const bd = await day();
  const checkIn = plus(bd, -ago);
  const [r] = await sql<{ id: string; number: string; type_id: string }>(
    `select rm.id, rm.number, rm.room_type_id as type_id from rooms rm
      where rm.hotel_id = $1 and rm.housekeeping_status = 'clean'
        and not exists (select 1 from room_assignments ra where ra.room_id = rm.id and ra.released_at is null)
      order by rm.number limit 1`, [puneId]);
  const [g] = await sql<{ id: string }>(
    "insert into guests (full_name, phone, nationality) values ($1, '+91 00000 00000', 'IN') returning id",
    [`${tag} guest ${r!.number}`]);
  const [res] = await sql<{ id: string }>(
    `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out,
                               adults, status, source, agreed_rate)
     values ($1,$2,$3,$4,$5::date,$6::date,1,$7,'direct',$8) returning id`,
    [puneId, g!.id, r!.type_id, `${tag}-${r!.number}-${++stays}`, checkIn, plus(checkIn, nights), status, rate]);
  let folioId = "";
  if (status === "checked_in") {
    await sql(`insert into room_assignments (hotel_id, reservation_id, room_id, from_date, to_date, reason)
               values ($1,$2,$3,$4::date,$5::date,'arrival')`,
      [puneId, res!.id, r!.id, checkIn, plus(checkIn, nights)]);
    folioId = (await sql<{ id: string }>(
      "insert into folios (hotel_id, reservation_id, status) values ($1,$2,'open') returning id",
      [puneId, res!.id]))[0]!.id;
  }
  return { id: res!.id, folioId, room: r!.number };
}
const owe = (folioId: string, amount: number) =>
  sql(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount)
       values ($1, $2, app.business_date($1), 'misc', 'minibar', $3)`, [puneId, folioId, amount]);

/** An advance on a booking's own bill (opened here when it has none). */
async function advance(reservationId: string, amount: number) {
  const [f] = await sql<{ id: string }>(
    "insert into folios (hotel_id, reservation_id, status) values ($1, $2, 'open') returning id", [puneId, reservationId]);
  await sql(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount)
             values ($1, $2, app.business_date($1), 'payment', 'advance', $3)`, [puneId, f!.id, -amount]);
}

/** The desk's own work before a test: nobody due out, nobody expected. */
async function clearHouse() {
  const bd = await day();
  await sql(`update room_assignments set released_at = now() where released_at is null and reservation_id in
               (select id from reservations where hotel_id = $1 and status = 'checked_in' and check_out <= $2::date + 1)`, [puneId, bd]);
  await sql(`update folios set status = 'closed' where reservation_id in
               (select id from reservations where hotel_id = $1 and status = 'checked_in' and check_out <= $2::date + 1)`, [puneId, bd]);
  await sql(`update reservations set status = 'checked_out'
              where hotel_id = $1 and status = 'checked_in' and check_out <= $2::date + 1`, [puneId, bd]);
  await sql(`update reservations set status = 'cancelled', cancel_reason = 'test'
              where hotel_id = $1 and status = 'confirmed' and check_in <= $2::date + 1`, [puneId, bd]);
  /* A room let go is dirty (070); the next test needs a clean one. */
  await sql("update rooms set housekeeping_status = 'clean' where hotel_id = $1 and housekeeping_status = 'dirty'", [puneId]);
}

beforeAll(async () => {
  db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  ownerId = (await sql<{ id: string }>("select id from staff where email = 'owner@fidato.in'"))[0]!.id;
  clerkId = (await sql<{ id: string }>("select id from staff where email = 'pune@fidato.in'"))[0]!.id;
  puneId = (await sql<{ id: string }>("select id from hotels where code = 'PUN'"))[0]!.id;
  /* Open from midnight, and nobody late whatever the hour the tests run. */
  await sql("update hotels set night_audit_opens_at = '00:00', check_out_time = '23:59:59' where id = $1", [puneId]);
  await sql(`update hotels set business_date = (now() at time zone timezone)::date - 60
              where id = $1 and not exists (select 1 from night_audit_runs n
                                             where n.hotel_id = hotels.id and n.status = 'completed')`, [puneId]);
});

beforeEach(async () => {
  await clearHouse();
  expect((await setSwitches({})).status).toBe(200);
});

afterAll(async () => {
  await setSwitches({});
  await db.end();
  await closePool();
});

describe("with every switch off (the migration sets nothing on)", () => {
  it("no hotel has any switch on", async () => {
    const [n] = await sql<{ n: number }>(
      `select count(*)::int as n from hotels
        where night_audit_auto or night_audit_extend or night_audit_check_out
           or night_audit_unarrived <> 'no_show'`);
    expect(n!.n).toBe(0);
  });

  it("is today's audit: a guest due out stops it, an arrival that never came is a no-show", async () => {
    const out = await stay(2, 2, 2000);
    let body = await run();
    expect(body.ok).toBe(false);
    expect(JSON.stringify(body.blockers)).toContain("departures");
    expect((await status(out.id)).status).toBe("checked_in");

    await clearHouse();
    const never = await stay(2, 0, 2000, "confirmed");
    body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    expect(body.automatic).toEqual([]);
    expect((await status(never.id)).status).toBe("no_show");
    const [n] = await sql<{ n: number }>("select count(*)::int as n from night_audit_automatic where hotel_id = $1", [puneId]);
    expect(n!.n).toBe(0);
  });
});

describe("check out at the audit", () => {
  it("checks out a paid guest due out; one still owing stops the day and undoes it all", async () => {
    expect((await setSwitches({ checkOut: true })).status).toBe(200);
    const paid = await stay(2, 2, 2000);
    const owing = await stay(2, 2, 2000);
    await owe(owing.folioId, 1500);

    const refused = await run();
    expect(refused.ok).toBe(false);
    expect(JSON.stringify(refused.blockers)).toContain("still owed");
    expect((await status(paid.id)).status, "nothing the steps did stands").toBe("checked_in");

    await owe(owing.folioId, -1500);
    const before = await day();
    const body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    expect((await status(paid.id)).status).toBe("checked_out");
    expect((await status(owing.id)).status).toBe("checked_out");
    const acts = await sql<{ act: string }>(
      "select act from night_audit_automatic where hotel_id = $1 and business_date = $2::date", [puneId, before]);
    expect(acts.map((a) => a.act)).toEqual(["checked_out", "checked_out"]);
    const [logged] = await sql<{ n: number }>(
      "select count(*)::int as n from audit_log where table_name = 'night_audit_automatic' and hotel_id = $1", [puneId]);
    expect(logged!.n).toBeGreaterThanOrEqual(2);
  });
});

describe("extend at the audit", () => {
  it("keeps a guest still in one more night at the stay's rate, and charges it", async () => {
    expect((await setSwitches({ extend: true })).status).toBe(200);
    const s = await stay(2, 2, 2400);
    await owe(s.folioId, 300);
    const closing = await day();
    const body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    expect(await status(s.id)).toEqual({ status: "checked_in", check_out: plus(closing, 1) });
    const [charge] = await sql<{ amount: string }>(
      `select amount::text from folio_postings where folio_id = $1 and category = 'room'
          and business_date = $2::date and source_type = 'night_audit'`, [s.folioId, closing]);
    expect(Number(charge!.amount)).toBe(2400);
  });

  it("does not extend a stay with no rate for the night: the day stays open, named", async () => {
    expect((await setSwitches({ extend: true })).status).toBe(200);
    /* A checked-in stay always carries a rate (274); one priced night by
       night takes the calendar's price for a new night - none here. */
    const s = await stay(2, 2, 2000);
    const before = await day();
    await sql(`insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
               select $1, $2, d::date, 2000 from generate_series($3::date - 2, $3::date - 1, interval '1 day') d`,
      [puneId, s.id, before]);
    /* A meal plan nobody priced at Pune: never set is not priced (162). */
    await sql("update reservations set meal_plan = 'AP' where id = $1", [s.id]);
    const body = await run();
    expect(body.ok).toBe(false);
    expect(JSON.stringify(body.blockers)).toMatch(/No price|no rate/);
    expect(await status(s.id)).toEqual({ status: "checked_in", check_out: before });
    expect(await day()).toBe(before);
  });
});

describe("arrivals that never came, cancelled", () => {
  it("cancels them with the hotel's reason instead of no-show", async () => {
    expect((await setSwitches({ unarrived: "cancel", cancelReason: "Did not arrive" })).status).toBe(200);
    const never = await stay(2, 0, 2000, "confirmed");
    const body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    const [r] = await sql<{ status: string; cancel_reason: string }>(
      "select status, cancel_reason from reservations where id = $1", [never.id]);
    expect(r).toEqual({ status: "cancelled", cancel_reason: "Did not arrive" });
    expect(body.noShows).toBe(0);
    expect((body.automatic as { act: string }[]).map((a) => a.act)).toEqual(["cancelled"]);
  });

  it("refuses the cancel option without a reason", async () => {
    const res = await setSwitches({ unarrived: "cancel" });
    expect(res.status).toBe(409);
  });

  /* The coordinator, 22 December (RES-20's rule): a guest's money is never
     left on a booking the audit cancelled by itself. Held on the booking, on
     another room of its group or on the group's bill: left as it is, named. */
  it("leaves a booking whose money is held - on its bill or its group's - and names it", async () => {
    expect((await setSwitches({ unarrived: "cancel", cancelReason: "Did not arrive" })).status).toBe(200);
    const paid = await stay(2, 0, 2000, "confirmed");
    await advance(paid.id, 1000);
    const [g] = await sql<{ id: string }>("insert into reservation_groups (name) values ($1) returning id", [`${tag} group`]);
    const sib = await stay(2, 0, 2000, "confirmed");
    const sibPaid = await stay(2, 0, 2000, "confirmed");
    await sql("update reservations set group_id = $1 where id in ($2, $3)", [g!.id, sib.id, sibPaid.id]);
    await advance(sibPaid.id, 500);
    const unpaid = await stay(2, 0, 2000, "confirmed");

    const body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    for (const s of [paid, sib, sibPaid]) expect((await status(s.id)).status).toBe("confirmed");
    expect((await status(unpaid.id)).status).toBe("cancelled");
    expect((body.leftForTheDesk as string[]).length).toBe(3);
    expect(JSON.stringify(body.leftForTheDesk)).toContain("money held");
  });
});

describe("the timer", () => {
  const account = async () =>
    (await sql<{ id: string | null }>("select app.night_audit_account($1)::text as id", [puneId]))[0]!.id;

  it("closes the day as the Automatic night audit, once", async () => {
    expect((await setSwitches({ auto: true, at: "00:30" })).status).toBe(200);
    const runAs = await account();
    expect(runAs).not.toBeNull();
    /* Switched on long ago, so today's time has come. */
    await sql("update hotels set night_audit_auto_since = now() - interval '400 days' where id = $1", [puneId]);
    const closing = await day();
    expect(await autoAuditHotel(puneId, runAs!)).toBe("completed");
    expect(await day()).toBe(plus(closing, 1));
    const [r] = await sql<{ name: string }>(
      `select s.full_name as name from night_audit_runs n join staff s on s.id = n.run_by
        where n.hotel_id = $1 and n.business_date = $2::date`, [puneId, closing]);
    expect(r!.name).toBe("Automatic night audit");
    /* The same day is never tried twice. */
    await expect(sql("insert into night_audit_auto_tries (hotel_id, business_date, outcome) values ($1, $2::date, 'completed')",
      [puneId, closing])).rejects.toThrow();
  });

  it("waits while a person's audit holds the lock", async () => {
    expect((await setSwitches({ auto: true, at: "00:30" })).status).toBe(200);
    await sql("update hotels set night_audit_auto_since = now() - interval '400 days' where id = $1", [puneId]);
    const person = await db.connect();
    try {
      await person.query("begin");
      await person.query("select pg_advisory_xact_lock(hashtext('night_audit:' || $1::text))", [puneId]);
      expect(await autoAuditHotel(puneId, (await account())!)).toBe("busy");
    } finally {
      await person.query("rollback");
      person.release();
    }
  });

  it("marks no-shows as a person's run does, but leaves one whose money is held", async () => {
    expect((await setSwitches({ auto: true, at: "00:30" })).status).toBe(200);
    await sql("update hotels set night_audit_auto_since = now() - interval '400 days' where id = $1", [puneId]);
    const paid = await stay(2, 0, 2000, "confirmed");
    await advance(paid.id, 1000);
    const unpaid = await stay(2, 0, 2000, "confirmed");
    expect(await autoAuditHotel(puneId, (await account())!)).toBe("completed");
    expect((await status(paid.id)).status).toBe("confirmed");
    expect((await status(unpaid.id)).status).toBe("no_show");
  });

  /* V-3: the Night audit page shows what the last audit did when it ran by itself. */
  it("the Night audit page is told what the last automatic run did, until a person runs the next", async () => {
    type Last = { businessDate: string; roomsPosted: number; noShows: number; revenuePosted: number; completedAt: string;
      automatic: { act: string; room: string; guest: string; detail: string }[]; leftForTheDesk: string[] };
    const last = async () => ((await (await as(ownerId, "/night-audit")).json()) as { lastAutomatic: Last | null }).lastAutomatic;
    expect((await setSwitches({ auto: true, at: "00:30", extend: true })).status).toBe(200);
    await sql("update hotels set night_audit_auto_since = now() - interval '400 days' where id = $1", [puneId]);
    const kept = await stay(2, 2, 2400);
    const paid = await stay(2, 0, 2000, "confirmed");
    await advance(paid.id, 1000);
    const closing = await day();
    expect(await autoAuditHotel(puneId, (await account())!)).toBe("completed");

    const said = (await last())!;
    expect(said).toMatchObject({ businessDate: closing, noShows: 0,
      automatic: [{ act: "extended", reservationId: kept.id, room: kept.room, guest: `${tag} guest ${kept.room}` }] });
    expect(said.automatic[0]!.detail).toContain("Kept on one more night");
    expect(said.leftForTheDesk).toHaveLength(1);
    expect(said.leftForTheDesk[0]).toContain("money held");
    const [r] = await sql<{ n: number; rev: string; at: Date }>(
      `select rooms_posted as n, revenue_posted::text as rev, completed_at as at from night_audit_runs
        where hotel_id = $1 and business_date = $2::date`, [puneId, closing]);
    expect(said).toMatchObject({ roomsPosted: r!.n, revenuePosted: Number(r!.rev), completedAt: r!.at.toISOString() });

    /* A person's run is the last one now: nothing old is shown. */
    await clearHouse();
    await setSwitches({});
    const body = await run();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    expect(await last()).toBeNull();
  });

  /* After "waits": a stop is the day's one try. */
  it("a stop changes nothing, keeps the date and tells the bell", async () => {
    expect((await setSwitches({ auto: true, at: "00:30" })).status).toBe(200);
    await sql("update hotels set night_audit_auto_since = now() - interval '400 days' where id = $1", [puneId]);
    const out = await stay(2, 2, 2000);
    await stay(2, 0, 2000, "confirmed");
    const before = await day();
    expect(await autoAuditHotel(puneId, (await account())!)).toBe("stopped");
    expect(await day()).toBe(before);
    expect((await status(out.id)).status).toBe("checked_in");
    expect(await autoAuditHotel(puneId, (await account())!)).toBe("tried");
    const bell = (await (await as(ownerId, "/notifications")).json()) as { id: string; body: string; at: string }[];
    const note = bell.find((n) => n.id.startsWith("night-audit-stopped-"));
    expect(note?.body).toContain("due out");
    /* V-2: when it stopped, not 09:00 of the hotel's day. Only this and a released hold. */
    const [t] = await sql<{ at: Date }>(
      "select tried_at as at from night_audit_auto_tries where hotel_id = $1 and business_date = $2::date", [puneId, before]);
    expect(note?.at).toBe(t!.at.toISOString());
    expect(bell.find((n) => n.id === "arrivals-outstanding")?.at).toBe(`${before}T09:00:00+05:30`);
  });

  it("does nothing before its time, or for a day due before it was switched on", async () => {
    expect((await setSwitches({ auto: true, at: "00:30" })).status).toBe(200);
    /* Just switched on: Pune's days are behind the calendar, their times long past. */
    expect(await autoAuditHotel(puneId, (await account())!)).toBe("not due");
  });
});

describe("who changes the switches", () => {
  it("is refused to reception, on the server", async () => {
    const res = await as(clerkId, "/night-audit/automatic", "PUT", { ...OFF, extend: true });
    expect(res.status).toBe(403);
    const [h] = await sql<{ on: boolean }>("select night_audit_extend as on from hotels where id = $1", [puneId]);
    expect(h!.on).toBe(false);
  });
});
