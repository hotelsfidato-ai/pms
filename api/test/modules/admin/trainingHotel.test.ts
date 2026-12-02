import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 27 (the owner, 2 December 2026)

   The training hotel: api/scripts/training-hotel.ts, run here exactly as
   the server runs it (node --experimental-strip-types), against this test
   database. It makes DEMO as a test hotel of itself with the demo on
   today, refuses a DEMO it did not make, says "already there" the second
   time and loads again with --refresh; DEMO's figures stay out of the
   group report and nothing is sent from it.

   A hidden hotel (Close on Properties): its SU and CRS jobs do not run,
   every other sweep asks the same question, and a person whose only hotel
   is hidden lands nowhere. (The live server's six unused hotels are
   deleted, not hidden: release27Hotels.test.ts.)

   Builds what it needs and removes it.
   ══════════════════════════════════════════════════════════════════ */

const { app } = await import("../../../src/server.ts");
const { closePool } = await import("../../../src/db.ts");
const cm = await import("../../../src/modules/channel-manager/jobs.ts");
const crs = await import("../../../src/modules/crs/jobs.ts");

const db = new pg.Pool({
  connectionString: process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato",
});
const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await db.query(text, params)).rows as T[];
const one = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await sql<T>(text, params))[0]!;

const SCRIPT = fileURLToPath(new URL("../../../scripts/training-hotel.ts", import.meta.url));
const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", SCRIPT, ...args],
    { env: process.env, encoding: "utf8", timeout: 180_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

const SIX = ["AMRT", "HGLM", "SHI", "SHIT", "TEWST", "THGLM"];
const made: string[] = [];
let owner: string;
let fiveEl: { stays: string; orders: string };

const counts = (code: string) => one<{ stays: string; orders: string }>(
  `select (select count(*) from reservations r join hotels h on h.id = r.hotel_id where h.code = $1)::text as stays,
          (select count(*) from pos_orders o join hotels h on h.id = o.hotel_id where h.code = $1)::text as orders`,
  [code]);

beforeAll(async () => {
  owner = (await one<{ id: string }>(
    "select id::text from staff where is_group_admin and is_active order by created_at, id limit 1")).id;
  fiveEl = await counts("5EL");
  /* The live server's hotels, where this database has none of them. */
  for (const [code, of] of [["AMR", null], ["FXVM", null], ["HGLM", null], ["SHI", null], ["TEWST", null],
                            ["AMRT", "AMR"], ["SHIT", "SHI"], ["THGLM", "HGLM"]] as const) {
    const r = await sql(
      `insert into hotels (code, name, city, timezone, test_of)
       select $1, $1 || ' (release 27 test)', 'Pune', 'Asia/Kolkata', (select id from hotels where code = $2)
        where not exists (select 1 from hotels where code = $1)
       returning code`, [code, of]);
    if (r.length) made.push(code);
  }
  /* SHI is locked against the owner's full reset on live (258). */
  if (made.includes("SHI")) await sql("update hotels set reset_locked = true where code = 'SHI'");
}, 180_000);

afterAll(async () => {
  /* Only codes, which the CODE rule keeps to [A-Z0-9]. */
  const mine = `{${["DEMO", "XDEMO", ...made].join(",")}}`;
  await db.query(`begin;
    select set_config('app.user_id', '${owner}', true);
    select app.reset_test_hotel(id) from hotels where code = 'DEMO';
    select set_config('app.test_reset', coalesce((select id::text from hotels where code = 'DEMO'), ''), true);
    select app.test_hotel_clear(id, 'setup') from hotels where code = 'DEMO';
    delete from crs_hotels where hotel_id in (select id from hotels where code = any('${mine}'));
    delete from channel_hotels where hotel_id in (select id from hotels where code = any('${mine}'));
    delete from staff_hotels where hotel_id in (select id from hotels where code = any('${mine}'));
    alter table hotels disable trigger hotels_no_delete;
    alter table hotels disable trigger hotels_reset_lock_stays;
    delete from hotels where code = 'DEMO';
    delete from hotels where code = any('${mine}') and test_of is not null;
    delete from hotels where code = any('${mine}');
    alter table hotels enable trigger hotels_reset_lock_stays;
    alter table hotels enable trigger hotels_no_delete;
    commit;`);
  await db.end();
  await closePool();
}, 180_000);

describe("the training hotel", () => {
  it("refuses a DEMO it did not make, and leaves it as it is", { timeout: 200_000 }, async () => {
    await sql("insert into hotels (code, name, city, timezone) values ('DEMO', 'Somebody''s DEMO', 'Pune', 'Asia/Kolkata')");
    const r = run();
    expect(r.status).toBe(1);
    expect(r.out).toContain("is not the training hotel this script");
    expect(await one("select name, test_of from hotels where code = 'DEMO'"))
      .toEqual({ name: "Somebody's DEMO", test_of: null });
    await sql("update hotels set code = 'XDEMO' where code = 'DEMO'");
  });

  it("makes DEMO: a test hotel of itself, with the demo on today, and touches nothing else", { timeout: 200_000 }, async () => {
    const r = run();
    expect(r.out).toContain("made");
    expect(r.status).toBe(0);
    const h = await one<{ self: boolean; test: boolean; gstin: string | null; bd: string; today: string }>(
      `select test_of = id as self, app.is_test_hotel(id) as test, gstin,
              business_date::text as bd, ((now() at time zone 'Asia/Kolkata')::date)::text as today
         from hotels where code = 'DEMO'`);
    expect(h).toEqual({ self: true, test: true, gstin: null, bd: h.today, today: h.today });

    const n = await one<Record<string, number>>(
      `select (select count(*) from reservations where hotel_id = h.id)::int as stays,
              (select count(*) from reservations where hotel_id = h.id and status = 'checked_in')::int as in_house,
              (select count(*) from reservations where hotel_id = h.id and check_in = h.business_date)::int as arriving,
              (select count(*) from guests g where exists (select 1 from reservations r where r.guest_id = g.id and r.hotel_id = h.id)
                 and g.test_hotel_id is distinct from h.id)::int as real_guests,
              (select count(*) from reservation_groups where test_hotel_id = h.id)::int as groups,
              (select count(*) from folio_postings where hotel_id = h.id and category = 'payment')::int as payments,
              (select count(*) from pos_menu_items where hotel_id = h.id)::int as dishes,
              (select count(*) from pos_menu_categories where hotel_id = h.id and tax_kind = 'alcohol')::int as bar,
              (select count(*) from pos_menu_categories where hotel_id = h.id and on_liquor_bill)::int as liquor_ticked,
              (select count(*) from pos_orders where hotel_id = h.id and status = 'open')::int as open,
              (select count(*) from pos_orders where hotel_id = h.id and status = 'settled')::int as paid,
              (select count(*) from pos_orders where hotel_id = h.id and status = 'no_charge')::int as nc,
              (select count(*) from pos_orders where hotel_id = h.id and status = 'void')::int as void,
              (select count(*) from vat_bills where hotel_id = h.id and cancels_id is null)::int as vat
         from hotels h where h.code = 'DEMO'`);
    /* The demo's own list, not 5EL's count: other files add bookings to 5EL in the full run (release 27's gates). */
    /* 83: src/data/fixtures/reservations.ts's stays (2 Dec), held still by the demo's calibration (inventory.test.ts). */
    expect(n["stays"]).toBe(83);
    expect(n["in_house"]).toBeGreaterThan(0);
    expect(n["arriving"]).toBeGreaterThan(0);
    expect(n["real_guests"]).toBe(0);
    expect(n["groups"]).toBe(1);
    expect(n["payments"]).toBeGreaterThan(0);
    expect(n["dishes"]).toBeGreaterThanOrEqual(30);
    expect(n).toMatchObject({ bar: 1, liquor_ticked: 1, open: 6, paid: 3, nc: 1, void: 1, vat: 1 });

    expect(await counts("5EL")).toEqual(fiveEl);
  });

  it("is already there the second time, and changes nothing", { timeout: 200_000 }, async () => {
    const before = await counts("DEMO");
    const r = run();
    expect(r.status).toBe(0);
    expect(r.out).toContain("already there");
    expect(await counts("DEMO")).toEqual(before);
  });

  /* Every release replays every migration (launch.sh). With DEMO present, 212
     used to re-add "a test hotel is not a test of itself" and fail the replay
     before 285 could drop it again (found before release 28, 2 December). */
  it("lets the migrations from 212 on run again, in order, over a database holding DEMO", { timeout: 300_000 }, async () => {
    const dir = fileURLToPath(new URL("../../../../db/migrations/", import.meta.url));
    const files = readdirSync(dir).filter((f) => /^\d{3}_.*\.sql$/.test(f) && Number(f.slice(0, 3)) >= 212).sort();
    /* In one transaction, rolled back, as launch.sh runs them (psql -1): the
       replay must not leave this database changed for the files after it
       (283's defaults switched 5EL's work orders off for housekeeping's test). */
    const c = await db.connect();
    try {
      await c.query("begin");
      for (const f of files) {
        /* A failure throws, named. */
        await c.query(readFileSync(dir + f, "utf8")).catch((e: Error) => { throw new Error(`${f}: ${e.message}`); });
      }
      expect((await c.query("select 1 from hotels where code = 'DEMO' and test_of = id")).rows).toHaveLength(1);
    } finally {
      await c.query("rollback").catch(() => {});
      c.release();
    }
  });

  it("--refresh resets it through the test hotel's own Reset and loads the demo again", { timeout: 200_000 }, async () => {
    const before = await counts("DEMO");
    const r = run("--refresh");
    expect(r.out).toContain("loaded again");
    expect(r.status).toBe(0);
    expect(await counts("DEMO")).toEqual(before);
    expect((await one<{ n: number }>(
      `select count(*)::int as n from audit_log a join hotels h on h.id = a.hotel_id
        where h.code = 'DEMO' and a.action = 'TEST_RESET'`)).n).toBe(1);
    expect(await counts("5EL")).toEqual(fiveEl);
  });

  it("cannot be re-copied: it copies no hotel", async () => {
    await expect(db.query(`begin; select set_config('app.user_id', '${owner}', true);
      select app.recopy_test_hotel(id) from hotels where code = 'DEMO';`)).rejects.toThrow(/training hotel/);
    await db.query("rollback").catch(() => {});
  });

  it("stays out of the group's report", async () => {
    const res = await app.request("/api/group/reports/monthly-statistics?hotels=DEMO",
      { headers: { "x-dev-staff-id": owner } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain("test hotel");
  });

  /* 289 (the owner, 2 December): its booking messages may go, marked DEMO
     (demoAndRecordOnly.test.ts) - past the test hotels' gate to the route,
     which here has no sending set up. Its demo guests carry no address. */
  it("sends only marked DEMO, and its demo guests have nowhere to be sent", async () => {
    const { id } = await one<{ id: string }>(
      `select r.id::text from reservations r join hotels h on h.id = r.hotel_id
        where h.code = 'DEMO' and r.status = 'confirmed' limit 1`);
    const res = await app.request(`/api/hotels/DEMO/stays/${id}/confirmation`,
      { method: "POST", headers: { "x-dev-staff-id": owner } });
    expect(res.status, "past the gate; sending is not set up in this run").toBe(503);
    expect((await one<{ n: number }>(
      `select count(*)::int as n from guests g where g.test_hotel_id = (select id from hotels where code = 'DEMO')
          and (g.phone is not null or g.email is not null)`)).n, "the demo's guests carry no address").toBe(0);
    expect((await one<{ n: number }>(
      `select count(*)::int as n from messages_sent m join hotels h on h.id = m.hotel_id
        where h.code = 'DEMO' and m.status <> 'failed'`)).n).toBe(0);
  });
});

describe("a hidden hotel does nothing on its own", () => {
  /* Hidden as Close on Properties hides one (078). The six of the live
     server are deleted in release 27, not hidden (release27Hotels.test.ts);
     here they are only hotels to hide. */
  beforeAll(async () => {
    await sql("update hotels set is_active = false where code = any($1)", [SIX]);
  });

  it("runs no SU or CRS job for a hidden hotel", async () => {
    const hglm = (await one<{ id: string }>("select id::text from hotels where code = 'HGLM'")).id;
    const src = (await one<{ id: string }>("select id::text from booking_sources order by id limit 1")).id;
    await sql("insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'channel_manager', true) on conflict do nothing", [hglm]);
    await sql("insert into channel_hotels (hotel_id, su_hotel_id, on_su, run_as) values ($1, 'R27-HGLM', true, $2)", [hglm, owner]);
    await sql("insert into crs_hotels (hotel_id, crs_hotel_id, booking_source_id, run_as, is_on) values ($1, 'R27-HGLM', $2, $3, true)",
      [hglm, src, owner]);
    expect((await cm.dueHotels()).map((h) => h.hotelId)).not.toContain(hglm);
    expect((await crs.dueHotels()).map((h) => h.hotelId)).not.toContain(hglm);
    await sql("update hotels set is_active = true where id = $1", [hglm]);
    expect((await cm.dueHotels()).map((h) => h.hotelId)).toContain(hglm);
    expect((await crs.dueHotels()).map((h) => h.hotelId)).toContain(hglm);
    await sql("update hotels set is_active = false where id = $1", [hglm]);
  });

  it("every other sweep asks app.hotel_is_open before it acts", () => {
    for (const file of ["guest-messaging/jobs.ts", "guest-messaging/invoices.ts", "guest-messaging/reportEmails.ts",
                        "reports/emails.ts", "channel-manager/jobs.ts", "crs/jobs.ts"]) {
      const text = readFileSync(fileURLToPath(new URL(`../../../src/modules/${file}`, import.meta.url)), "utf8");
      expect(text, file).toContain("app.hotel_is_open(");
    }
  });

  it("a person whose only hotel is hidden lands nowhere and sees none of them", async () => {
    const { id } = await one<{ id: string }>(
      `insert into staff (email, full_name) values ('r27-shi@fidato.in', 'R27 SHI clerk')
       on conflict (email) do update set is_active = true returning id::text`);
    await sql(`insert into staff_hotels (staff_id, hotel_id, role)
               select $1, id, 'front_desk' from hotels where code = 'SHI' on conflict do nothing`, [id]);
    const res = await app.request("/api/hotels", { headers: { "x-dev-staff-id": id } });
    const body = await res.json() as { scope: { hotels: unknown[] }; hotels: { code: string }[] };
    expect(body.scope.hotels).toEqual([]);
    expect(body.hotels.map((h) => h.code)).not.toContain("SHI");
    await sql("delete from staff_hotels where staff_id = $1", [id]);
    await sql("update staff set is_active = false where id = $1", [id]);

    const all = await app.request("/api/hotels", { headers: { "x-dev-staff-id": owner } });
    const codes = ((await all.json()) as { hotels: { code: string }[] }).hotels.map((h) => h.code);
    for (const code of SIX) expect(codes).not.toContain(code);
    expect(codes).toEqual(expect.arrayContaining(["AMR", "FXVM", "DEMO"]));
  });
});
