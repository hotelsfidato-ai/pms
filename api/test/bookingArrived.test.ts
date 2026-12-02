import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../src/server.ts";
import { closePool, withUser } from "../src/db.ts";
import { startListening, stopListening, isListening } from "../src/realtime.ts";
import { createChannelBooking } from "../src/modules/reservations/index.ts";

/* ══════════════════════════════════════════════════════════════════
   A BOOKING ARRIVING (the owner, 2 December; lane A)

     · announced from every door: the desk's route, the channel manager's
       in-process door, and a bare insert (the trigger is on the row)
     · to the desk of THAT hotel only - never another hotel's, never a
       waiter's - with no phone, email or ID in what crosses
     · the person's own booking says `mine`, so their toast stays quiet
     · the bell: somebody else's booking is an entry; one's own is not
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "BKAR";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

let hotelId: string, otherHotel: string, typeId: string, otherType: string, source: string;
let ownerId: string, ownerUid: string;
const staff = new Map<string, string>();

const person = async (role: string) => {
  const [p] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [`bkar-${role}@fidato.in`, `${TAG} ${role}`, `test-uid-bkar-${role}`]);
  await sql("delete from staff_hotels where staff_id = $1", [p.id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p.id, hotelId, role]);
  return p.id as string;
};

let day = 0;
/** A night far out, a new one each time, so no room is ever full. */
const nights = () => {
  day += 3;
  const d = new Date(Date.UTC(2031, 0, 1 + day));
  const out = new Date(d.getTime() + 2 * 86_400_000);
  return { checkIn: d.toISOString().slice(0, 10), checkOut: out.toISOString().slice(0, 10) };
};

const deskBooking = (who: string, name: string) =>
  app.request("/api/hotels/5EL/bookings", {
    method: "POST",
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    body: JSON.stringify({
      guestName: `${TAG} ${name}`, phone: "9811177777", email: "bkar@example.test",
      ...nights(), bookingSourceId: source,
      lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, agreedRate: 4000 }],
    }),
  });

/** A booking written straight into the table - no route at all. */
const bareInsert = async (hotel: string, type: string, name: string) => {
  const [g] = await sql("insert into guests (full_name) values ($1) returning id::text", [`${TAG} ${name}`]);
  const { checkIn, checkOut } = nights();
  const [r] = await sql(
    `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, booking_source_id)
     values ($1, $2, $3, $4, $5, $6, 3000, $7) returning id::text`,
    [hotel, `${TAG}-${name}-${Date.now()}`, g.id, type, checkIn, checkOut, source]);
  return r.id as string;
};

beforeAll(async () => {
  [{ id: ownerId, uid: ownerUid }] = await sql(
    "select id::text, firebase_uid as uid from staff where email = 'owner@fidato.in'");
  [{ id: hotelId }] = await sql("select id::text from hotels where code = '5EL'");
  [{ id: otherHotel }] = await sql("select id::text from hotels where code <> '5EL' and is_active order by code limit 1");
  [{ id: typeId }] = await sql(
    "select id::text from room_types where hotel_id = $1 and is_active order by sort_order limit 1", [hotelId]);
  [{ id: otherType }] = await sql(
    "select id::text from room_types where hotel_id = $1 order by sort_order limit 1", [otherHotel]);
  [{ id: source }] = await sql("select id::text from booking_sources where is_active order by name limit 1");
  for (const role of ["front_desk", "pos"]) staff.set(role, await person(role));

  startListening();
  for (let i = 0; i < 100 && !isListening(); i++) await new Promise((r) => setTimeout(r, 50));
});

afterAll(async () => {
  await stopListening();
  await closePool();
});

type Arrived = { id: string; reference: string; guest: string | null; arrival: string; departure: string;
  roomType: string; room: string | null; source: string | null; mine: boolean };

/** Open `who`'s stream at 5EL, act, and collect what arrives until a
    booking frame comes or time runs out. */
