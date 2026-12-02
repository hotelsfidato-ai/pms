import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 27: THE SIX UNUSED HOTELS DELETED, FXVM AFRESH
   (the owner, 2 December 2026)

   deploy/release-27-delete-hotels.sql and deploy/release-27-reset-fxvm.sql,
   the very files, run with psql exactly as the owner types them on the
   server (`psql -d fidato -v ON_ERROR_STOP=1 -f <file>`), as the superuser.

   Built here, shaped like the live read of 2 December: HGLM a real hotel
   that traded (a stay checked out with its postings, payment and issued
   invoice, a guest still checked in, a restaurant bill, a backfilled cash
   line, an equipment item, a kept copy on disk and an ID photo in Drive);
   AMRT a test copy of AMR with restaurant bills and a stay; SHI locked
   against a reset (258) and empty, SHIT its test copy; TEWST alone and
   empty; THGLM HGLM's test copy with nothing. A person at each of five
   of them, at nowhere else. And AMR, FXVM and DEMO with trade of their
   own, which nothing may touch.

   Builds what it needs and removes it.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const db = new pg.Pool({ connectionString: SUPER });
const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await db.query(text, params)).rows as T[];
const one = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await sql<T>(text, params))[0]!;

/* The psql the harness uses (with-test-db.sh), else the one on the PATH. */
const PGBIN = process.env["PGBIN"] ?? "D:/fidato pms/.local/pg/pgsql/bin";
const PSQL = [process.env["PSQL"], `${PGBIN}/psql.exe`, `${PGBIN}/psql`].find((p) => p && existsSync(p)) ?? "psql";
const psql = (name: string) => {
  const file = fileURLToPath(new URL(`../../deploy/${name}`, import.meta.url));
  const r = spawnSync(PSQL, ["-d", SUPER, "-v", "ON_ERROR_STOP=1", "-f", file],
    { encoding: "utf8", env: { ...process.env, PGCLIENTENCODING: "UTF8" }, timeout: 120_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

const SIX = ["AMRT", "HGLM", "SHI", "SHIT", "TEWST", "THGLM"];
const KEEP = ["AMR", "FXVM", "DEMO", "5EL"];
const MINE = [...SIX, "AMR", "FXVM", "DEMO", "TTEWST"];
let owner: string;
const people: Record<string, string> = {};

/** Every row of every table that has a hotel_id, for one hotel: what "untouched" means. */
async function everything(code: string): Promise<Record<string, number>> {
  const tables = await sql<{ t: string }>(
    `select c.table_name as t from information_schema.columns c
       join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and c.column_name = 'hotel_id' and t.table_type = 'BASE TABLE'
      order by 1`);
  const { id } = await one<{ id: string }>("select id::text from hotels where code = $1", [code]);
  const out: Record<string, number> = {};
  for (const { t } of tables) {
    const { n } = await one<{ n: number }>(`select count(*)::int as n from public."${t}" where hotel_id = $1`, [id]);
    if (n > 0) out[t] = n;
  }
  return out;
}

/** A few days of trade at one hotel, as the till and the desk leave it. */
const trade = (code: string, o: { invoice?: boolean; checkedIn?: boolean; bills?: number } = {}) => sql(`do $$
  declare h uuid; test boolean; rt uuid; rm uuid; g uuid; stay uuid; fol uuid; pid bigint; bd date; outlet uuid; ord uuid;
  begin
    select id, test_of is not null into h, test from hotels where code = '${code}';
    select id into rt from room_types where hotel_id = h order by code limit 1;
    if rt is null then
      insert into room_types (hotel_id, code, name, base_occupancy, max_occupancy, sort_order)
      values (h, 'STD', 'Standard', 2, 2, 1) returning id into rt;
    end if;
    insert into rooms (hotel_id, room_type_id, number) values (h, rt, '101') returning id into rm;
    bd := app.business_date(h);
    insert into guests (full_name, phone, test_hotel_id)
    values ('${code} Guest', '98222' || lpad((random() * 99999)::int::text, 5, '0'), case when test then h end)
    returning id into g;
    insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    values (h, app.next_reference(h), g, rt, bd - 1, bd, 3000, 'checked_out') returning id into stay;
    insert into folios (hotel_id, reservation_id) values (h, stay) returning id into fol;
    insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
    values (h, fol, bd - 1, 'room', 'Room 101 · 1 night', 3000, 12, 360);
    insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount)
    values (h, fol, bd, 'payment', 'Cash', -3360) returning id into pid;
    insert into payments (hotel_id, posting_id, method, amount) values (h, pid, 'cash', 3360);
    ${o.invoice ? `insert into invoices (hotel_id, folio_id, fin_year, number, recipient_name, total, tax_total)
    values (h, fol, app.current_fin_year(h), app.next_invoice_number(h, app.current_fin_year(h)), '${code} Guest', 3360, 360);` : ""}
    ${o.checkedIn ? `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    values (h, app.next_reference(h), g, rt, bd, bd + 2, 3000, 'checked_in');` : ""}
    insert into pos_outlets (hotel_id, code, name, staff_id)
    values (h, '${code}-R', '${code} Restaurant', '${owner}') returning id into outlet;
    for i in 1..${o.bills ?? 1} loop
      insert into pos_orders (hotel_id, outlet_id, order_no, business_date, opened_by, status)
      values (h, outlet, '${code}-' || i, bd, '${owner}', 'open') returning id into ord;
      insert into pos_order_lines (hotel_id, order_id, name, qty, unit_price, tax_rate, added_by)
      values (h, ord, 'Tea', 1, 40, 5, '${owner}');
    end loop;
  end $$`);

/** Back to nothing: what the delete file does, for whatever of ours is left. */
async function removeOurs() {
  const mine = await sql<{ code: string }>("select code from hotels where code = any($1)", [MINE]);
  if (!mine.length) return;
  const codes = mine.map((h) => h.code);
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true)", [owner]);
    await c.query("select app.reset_test_hotel(id) from hotels where code = any($1) and test_of is not null", [codes]);
    await c.query("select set_config('app.user_id', '', true)");
    await c.query("alter table hotels disable trigger hotels_reset_lock_stays");
    await c.query("update hotels set reset_locked = false where code = any($1)", [codes]);
    await c.query(`update reservations set status = 'checked_out' where status = 'checked_in'
                     and hotel_id in (select id from hotels where code = any($1))`, [codes]);
    for (const t of ["backfill_cash", "data_imports"]) {
      await c.query(`delete from ${t} where hotel_id in (select id from hotels where code = any($1))`, [codes]);
    }
    await c.query("select owner_reset.clear(code, true, null, 'test') from hotels where code = any($1) and test_of is null", [codes]);
    for (const t of ["owner_reset.id_photos_in_drive", "equipment_items", "crs_hotels", "channel_hotels"]) {
      await c.query(`delete from ${t} where hotel_id in (select id from hotels where code = any($1))`, [codes]);
    }
    await c.query("delete from hotels where code = any($1) and test_of is not null and test_of <> id", [codes]);
    await c.query("delete from hotels where code = any($1)", [codes]);
    await c.query("alter table hotels enable trigger hotels_reset_lock_stays");
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  owner = (await one<{ id: string }>(
    "select id::text from staff where is_group_admin and is_active order by created_at, id limit 1")).id;
  await removeOurs();

  /* The real ones as the Properties screen makes them, the test copies as
     the live ones are: a row whose test_of names the real hotel. */
  for (const code of ["AMR", "FXVM", "HGLM", "SHI", "TEWST"]) {
    await sql(`begin; select set_config('app.user_id', '${owner}', true);
      select app.provision_property_unchecked('${code}', '${code} (release 27 test)', 'Pune'); commit;`);
  }
  for (const [code, of] of [["AMRT", "AMR"], ["SHIT", "SHI"], ["THGLM", "HGLM"]]) {
    await sql(`insert into hotels (code, name, city, timezone, test_of)
               select $1, $1 || ' (release 27 test)', 'Pune', 'Asia/Kolkata', id from hotels where code = $2`, [code, of]);
  }
  await sql(`with i as (select gen_random_uuid() as id)
             insert into hotels (id, code, name, city, timezone, test_of)
             select i.id, 'DEMO', 'Training (release 27 test)', 'Training', 'Asia/Kolkata', i.id from i`);
  await sql("update hotels set reset_locked = true where code in ('SHI', 'AMR')");

  await trade("HGLM", { invoice: true, checkedIn: true });
  await trade("AMRT", { bills: 8 });
  await trade("AMR", { invoice: true, checkedIn: true, bills: 3 });
  await trade("FXVM", { invoice: true, checkedIn: true, bills: 2 });
  await trade("DEMO", { bills: 2 });

  /* What a reset keeps and a delete cannot pass, and the files outside the database. */
  const hglm = (await one<{ id: string }>("select id::text from hotels where code = 'HGLM'")).id;
  await sql(`insert into backfill_cash (hotel_id, cash_date, direction, amount, purpose, person)
             values ($1, app.business_date($1) - 30, 'in', 500, 'Opening float', 'Manager')`, [hglm]);
  await sql(`with i as (insert into equipment_items (hotel_id, name, held_as, quantity)
                        values ($1, 'Iron', 'counted', 1) returning id, hotel_id)
             insert into equipment_moves (hotel_id, item_id, kind, to_room_id)
             select i.hotel_id, i.id, 'placed', (select id from rooms where hotel_id = $1 limit 1) from i`, [hglm]);
  await sql(`insert into attachments (hotel_id, subject_table, subject_id, filename, content_type, byte_size, sha256, storage_key)
             select $1, 'reservations', id, 'voucher.pdf', 'application/pdf', 10, repeat('a', 64), $2
               from reservations where hotel_id = $1 limit 1`, [hglm, `${hglm}/kept/voucher.pdf`]);
  await sql(`insert into guest_id_photos (hotel_id, hotel_code, reservation_id, guest_id, uploaded_by, sides,
                                          notice_version, status, stored_at, drive_file_id, cipher_sha256, cipher_bytes)
             select r.hotel_id, 'HGLM', r.id, r.guest_id, $2, '{front}', 'test', 'stored', now(),
                    'hglm-drive-file-1', repeat('a', 64), 10
               from reservations r where r.hotel_id = $1 limit 1`, [hglm, owner]);

  /* A person at each of five, at nowhere else; one at AMRT and AMR, who keeps AMR; one at FXVM. */
  for (const code of ["HGLM", "SHI", "SHIT", "TEWST", "AMRT", "AMR", "FXVM"]) {
    const email = `r27-${code.toLowerCase()}@fidato.in`;
    people[code] = (await one<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [email, `R27 ${code} clerk`])).id;
    await sql(`insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'front_desk' from hotels
                where code = any($2) on conflict do nothing`,
      [people[code], code === "AMR" ? ["AMR", "AMRT"] : [code]]);
  }
}, 180_000);

