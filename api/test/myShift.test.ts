import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   MY SHIFT (the owner, 4 December 2026)

   The desk's page for starting and handing over a shift: what only its own
   route answers - the float handed to the reader by name and from whom, the
   reader's shift times, the restaurant tills' day, and the handover notes
   (295) - for the five who may make a booking, nobody else. The drawers on
   the page are the Night audit's Cash section, which now says whose each is.

   ITS OWN HOTEL, MSH (MEMORY 493): never a drawer or a note in 5EL.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "MYSHIFT";
const CODE = "MSH";
let hotel = "";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const at = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

interface Note { id: string; body: string; by: string; at: string; done: boolean; doneBy: string | null; doneAt: string | null }
interface Mine {
  staffId: string; shift: { starts: string; ends: string } | null;
  waiting: { amount: number; from: string; at: string }[];
  tills: unknown[]; notes: Note[];
}
const mine = async (who: string) => (await (await at(who, "GET", "/my-shift")).json()) as Mine;

const people: Record<string, string> = {};
const ids = () => Object.values(people);

beforeAll(async () => {
  const [owner] = await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'");
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner!.id]);
    hotel = (await db.query("select app.provision_property_unchecked($1, 'My Shift Test', 'Nowhere')::text as id",
      [CODE])).rows[0].id as string;
  } finally { await db.end(); }
  const roles: Record<string, string> = { anil: "front_desk", bina: "front_desk", hm: "hotel_manager", hk: "housekeeping" };
  for (const [key, role] of Object.entries(roles)) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true, home_screen = null returning id::text`,
      [`myshift-${key}@fidato.in`, `${TAG} ${key}`, `test-uid-myshift-${key}`]);
    people[key] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
  }
});

afterAll(async () => {
  await sql("delete from cashier_shifts where staff_id = any($1) or handed_to = any($1) or hotel_id = $2", [ids(), hotel]);
  await sql("delete from shift_notes where hotel_id = $1", [hotel]);
  await sql("delete from staff_hotels where staff_id = any($1) or hotel_id = $2", [ids(), hotel]);
  await sql("update staff set is_active = false where id = any($1)", [ids()]);
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("delete from hotels where id = $1", [hotel]);
  } finally {
    await db.query("alter table hotels enable trigger hotels_no_delete");
    await db.end();
  }
  await sql("delete from reservation_groups where name like $1", [`${TAG}%`]);
  await closePool();
});

describe("who opens My shift", () => {
  it("reception and the hotel manager; not housekeeping, read or write", async () => {
    expect((await at(people.anil!, "GET", "/my-shift")).status).toBe(200);
    expect((await at(people.hm!, "GET", "/my-shift")).status).toBe(200);
    expect((await at(people.hk!, "GET", "/my-shift")).status).toBe(403);
    expect((await at(people.hk!, "POST", "/my-shift/notes", { body: `${TAG} no` })).status).toBe(403);
  });

  it("starts reception and the hotel manager there when they chose nothing; not housekeeping", async () => {
    const first = async (who: string) => ((await (await app.request("/api/hotels", {
      headers: { "x-dev-staff-id": who } })).json()) as { scope: { homeScreen: string } }).scope.homeScreen;
    expect(await first(people.anil!)).toBe("my-shift");
    expect(await first(people.hm!)).toBe("my-shift");
    expect(await first(people.hk!)).toBe("dashboard");
  });
});

describe("the handover notes (295)", () => {
  it("a note is written, shows who and when on the hotel's clock, and is refused empty or too long", async () => {
    expect((await at(people.anil!, "POST", "/my-shift/notes", { body: "   " })).status).toBe(409);
    expect((await at(people.anil!, "POST", "/my-shift/notes", { body: "x".repeat(501) })).status).toBe(409);
    const made = await at(people.anil!, "POST", "/my-shift/notes", { body: `  ${TAG} 204 wants a wake-up call  ` });
    expect(made.status, await made.clone().text()).toBe(200);
    const { id } = (await made.json()) as { id: string };

    const note = (await mine(people.bina!)).notes.find((n) => n.id === id)!;
    expect(note).toMatchObject({ body: `${TAG} 204 wants a wake-up call`, by: `${TAG} anil`, done: false });
    const [clock] = await sql<{ t: string }>(
      `select to_char(n.created_at at time zone h.timezone, 'DD Mon, HH24:MI') as t
         from shift_notes n join hotels h on h.id = n.hotel_id where n.id = $1`, [id]);
    expect(note.at).toBe(clock!.t);
  });

  it("done once, by whom, kept 24 hours greyed under the open ones; never twice", async () => {
    const made = (await (await at(people.anil!, "POST", "/my-shift/notes", { body: `${TAG} second` })).json()) as { id: string };
    const done = await at(people.bina!, "POST", `/my-shift/notes/${made.id}/done`);
    expect(done.status, await done.clone().text()).toBe(200);
    expect((await at(people.anil!, "POST", `/my-shift/notes/${made.id}/done`)).status).toBe(409);

    const notes = (await mine(people.anil!)).notes;
    expect(notes.at(-1)).toMatchObject({ id: made.id, done: true, doneBy: `${TAG} bina` });
    expect(notes.findIndex((n) => n.done)).toBeGreaterThan(notes.findIndex((n) => !n.done));

    await sql("update shift_notes set done_at = now() - interval '25 hours' where id = $1", [made.id]);
    expect((await mine(people.anil!)).notes.some((n) => n.id === made.id)).toBe(false);
  });

  it("the app may not delete a note or change its words", async () => {
    const [grants] = await sql<{ del: boolean; upd: boolean }>(
      `select has_table_privilege('pms_app', 'shift_notes', 'delete') as del,
              has_column_privilege('pms_app', 'shift_notes', 'body', 'update') as upd`);
    expect(grants).toEqual({ del: false, upd: false });
  });
});

describe("the cash handed to me", () => {
  it("a float kept for a person waits for them by name, then is in their drawer from whom", async () => {
    const { anil, bina } = people;
    expect((await at(anil!, "POST", "/cashier-shift/open", { opening: 2000 })).status).toBe(200);
    expect((await at(anil!, "POST", "/cashier-shift/count", { denominations: [{ value: 500, count: 4 }] })).status).toBe(200);
    const closed = await at(anil!, "POST", "/cashier-shift/close", { keptCash: 2000, handOverTo: bina });
    expect(closed.status, await closed.clone().text()).toBe(200);

    const waiting = (await mine(bina!)).waiting;
    expect(waiting).toEqual([expect.objectContaining({ amount: 2000, from: `${TAG} anil` })]);
    expect((await mine(anil!)).waiting).toEqual([]);

    /* Start my shift is Cashiering's open: the float is taken up, once. */
    expect((await at(bina!, "POST", "/cashier-shift/open", { opening: 2000 })).status).toBe(200);
    expect((await mine(bina!)).waiting).toEqual([]);
    const audit = (await (await at(bina!, "GET", "/night-audit")).json()) as {
      cash: { staffId: string; closedAt: string | null; floatFrom: string[]; opening: number }[];
    };
    const own = audit.cash.find((d) => d.staffId === bina && !d.closedAt)!;
    expect(own).toMatchObject({ opening: 2000, floatFrom: [`${TAG} anil`] });
  });

  it("my shift times read back as set", async () => {
    await sql("update staff_hotels set shift_start = '21:00', shift_end = '09:00' where staff_id = $1", [people.bina]);
    expect((await mine(people.bina!)).shift).toEqual({ starts: "21:00", ends: "09:00" });
    expect((await mine(people.anil!)).shift).toBeNull();
  });
});

describe("the desk's To do (the owner, 5 December)", () => {
  interface List { count: number; rows: { id: string; reference: string; guest: string | null; checkIn: string }[] }
  type Todo = { toAssign: List; toConfirm: List; vouchers: List };
  const todo = async () => ((await (await at(people.anil!, "GET", "/my-shift")).json()) as { todo: Todo }).todo;
  const made: Record<string, string> = {};

  beforeAll(async () => {
    const [owner] = await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'");
    const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
    try {
      await db.query("select set_config('app.user_id', $1, false)", [owner!.id]);
      await db.query("select app.bulk_create_rooms($1, 'STD', 1::smallint, 101, 102)", [hotel]);
    } finally { await db.end(); }
    const [group] = await sql<{ id: string }>(
      "insert into reservation_groups (name) values ($1) returning id::text", [`${TAG} wedding`]);
    /* [key, status, arrives in days, a room held, in the group] */
    const book: [string, string, number, boolean, boolean][] = [
      ["today", "confirmed", 0, false, false],
      ["tomorrowPlaced", "confirmed", 1, true, false],
      ["later", "confirmed", 2, false, false],
      ["waiting", "tentative", 3, false, false],
      ["gone", "cancelled", 0, false, false],
      ["groupA", "confirmed", 4, true, true],
      ["groupB", "confirmed", 4, true, true],
    ];
    let room = 101;
    for (const [key, status, inDays, placed, inGroup] of book) {
      const [g] = await sql<{ id: string }>("insert into guests (full_name) values ($1) returning id::text", [`${TAG} ${key}`]);
      const [r] = await sql<{ id: string }>(
        `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status, group_id)
         values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 limit 1),
                 app.business_date($1) + $3::int, app.business_date($1) + $3::int + 1, 2000, $4, $5) returning id::text`,
        [hotel, g!.id, inDays, status, inGroup ? group!.id : null]);
      made[key] = r!.id;
      if (placed) {
        await sql(
          `insert into room_assignments (hotel_id, reservation_id, room_id, from_date, to_date, reason)
           select $1, $2, id, app.business_date($1) + $3::int, app.business_date($1) + $3::int + 1, 'arrival'
             from rooms where hotel_id = $1 and number = $4`, [hotel, r!.id, inDays, String(room)]);
        room = room === 101 ? 102 : 101;
      }
    }
  });

  const ids = (l: List) => l.rows.map((r) => r.id).sort();

  it("rooms to assign: today's and tomorrow's confirmed arrivals with no room, nothing else", async () => {
    const t = await todo();
    expect(t.toAssign.count).toBe(1);
    expect(t.toAssign.rows[0]).toMatchObject({ id: made.today, guest: `${TAG} today` });
  });

  it("bookings to confirm: the ones waiting for the hotel", async () => {
    const t = await todo();
    expect(t.toConfirm.count).toBe(1);
    expect(ids(t.toConfirm)).toEqual([made.waiting]);
  });

  it("vouchers not sent: confirmed and to come, a group once, and gone once one is sent", async () => {
    const before = await todo();
    const lead = before.vouchers.rows.find((r) => r.id === made.groupA || r.id === made.groupB)!.id;
    expect(ids(before.vouchers)).toEqual([made.today!, made.tomorrowPlaced!, made.later!, lead].sort());
    expect(before.vouchers.count).toBe(4);

    /* A failed send is not a voucher; one about the group's other room covers
       the whole group (D22-41). */
    const other = lead === made.groupA ? made.groupB : made.groupA;
    for (const [about, status] of [[made.today, "failed"], [made.later, "sent"], [other, "sent"]] as const) {
      await sql(
        `insert into messages_sent (hotel_id, channel, kind, about_kind, about_id, status)
         values ($1, 'email', 'booking-confirmation', 'reservation', $2, $3)`, [hotel, about, status]);
    }
    const after = await todo();
    expect(ids(after.vouchers)).toEqual([made.today!, made.tomorrowPlaced!].sort());
    expect(after.vouchers.count).toBe(2);
  });

  it("confirming through the booking's own door moves it from one list to the next", async () => {
    const ok = await at(people.anil!, "POST", `/stays/${made.waiting}/confirm`);
    expect(ok.status, await ok.clone().text()).toBe(200);
    const t = await todo();
    expect(t.toConfirm.count).toBe(0);
    expect(ids(t.vouchers)).toContain(made.waiting);
  });
});
