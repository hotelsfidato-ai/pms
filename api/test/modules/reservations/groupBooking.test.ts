import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { withSession } from "../../../src/auth.ts";
import { voucherFacts } from "../../../src/modules/guest-messaging/voucherDocument.ts";

/* ══════════════════════════════════════════════════════════════════
   BIG GROUP BOOKINGS (the owner, 8 December, D8-2, D8-3; migration 308)

     the switch       Group bookings, per hotel, OFF until turned on: off,
                      a group booking is refused
     unnamed rooms    EVERY room is "Guest 1 · <group>", "Guest 2 · ..."
                      (GB-1, D14-30), with no phone or email, marked
                      awaiting its name; the booker is no room's guest, only
                      the group's contact: the organiser, else the booker
     check-in         an unnamed room is refused by the server, and by the
                      database itself; named on the group's rooming list,
                      it is the same guest record, renamed, and the mark goes
     host pays all    the master bill opened and every room routed to it;
                      with Bill to company, refused
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";

const TAG = "GBKT";
let hotelId: string;
let typeId: string;
let source: string;
const groups: string[] = [];
const staff = new Map<string, string>();

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return await db.query(text, params); } finally { await db.end(); }
};

const person = async (role: string) => {
  const { rows } = await sql(
    `insert into staff (email, full_name, firebase_uid)
     values ($1, $2, $3)
     on conflict (email) do update set is_active = true, full_name = excluded.full_name
     returning id::text`,
    [`gbkt-${role}@fidato.in`, `${TAG} ${role}`, `test-uid-gbkt-${role}`]);
  const id = rows[0].id as string;
  await sql("delete from staff_hotels where staff_id = $1", [id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [id, hotelId, role]);
  return id;
};

const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": staff.get("front_desk")!, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const booking = (extra: Record<string, unknown> = {}) => ({
  guestName: `${TAG} Sharma`, phone: "98765 43210", checkIn: "2031-04-10", checkOut: "2031-04-12",
  bookingSourceId: source, groupName: `${TAG} Wedding`,
  lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, rooms: 4, agreedRate: 3000 }],
  unnamedRooms: true, organiserName: `${TAG} Planner`, organiserPhone: "91234 56789",
  ...extra,
});

const switchGroups = (on: boolean) => sql(
  `insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'group_bookings', $2)
   on conflict (hotel_id, module) do update set is_enabled = excluded.is_enabled`, [hotelId, on]);

const rooms = async (groupId: string) => (await sql(
  `select r.id::text, r.reference, r.awaiting_name, r.route_room_to_group as routed, r.guest_id::text,
          g.full_name as guest, g.phone, g.email::text as email
     from reservations r join guests g on g.id = r.guest_id
    where r.group_id = $1 order by r.reference`, [groupId])).rows;

beforeAll(async () => {
  hotelId = (await sql("select id::text from hotels where code = '5EL'")).rows[0].id;
  typeId = (await sql(`select id::text from room_types where hotel_id = $1 and is_active order by sort_order limit 1`,
    [hotelId])).rows[0].id;
  source = (await sql("select id::text from booking_sources where is_active order by name limit 1")).rows[0].id;
  staff.set("front_desk", await person("front_desk"));
});

afterAll(async () => {
  const ids = (await sql("select id::text from reservations where group_id = any($1::uuid[])", [groups])).rows.map((r) => r.id);
  const people = (await sql("select guest_id::text as id from reservations where group_id = any($1::uuid[])", [groups])).rows.map((r) => r.id);
  await sql("delete from folios where reservation_id = any($1::uuid[]) or group_id = any($2::uuid[])", [ids, groups]);
  await sql("delete from reservations where id = any($1::uuid[])", [ids]);
  await sql("delete from reservation_groups where id = any($1::uuid[])", [groups]);
  await sql("alter table guests disable trigger guests_no_delete");
  try { await sql("delete from guests where id = any($1::uuid[]) or full_name like $2", [people, `%${TAG}%`]); }
  finally { await sql("alter table guests enable trigger guests_no_delete"); }
  await sql("delete from hotel_modules where hotel_id = $1 and module = 'group_bookings'", [hotelId]);
  const s = [...staff.values()];
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [s]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [s]);
  await closePool();
});

describe("a group booking", () => {
  it("is off until the hotel turns it on, and is refused while off", async () => {
    const modules = (await (await call("GET", "/modules")).json()) as { modules: { module: string; enabled: boolean }[] };
    expect(modules.modules.find((m) => m.module === "group_bookings")).toEqual({ module: "group_bookings", enabled: false });
    const res = await call("POST", "/bookings", booking());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/^Group bookings are off at this hotel/);
  });

  it("holds every room, each waiting for its guest's name; the booker is only the contact", async () => {
    await switchGroups(true);
    expect(((await (await call("POST", "/bookings", booking({
      lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, rooms: 1, agreedRate: 3000 }],
    }))).json()) as { reason: string }).reason).toBe("A group booking is two rooms or more.");
    /* D14-34: the organiser's email is checked as the booking's own is. */
    expect(((await (await call("POST", "/bookings", booking({ organiserEmail: "planner at home" }))).json()) as
      { reason: string }).reason).toMatch(/^The organiser's email: "planner at home" is not an email address/);

    const res = await call("POST", "/bookings", booking());
    const body = (await res.json()) as { ok: boolean; groupId: string };
    expect(res.status, JSON.stringify(body)).toBe(200);
    groups.push(body.groupId);

    const got = await rooms(body.groupId);
    expect(got.map((r) => [r.guest, r.awaiting_name, r.phone, r.email])).toEqual([
      [`Guest 1 · ${TAG} Wedding`, true, null, null],
      [`Guest 2 · ${TAG} Wedding`, true, null, null],
      [`Guest 3 · ${TAG} Wedding`, true, null, null],
      [`Guest 4 · ${TAG} Wedding`, true, null, null],
    ]);
    /* Each unnamed room has a guest record of its own. */
    expect(new Set(got.map((r) => r.guest_id)).size).toBe(4);
    /* Every room holds the calendar: four confirmed bookings of the type. */
    expect((await sql(`select count(*)::int as n from reservations where group_id = $1 and status = 'confirmed'`,
      [body.groupId])).rows[0].n).toBe(4);
    expect((await sql("select organiser_name, organiser_phone from reservation_groups where id = $1",
      [body.groupId])).rows[0]).toEqual({ organiser_name: `${TAG} Planner`, organiser_phone: "91234 56789" });

    const list = (await (await call("GET", `/groups/${body.groupId}/rooming-list`)).json()) as
      { group: { organiser: unknown }; rows: { awaitingName: boolean }[] };
    expect(list.group.organiser).toEqual({ name: `${TAG} Planner`, phone: "91234 56789", email: null });
    expect(list.rows.filter((r) => r.awaitingName)).toHaveLength(4);
    /* GB-1: no guest record for the booker - they stay in no room. */
    expect((await sql("select count(*)::int as n from guests where full_name = $1", [`${TAG} Sharma`])).rows[0].n).toBe(0);
  });

  it("keeps the booker as the group's contact when no organiser is typed (GB-1)", async () => {
    const res = await call("POST", "/bookings", booking({
      groupName: `${TAG} No Organiser`, organiserName: undefined, organiserPhone: undefined,
      email: "gbkt-booker@example.com" }));
    const body = (await res.json()) as { groupId: string };
    expect(res.status, JSON.stringify(body)).toBe(200);
    groups.push(body.groupId);
    expect((await sql("select organiser_name, organiser_phone, organiser_email::text from reservation_groups where id = $1",
      [body.groupId])).rows[0]).toEqual({ organiser_name: `${TAG} Sharma`, organiser_phone: "98765 43210",
      organiser_email: "gbkt-booker@example.com" });
  });

  /* D14-33 (a): the group's one voucher goes to the organiser until room 1 is named;
     by email too (D14-34), and its PDF names the organiser as the guest. */
  it("sends the group's voucher to the organiser until room 1 is named, then to its guest", async () => {
    const res = await call("POST", "/bookings", booking({
      groupName: `${TAG} Voucher`, whatsappAgreed: true, checkIn: "2031-05-10", checkOut: "2031-05-11",
      organiserEmail: "gbkt-planner@example.com",
      lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, rooms: 2, agreedRate: 3000 }] }));
    const body = (await res.json()) as { groupId: string };
    expect(res.status, JSON.stringify(body)).toBe(200);
    groups.push(body.groupId);
    const [first] = await rooms(body.groupId);
    const owed = async () => (await sql(
      `select reservation_id::text as id, guest_name, guest_phone, guest_email, channel
         from app.guest_messages_owed(null, 3, '09:00', '09:00', '21:00', $1)
        where reservation_id in (select id from reservations where group_id = $2)`,
      [hotelId, body.groupId])).rows;
    const planner = { id: first!.id, guest_name: `${TAG} Planner`, guest_phone: "91234 56789",
      guest_email: "gbkt-planner@example.com" };
    expect(await owed()).toEqual([{ ...planner, channel: "email" }, { ...planner, channel: "whatsapp" }]);
    const guestOnVoucher = () => withSession("dev-owner", async (client) => (await voucherFacts(client, first!.id))?.guest);
    expect(await guestOnVoucher()).toEqual({ name: `${TAG} Planner`, email: "gbkt-planner@example.com", phone: "91234 56789" });

    const named = await call("PUT", `/groups/${body.groupId}/rooming-list`, {
      rows: [{ reservationId: first!.id, guestName: `${TAG} Ravi`, phone: "98765 22222" }] });
    expect(named.status, await named.clone().text()).toBe(200);
    expect(await owed()).toEqual([
      { id: first!.id, guest_name: `${TAG} Ravi`, guest_phone: "98765 22222", guest_email: null, channel: "whatsapp" }]);
    expect(await guestOnVoucher()).toEqual({ name: `${TAG} Ravi`, email: null, phone: "98765 22222" });
  });

  /* GB-3 (D14-30): an unnamed room's own stay shows the organiser's phone as its contact. */
  it("shows the organiser's phone on an unnamed room's stay, and not once it is named", async () => {
    const [first] = await rooms(groups[0]!);
    const stay = (await (await call("GET", `/stays/${first!.id}`)).json()) as { phone: string | null; organiser?: { phone: string } };
    expect(stay.phone).toBeNull();
    expect(stay.organiser).toEqual({ phone: "91234 56789" });
  });

  /* GB-4 (D14-30): a placeholder guest is not in the Guests list until named. */
  it("keeps unnamed rooms' placeholder guests out of the Guests list", async () => {
    const list = (await (await call("GET", "/guests")).json()) as { name: string }[];
    expect(list.filter((g) => g.name.includes(`${TAG} Wedding`))).toEqual([]);
  });

  it("an unnamed room is not checked in until its guest is named; named, it is the same record", async () => {
    const groupId = groups[0]!;
    const unnamed = (await rooms(groupId))[1]!;

    const refused = await call("POST", `/stays/${unnamed.id}/check-in`, { roomNumber: "101" });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { reason: string }).reason)
      .toBe("This group room has no guest's name yet. Type the guest's name first.");
    const express = (await (await call("GET", `/stays/${unnamed.id}/express-check-in`)).json()) as { awaitingName: boolean };
    expect(express.awaitingName).toBe(true);

    /* The database holds it for every other way in (Form C reads checked-in stays). */
    await expect(sql("update reservations set status = 'checked_in' where id = $1", [unnamed.id]))
      .rejects.toThrow(/reservations_named_before_arrival/);

    const named = await call("PUT", `/groups/${groupId}/rooming-list`, {
      rows: [{ reservationId: unnamed.id, guestName: `${TAG} Asha Rao`, phone: "98765 11111" }] });
    expect(named.status, await named.clone().text()).toBe(200);
    const after = (await rooms(groupId))[1]!;
    expect([after.guest, after.phone, after.awaiting_name, after.guest_id])
      .toEqual([`${TAG} Asha Rao`, "98765 11111", false, unnamed.guest_id]);
    /* Named: in the Guests list (GB-4), and the stay's contact is the guest's own (GB-3). */
    const list = (await (await call("GET", "/guests")).json()) as { name: string }[];
    expect(list.map((g) => g.name)).toContain(`${TAG} Asha Rao`);
    const stay = (await (await call("GET", `/stays/${unnamed.id}`)).json()) as { phone: string; organiser?: unknown };
    expect([stay.phone, stay.organiser]).toEqual(["98765 11111", undefined]);

    /* Named, the check-in is refused for its own reasons now, not the name. */
    const next = await call("POST", `/stays/${unnamed.id}/check-in`, { roomNumber: "101" });
    expect(((await next.json()) as { reason?: string }).reason ?? "").not.toMatch(/no guest's name/);
  });

  it("host pays all: the master bill opened and every room routed to it", async () => {
    const res = await call("POST", "/bookings", booking({ hostPays: true, groupName: `${TAG} Host Pays` }));
    const body = (await res.json()) as { groupId: string };
    expect(res.status, JSON.stringify(body)).toBe(200);
    groups.push(body.groupId);
    expect((await rooms(body.groupId)).every((r) => r.routed)).toBe(true);
    const bills = (await sql(
      `select f.status, (select count(*) from folio_postings p where p.folio_id = f.id)::int as lines
         from folios f where f.group_id = $1`, [body.groupId])).rows;
    expect(bills).toEqual([{ status: "open", lines: 0 }]);

    const company = (await sql("select id::text from companies where is_active limit 1")).rows[0]?.id;
    const both = await call("POST", "/bookings", booking({ hostPays: true, companyId: company ?? "x", btcType: "room" }));
    expect(((await both.json()) as { reason: string }).reason).toBe("Host pays all or Bill to company: choose one.");
  });
});
