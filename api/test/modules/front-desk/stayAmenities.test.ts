import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   AMENITIES GIVEN, ON THE STAY PANEL (release 44, lane REP3)

   GET /stays/:id/amenities: the date, item and how many given to the stay
   (housekeeping's register, migration 326), without the cost; an undone
   one is gone. At 5EL, every row tagged and taken away after (MEMORY 476).
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "REP3AM";
let hotel = "";
let store = "";
let soap = "";
const who: Record<string, string> = {};
const docs: string[] = [];

async function sql<T = Record<string, any>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (as: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": as, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  hotel = (await sql<{ id: string }>("select id::text from hotels where code = '5EL'"))[0]!.id;
  for (const role of ["housekeeping", "front_desk", "stores"]) {
    const [s] = await sql<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [`rep3am-${role}@fidato.in`, `${TAG} ${role}`]);
    await sql(`insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)
               on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s!.id, hotel, role]);
    who[role] = s!.id;
  }
  store = (await sql<{ id: string }>(
    "insert into locations (hotel_id, name, kind) values ($1, $2, 'store') returning id::text", [hotel, `${TAG} store`]))[0]!.id;
  soap = (await sql<{ id: string }>(
    "insert into stock_items (hotel_id, name, unit) values ($1, $2, 'piece') returning id::text", [hotel, `${TAG} Soap`]))[0]!.id;
  await sql(`insert into stock_movements (hotel_id, item_id, location_id, business_date, kind, quantity, unit_cost, moved_by)
             values ($1, $2, $3, app.business_date($1), 'receipt', 10, 12, $4)`, [hotel, soap, store, who["stores"]]);
});

afterAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  const c = await db.connect();
  try {
    await c.query("set session_replication_role = replica");
    await c.query("delete from stock_movements where item_id = $1", [soap]);
    await c.query("delete from stock_documents where id = any($1::uuid[])", [docs]);
    await c.query("delete from stock_items where id = $1", [soap]);
    await c.query("delete from locations where id = $1", [store]);
    await c.query("delete from staff_hotels where staff_id = any($1::uuid[])", [Object.values(who)]);
    await c.query("set session_replication_role = origin");
  } finally {
    c.release();
    await db.end();
  }
  await closePool();
});

describe("amenities given, on the stay", () => {
  it("reception reads the date, item and how many, never the cost; an undone one is gone", async () => {
    const [stay] = await sql<{ number: string; id: string }>(
      `select rm.number, r.id::text from room_assignments ra join reservations r on r.id = ra.reservation_id
         join rooms rm on rm.id = ra.room_id
        where r.hotel_id = $1 and ra.released_at is null and r.status = 'checked_in'
        order by rm.number, r.check_in, r.reference limit 1`, [hotel]);
    expect(stay, "the demo has a stay checked in").toBeTruthy();
    const read = async () => {
      const res = await call(who["front_desk"]!, "GET", `/stays/${stay!.id}/amenities`);
      expect(res.status, await res.clone().text()).toBe(200);
      return ((await res.json()) as { amenities: Record<string, unknown>[] }).amenities.filter((a) => a["item"] === `${TAG} Soap`);
    };
    expect(await read()).toEqual([]);

    const give = await call(who["housekeeping"]!, "POST", "/room-amenities",
      { room: stay!.number, storeId: store, lines: [{ itemId: soap, quantity: 2 }] });
    expect(give.status, await give.clone().text()).toBe(200);
    const id = ((await give.json()) as { data: { id: string } }).data.id;
    docs.push(id);

    const [day] = await sql<{ d: string }>("select app.business_date($1)::text as d", [hotel]);
    expect(await read()).toEqual([{ day: day!.d, item: `${TAG} Soap`, unit: "piece", quantity: 2 }]);

    const undo = await call(who["stores"]!, "POST", `/stores/documents/${id}/undo`, { reason: "Wrong room" });
    expect(undo.status, await undo.clone().text()).toBe(200);
    expect(await read()).toEqual([]);
  });

  it("is no such stay for a stay id that is not one", async () => {
    expect((await call(who["front_desk"]!, "GET", "/stays/not-an-id/amenities")).status).toBe(404);
  });
});
