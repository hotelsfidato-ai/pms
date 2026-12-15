import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { businessDateFor } from "../../businessDate.ts";
import { asDocument, issueFromStore, newDocument } from "../stores/index.ts";
import { roleAt, may } from "./repairRoles.ts";

/* ══════════════════════════════════════════════════════════════════
   ROOM AMENITIES GIVEN ON A STAY (release 44, lane STORE2; the master's
   decision 1) - migration 326

   Soap, shampoo, water given free to a room: issued from a store (usually
   the housekeeping store) as ONE numbered store document, kind `amenity`
   (AM-2627-0001), naming the room and the stay checked in there. Each line
   is an issue (department "Room amenities") through the Store's door, so it
   is never more than the store holds and the Store's day book, register and
   undo see it. NEVER CHARGED: a priced minibar item is charged on the
   Minibar, which is unchanged.

   The report: every amenity given in a From-To, by room, item and day, with
   what it cost at the running average of the moment (a dash when nobody
   priced the item). The booking's reference, not the guest's name: the
   Inventory Manager gives amenities and does not read bookings (D27-142).

   GET  /:code/room-amenities?from=&to=   the form's lists and the report   AMENITY_GIVERS
   POST /:code/room-amenities             { room, storeId, lines, note }    AMENITY_GIVERS

   A refusal after a write is THROWN, so the transaction rolls back whole
   (MEMORY 243).
   ══════════════════════════════════════════════════════════════════ */

export const amenities = new Hono<{ Variables: { subject: string } }>();

export const AMENITY_GIVERS: readonly string[] = ["owner", "admin", "gm", "hotel_manager", "housekeeping", "stores"];
export const AMENITY_REFUSED = "Room amenities are given by the owner, an administrator, the general manager, the hotel "
  + "manager, housekeeping or the Inventory Manager. Ask one of them.";

class Refused extends Error {}
const refuse = (reason: string) => ({ ok: false as const, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

amenities.get("/:code/room-amenities", async (c) => {
  const { from, to } = c.req.query();
  if (from !== undefined && (!isDate(from) || !isDate(to) || from > to)) {
    return c.json(refuse("Pick a From and a To date, From first."), 409);
  }
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!may(await roleAt(client, hotelId), AMENITY_GIVERS)) return { forbidden: true as const };
    const today = await businessDateFor(client, hotelId);
    const [start, end] = from ? [from, to!] : [today, today];

    const { rows: stores } = await client.query(
      `select id::text, name from locations where hotel_id = $1 and kind = 'store' and is_active
        order by id = app.main_store($1) desc, name`, [hotelId]);  // the Main store first (D15-10)
    /* What each store holds, of what it holds. */
    const { rows: held } = await client.query(
      `select m.item_id::text as "itemId", i.name, i.unit, m.location_id::text as "storeId", sum(m.quantity)::float8 as held
         from stock_movements m join stock_items i on i.id = m.item_id
        where m.hotel_id = $1 and not m.empty and i.is_active and not i.crockery
        group by m.item_id, i.name, i.unit, m.location_id
       having sum(m.quantity) > 0
        order by i.name`, [hotelId]);
    /* Each room, and whether a stay is checked in there. */
    const { rows: rooms } = await client.query(
      `select rm.number, exists (select 1 from room_assignments ra join reservations r on r.id = ra.reservation_id
                                   where ra.room_id = rm.id and ra.released_at is null and r.status = 'checked_in') as occupied
         from rooms rm where rm.hotel_id = $1 and rm.is_active
        order by length(rm.number), rm.number`, [hotelId]);
    /* THE REPORT: by day, room and item; what stands (an undone one is gone). */
    const { rows: given } = await client.query(
      `with lines as (
         select d.id, d.number, d.business_date, rm.number as room, res.reference, m.id as movement, m.item_id,
                -m.quantity as quantity, app.colleague_name(d.created_by, d.hotel_id) as who
           from stock_documents d
           join rooms rm on rm.id = d.room_id
           left join reservations res on res.id = d.reservation_id
           join stock_movements m on m.document_id = d.id and m.reverses_id is null
          where d.hotel_id = $1 and d.kind = 'amenity' and d.cancelled_at is null
            and d.business_date between $2::date and $3::date),
       costs as (
         select c.* from (select distinct item_id from lines) i cross join lateral app.stock_movement_costs(i.item_id) c)
       select l.id::text as "documentId", l.number, to_char(l.business_date, 'YYYY-MM-DD') as day, l.room,
              l.reference, i.name as item, i.unit, l.quantity::float8 as quantity,
              round(l.quantity * k.unit_value, 2)::float8 as value, l.who
         from lines l join stock_items i on i.id = l.item_id
         left join costs k on k.movement_id = l.movement
        order by l.business_date, length(l.room), l.room, i.name`, [hotelId, start, end]);
    return { from: start, to: end, stores, held, rooms, given };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in body) return c.json(refuse(AMENITY_REFUSED), 403);
  return c.json(body);
});