afterAll(async () => {
  await removeOurs();
  await sql("delete from staff_hotels where staff_id = any($1)", [Object.values(people)]);
  await sql("update staff set is_active = false where id = any($1)", [Object.values(people)]);
  await db.end();
}, 180_000);

describe("FXVM afresh (release-27-reset-fxvm.sql)", () => {
  it("clears its bookings and bills, keeps its rooms and people, and starts it today", async () => {
    const amr = await everything("AMR");
    const before = await everything("FXVM");
    expect(before["reservations"]).toBe(2);
    expect(before["staff_hotels"]).toBe(1);
    const r = psql("release-27-reset-fxvm.sql");
    expect(r.out).toContain("COMMIT");
    expect(r.status).toBe(0);
    expect(r.out).toContain("what_goes");
    const after = await everything("FXVM");
    for (const t of ["reservations", "folios", "folio_postings", "payments", "invoices", "pos_orders", "pos_order_lines"]) {
      expect(after[t], t).toBeUndefined();
    }
    for (const t of ["rooms", "room_types", "pos_outlets", "invoice_series", "staff_hotels"]) expect(after[t], t).toBe(before[t]);
    expect(await one(
      `select business_date = (now() at time zone timezone)::date as today, is_active from hotels where code = 'FXVM'`))
      .toEqual({ today: true, is_active: true });
    expect(await everything("AMR")).toEqual(amr);
  });
});