async function listen(who: string, ms: number, during: () => Promise<unknown>) {
  const controller = new AbortController();
  const res = await app.request("/api/hotels/5EL/live", {
    headers: { "x-dev-staff-id": who }, signal: controller.signal,
  });
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let frames = decoder.decode((await reader.read()).value);   // `ready`: the watcher is on
  await during();
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && !frames.includes("event: bookings")) {
    const chunk = await Promise.race([reader.read(),
      new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, deadline - Date.now())))]);
    if (!chunk || chunk.done) break;
    frames += decoder.decode(chunk.value, { stream: true });
  }
  controller.abort();
  await reader.cancel().catch(() => {});
  const bookings = frames.split("\n\n").filter((f) => f.includes("event: bookings"))
    .flatMap((f) => (JSON.parse(f.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as
      { bookings: Arrived[] }).bookings);
  return { frames, bookings };
}

describe("a booking arriving", () => {
  it("the desk's booking reaches another desk: named, dated, typed, and nothing private", async () => {
    let reference = "";
    const { frames, bookings } = await listen(ownerId, 8_000, async () => {
      const res = await deskBooking(staff.get("front_desk")!, "Asha Desk");
      expect(res.status, await res.clone().text()).toBe(200);
      reference = ((await res.json()) as { bookings: { reference: string }[] }).bookings[0]!.reference;
    });
    const b = bookings.find((x) => x.reference === reference);
    expect(b, frames).toBeTruthy();
    expect(b).toMatchObject({ guest: `${TAG} Asha Desk`, mine: false, room: null });
    expect(b!.arrival).toMatch(/^2031-/);
    expect(b!.roomType).toBeTruthy();
    expect(Object.keys(b!).sort()).toEqual(
      ["arrival", "departure", "guest", "id", "mine", "reference", "room", "roomType", "source"]);
    expect(frames).not.toContain("9811177777");
    expect(frames).not.toContain("bkar@example.test");
  });

  it("the person's own booking is marked as theirs", async () => {
    const desk = staff.get("front_desk")!;
    const { bookings } = await listen(desk, 8_000, async () => deskBooking(desk, "Own"));
    expect(bookings.find((x) => x.guest === `${TAG} Own`)?.mine).toBe(true);
  });

  it("the channel manager's door is announced", async () => {
    const { bookings } = await listen(ownerId, 8_000, () =>
      withUser(ownerUid, (client) => createChannelBooking(client, ownerId, {
        hotelId, guestName: `${TAG} Channel`, ...nights(), bookingSourceId: source,
        externalRef: `${TAG}-${Date.now()}`,
        lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 1, rooms: 1, agreedRate: 3500 }],
      })));
    expect(bookings.map((x) => x.guest)).toContain(`${TAG} Channel`);
  });

  it("a row written by any door at all is announced: the trigger is on the row", async () => {
    let id = "";
    const { bookings } = await listen(ownerId, 8_000, async () => { id = await bareInsert(hotelId, typeId, "Bare"); });
    expect(bookings.map((x) => x.id)).toContain(id);
  });

  it("another hotel's booking never reaches this hotel's desk", async () => {
    const { frames } = await listen(ownerId, 2_500, () => bareInsert(otherHotel, otherType, "Elsewhere"));
    expect(frames).not.toContain("event: bookings");
  });

  it("a waiter at the same hotel is not told", async () => {
    const { frames } = await listen(staff.get("pos")!, 2_500, () => bareInsert(hotelId, typeId, "Waiter"));
    expect(frames).not.toContain("event: bookings");
  });

  it("the bell: somebody else's booking is an entry, one's own is not", async () => {
    const bell = async (who: string) => {
      const res = await app.request("/api/hotels/5EL/notifications", { headers: { "x-dev-staff-id": who } });
      if (res.status === 403) return undefined;            // a waiter reads no bell at all
      expect(res.status).toBe(200);
      return ((await res.json()) as Array<{ id: string; title: string; link: string }>)
        .find((n) => n.id.startsWith("bookings-arrived-"));
    };
    const desk = staff.get("front_desk")!;
    const res = await deskBooking(desk, "Bell");
    const ownId = ((await res.json()) as { bookings: { id: string }[] }).bookings[0]!.id;

    const owners = await bell(ownerId);
    expect(owners?.id).toBe(`bookings-arrived-${ownId}`);
    expect(owners?.title).toMatch(/new booking/i);

    const theirs = await bell(desk);
    expect(theirs?.id).not.toBe(`bookings-arrived-${ownId}`);
    expect(await bell(staff.get("pos")!)).toBeUndefined();
  });
});