amenities.post("/:code/room-amenities", async (c) => {
  const input = (await c.req.json().catch(() => ({}))) as {
    room?: string; storeId?: string; note?: string | null; lines?: { itemId?: string; quantity?: number }[];
  };
  const room = String(input.room ?? "").trim().toUpperCase();
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const note = input.note?.trim() || null;
  if (!room) return c.json(refuse("Which room?"), 409);
  if (!UUID.test(input.storeId ?? "")) return c.json(refuse("From which store?"), 409);
  if (lines.length === 0) return c.json(refuse("Add at least one item."), 409);
  if (lines.length > 50) return c.json(refuse("50 items at most at a time."), 409);
  if (lines.some((l) => !UUID.test(l.itemId ?? "") || typeof l.quantity !== "number"
      || !Number.isFinite(l.quantity) || l.quantity <= 0 || l.quantity > 9999 || Math.abs(Math.round(l.quantity * 1000) - l.quantity * 1000) > 1e-6)) {
    return c.json(refuse("Every line: the item and how many, more than zero."), 409);
  }
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) return c.json(refuse("An item is on two lines. Put it on one."), 409);
  if (note && note.length > 300) return c.json(refuse("A note is 300 letters at most."), 409);

  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      const hotelId = await hotelFor(client, c.req.param("code"));
      if (!hotelId) return null;
      if (!may(await roleAt(client, hotelId), AMENITY_GIVERS)) return { forbidden: true as const };
      const { rows: [rm] } = await client.query<{ id: string; number: string }>(
        "select id::text, number from rooms where hotel_id = $1 and upper(number) = $2 and is_active", [hotelId, room]);
      if (!rm) return refuse(`There is no room ${room} here.`);
      /* The stay checked in there; two sharing a room: the first to arrive.
         ponytail: the first stay takes them all; a per-guest split when a hotel asks. */
      const { rows: [stay] } = await client.query<{ id: string }>(
        `select r.id::text from room_assignments ra join reservations r on r.id = ra.reservation_id
          where ra.room_id = $1 and ra.released_at is null and r.status = 'checked_in'
          order by r.check_in, r.reference limit 1`, [rm.id]);
      if (!stay) return refuse(`Nobody is checked in to room ${rm.number}. Amenities are given on a stay.`);
      const { rows: [store] } = await client.query<{ id: string }>(
        "select id::text from locations where id = $1 and hotel_id = $2 and kind = 'store' and is_active", [input.storeId, hotelId]);
      if (!store) return refuse("That is not a store at this property.");

      const doc = await newDocument(client, hotelId, session.staffId, {
        kind: "amenity", storeId: store.id, roomId: rm.id, reservationId: stay.id, note,
      });
      await asDocument(client, doc.id, async () => {
        for (const l of lines) {
          const out = await issueFromStore(client, hotelId, session.staffId, {
            itemId: l.itemId!, storeId: store.id, quantity: l.quantity!,
            department: "Room amenities", note: `Room ${rm.number}${note ? `: ${note}` : ""}`,
          });
          if (!out.ok) throw new Refused(out.reason);
        }
      });
      return { ok: true as const, data: { id: doc.id, number: doc.number } };
    });
    if (!result) return c.json({ error: "No such property." }, 404);
    if ("forbidden" in result) return c.json(refuse(AMENITY_REFUSED), 403);
    return c.json(result, result.ok ? 200 : 409);
  } catch (error) {
    if (error instanceof Refused) return c.json(refuse(error.message), 409);
    throw error;
  }
});