describe("the six deleted (release-27-delete-hotels.sql)", () => {
  let keep: Record<string, Record<string, number>>;
  beforeAll(async () => {
    keep = {};
    for (const code of KEEP) keep[code] = await everything(code);
  });
  const left = async () => (await sql<{ code: string }>(
    "select code from hotels where code = any($1) order by code", [[...SIX, ...KEEP]])).map((h) => h.code);

  it("refuses, changing nothing, when one of the six is missing", async () => {
    await sql("update hotels set code = 'TEWSX' where code = 'TEWST'");
    try {
      const r = psql("release-27-delete-hotels.sql");
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("TEWST is not here");
      expect(await left()).toEqual([...SIX.filter((c) => c !== "TEWST"), ...KEEP].sort());
    } finally {
      await sql("update hotels set code = 'TEWST' where code = 'TEWSX'");
    }
  });

  it("refuses, changing nothing, when another hotel is a test copy of one of the six", async () => {
    await sql(`insert into hotels (code, name, city, timezone, test_of)
               select 'TTEWST', 'TEWST test', 'Pune', 'Asia/Kolkata', id from hotels where code = 'TEWST'`);
    try {
      const r = psql("release-27-delete-hotels.sql");
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("TTEWST is a test copy of one of the six");
      expect(await left()).toEqual([...SIX, ...KEEP].sort());
    } finally {
      await sql("delete from hotels where code = 'TTEWST'");
    }
  });

  it("deletes exactly the six and touches nothing of AMR, FXVM, DEMO or 5EL", { timeout: 120_000 }, async () => {
    const r = psql("release-27-delete-hotels.sql");
    expect(r.out).toContain("COMMIT");
    expect(r.status).toBe(0);
    expect(await left()).toEqual([...KEEP].sort());
    for (const code of KEEP) expect(await everything(code), code).toEqual(keep[code]);
    for (const code of SIX) expect(r.out, code).toContain(` ${code} `);
    /* The guests who stayed only at the six go with them; the others' stay. */
    expect((await sql<{ full_name: string }>(
      "select full_name from guests where full_name = any($1) order by 1",
      [["AMRT Guest", "HGLM Guest", "AMR Guest", "FXVM Guest", "DEMO Guest"]])).map((g) => g.full_name))
      .toEqual(["AMR Guest", "DEMO Guest"]);

    /* The people stay, with no hotel; the one at AMR too keeps AMR. */
    const staff = await sql<{ email: string; active: boolean; hotels: string[] }>(
      `select s.email, s.is_active as active, coalesce(array_agg(h.code) filter (where h.code is not null), '{}') as hotels
         from staff s left join staff_hotels sh on sh.staff_id = s.id left join hotels h on h.id = sh.hotel_id
        where s.id = any($1) group by s.email, s.is_active order by s.email`, [Object.values(people)]);
    expect(staff).toEqual([
      { email: "r27-amr@fidato.in", active: true, hotels: ["AMR"] },
      { email: "r27-amrt@fidato.in", active: true, hotels: [] },
      { email: "r27-fxvm@fidato.in", active: true, hotels: ["FXVM"] },
      { email: "r27-hglm@fidato.in", active: true, hotels: [] },
      { email: "r27-shi@fidato.in", active: true, hotels: [] },
      { email: "r27-shit@fidato.in", active: true, hotels: [] },
      { email: "r27-tewst@fidato.in", active: true, hotels: [] },
    ]);
    /* Named in the output, so the owner can add them elsewhere; the one who keeps AMR is not. */
    for (const code of ["hglm", "shi", "shit", "tewst", "amrt"]) expect(r.out).toContain(`r27-${code}@fidato.in`);
    expect(r.out).not.toContain("r27-amr@fidato.in");
    expect(r.out).not.toContain("r27-fxvm@fidato.in");

    /* The follow-up the database cannot do: the Drive file, the folders on disk. */
    expect(r.out).toContain("https://drive.google.com/file/d/hglm-drive-file-1/view");
    expect(r.out).toMatch(/sudo rm -rf -- \/var\/lib\/fidato\/uploads\/[0-9a-f-]{36} \/var\/lib\/fidato\/uploads\/id-photos\/HGLM/);

    /* The reset lock's guard is on again, and still holds AMR. */
    expect((await one<{ on: string }>(
      "select tgenabled as on from pg_trigger where tgname = 'hotels_reset_lock_stays'")).on).toBe("O");
    await expect(sql("update hotels set reset_locked = false where code = 'AMR'")).rejects.toThrow(/never be reset/);
  });

  it("refuses a second run, and changes nothing", async () => {
    const r = psql("release-27-delete-hotels.sql");
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("None of the six is here");
    expect(await left()).toEqual([...KEEP].sort());
  });
});
