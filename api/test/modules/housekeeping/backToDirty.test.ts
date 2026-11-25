import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   BACK TO DIRTY (UXF-22, the owner's D27-400 (8): "yes, for the supervisor
   and GM")

   A mis-tapped Clean or Inspected made a room sellable and nothing on the
   board took it back. The owner, an administrator, the GM or the hotel
   manager (the supervisor: there is no other) may put a cleaned room back
   to dirty; a housekeeper or the desk is refused by the SERVER, and the room
   is left as it was. A room already dirty is anybody's to leave dirty.
   A property of its own, made and removed here.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = `BD${String(process.pid).slice(-2)}`;

const pool = async () => new (await import("pg")).default.Pool({ connectionString: SUPER });
const sql = async (text: string, params: unknown[] = []) => {
  const db = await pool();
  try { return await db.query(text, params); } finally { await db.end(); }
};

let hotel: string, owner: string, gm: string, manager: string, desk: string, keeper: string;

const put = async (who: string, room: string, state: string) => {
  const res = await app.request(`/api/hotels/${CODE}/rooms/${room}/housekeeping`, {
    method: "PUT", headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  return { status: res.status, body: (await res.json()) as { allowed?: boolean; reason?: string } };
};
const roomState = async (n: string) =>
  (await sql("select housekeeping_status as s from rooms where hotel_id = $1 and number = $2", [hotel, n])).rows[0].s as string;
const setState = (n: string, s: string) =>
  sql("update rooms set housekeeping_status = $3 where hotel_id = $1 and number = $2", [hotel, n, s]);

const person = async (key: string, role: string) => {
  const { rows } = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [`bd-${key}@fidato.in`, `BDTEST ${key}`, `test-uid-bd-${key}`]);
  await sql("delete from staff_hotels where staff_id = $1", [rows[0].id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [rows[0].id, hotel, role]);
  return rows[0].id as string;
};

beforeAll(async () => {
  owner = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  const db = await pool();
  await db.query("select set_config('app.user_id', $1, false)", [owner]);
  hotel = (await db.query("select app.provision_property_unchecked($1, 'Back To Dirty Test', 'Nowhere')::text as id", [CODE])).rows[0].id;
  await db.query("select app.bulk_create_rooms($1, 'STD', 1::smallint, 101, 102)", [hotel]);
  await db.end();
  gm = await person("gm", "gm");
  manager = await person("manager", "hotel_manager");
  desk = await person("desk", "front_desk");
  keeper = await person("keeper", "housekeeping");
});

afterAll(async () => {
  const db = await pool();
  await db.query("select set_config('app.user_id', $1, false)", [owner]);
  await db.query("alter table hotels disable trigger hotels_no_delete");
  await db.query("delete from hotels where id = $1", [hotel]);
  await db.query("alter table hotels enable trigger hotels_no_delete");
  await db.query("update staff set is_active = false where email like 'bd-%@fidato.in'");
  await db.end();
  await closePool();
});

describe("a cleaned room put back to dirty", () => {
  it("is refused to a housekeeper and to the desk, and the room stays as it was", async () => {
    for (const was of ["inspected", "clean"]) {
      await setState("101", was);
      for (const who of [keeper, desk]) {
        const res = await put(who, "101", "dirty");
        expect(res.status, `${was}: ${JSON.stringify(res.body)}`).toBe(409);
        expect(res.body.reason).toMatch(/back to dirty is for the owner, an administrator, the general manager or the hotel manager/);
        expect(await roomState("101")).toBe(was);
      }
    }
  });

  it("is the GM's and the hotel manager's to do", async () => {
    await setState("101", "inspected");
    expect((await put(gm, "101", "dirty")).status).toBe(200);
    expect(await roomState("101")).toBe("dirty");
    await setState("101", "clean");
    expect((await put(manager, "101", "dirty")).status).toBe(200);
    expect(await roomState("101")).toBe("dirty");
  });

  it("leaves the forward taps as they were: a housekeeper cleans and inspects", async () => {
    await setState("102", "dirty");
    expect((await put(keeper, "102", "dirty")).status).toBe(200);
    expect((await put(keeper, "102", "clean")).status).toBe(200);
    expect((await put(keeper, "102", "inspected")).status).toBe(200);
    expect(await roomState("102")).toBe("inspected");
  });
});
