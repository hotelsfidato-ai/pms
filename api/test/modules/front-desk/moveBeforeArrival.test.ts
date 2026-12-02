import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   MOVE BEFORE ARRIVAL (D27-400 wave 3, front desk)

   A booking due in that already has a room could not change it from the
   guest's panel: Assign refuses a placed booking ("Move them from the
   room"), and the panel offered Move only to a guest in the house. The
   panel now offers Move before arrival; this proves the server's move takes
   it - the whole stay into the new room, nothing billed, the old room free.
   Its own property (MBA), deleted afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const CODE = "MBA";
let hotelId = ""; let owner = ""; let bd = ""; let stayId = "";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

beforeAll(async () => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    owner = (await db.query("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    hotelId = (await db.query("select app.provision_property_unchecked($1, 'Move Ahead', 'Nowhere')::text as id",
      [CODE])).rows[0].id;
    await db.query(
      `insert into rooms (hotel_id, room_type_id, number)
       select $1, (select id from room_types where hotel_id = $1 order by code limit 1), n
         from unnest(array['101', '102']) as n`, [hotelId]);
    bd = (await db.query("select app.business_date($1)::text as d", [hotelId])).rows[0].d;
    const guest = (await db.query("insert into guests (full_name) values ('MBA Guest') returning id::text")).rows[0].id;
    /* Arrives in three days for two nights, already given room 101. */
    stayId = (await db.query(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 order by code limit 1),
               $3::date + 3, $3::date + 5, 3000, 'confirmed') returning id::text`,
      [hotelId, guest, bd])).rows[0].id;
    await db.query(
      `insert into room_assignments (hotel_id, reservation_id, room_id, from_date, to_date, reason)
       select $1, $2, r.id, $3::date + 3, $3::date + 5, 'arrival' from rooms r where r.hotel_id = $1 and r.number = '101'`,
      [hotelId, stayId, bd]);
  } finally { await db.end(); }
});

afterAll(async () => {
  await closePool();
  const triggers = ["folio_postings folio_postings_append_only", "hotels hotels_no_delete"];
  for (const t of triggers) await sql(`alter table ${t.split(" ")[0]} disable trigger ${t.split(" ")[1]}`);
  try { await sql("delete from hotels where id = $1", [hotelId]); }
  finally {
    for (const t of triggers) await sql(`alter table ${t.split(" ")[0]} enable trigger ${t.split(" ")[1]}`);
  }
});

describe("moving a booking that has not arrived", () => {
  it("puts the whole stay in the new room, bills nothing, and frees the old one", async () => {
    const arrival = (await sql("select ($1::date + 3)::text as d", [bd]))[0].d as string;
    const res = await app.request(`/api/hotels/${CODE}/stays/${stayId}/move`, {
      method: "POST",
      headers: { "x-dev-staff-id": owner, "content-type": "application/json" },
      body: JSON.stringify({ roomNumber: "102", from: arrival, reason: "move" }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, to: "102", nightsBefore: 0, nightsAfter: 2 });

    const rooms = await sql(
      `select rm.number from room_assignments a join rooms rm on rm.id = a.room_id
        where a.reservation_id = $1 and a.released_at is null order by a.from_date`, [stayId]);
    expect(rooms).toEqual([{ number: "102" }]);
    expect((await sql("select status from reservations where id = $1", [stayId]))[0]).toEqual({ status: "confirmed" });
    expect((await sql("select count(*)::int as n from folio_postings where reservation_id = $1", [stayId]))[0])
      .toEqual({ n: 0 });
  });
});
