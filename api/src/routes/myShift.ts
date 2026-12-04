import { Hono } from "hono";
import type { PoolClient as Client } from "pg";
import { withSession } from "../auth.ts";
import { businessDateFor } from "../businessDate.ts";

/* ══════════════════════════════════════════════════════════════════
   MY SHIFT (the owner, 4 December 2026, after Viman Nagar's drawer left
   open overnight: docs/incidents/2026-12-04-viman-nagar-drawer-left-open.md)

   One page a person starting a shift at the desk opens first. Nearly all of
   it is read from where it already lives: the drawers from the Night audit's
   own read (finance's drawersOfDay), the day from the Night audit checklist
   and the house. What only this route answers:

     - the reader's shift times at this hotel (294);
     - the floats handed to them by name and not yet taken up, each with who
       kept it - the same rows app.cashier_float_waiting (165) adds up;
     - each restaurant outlet's day: closed or not (read only; the till is
       never added to the desk's cash);
     - the handover notes (295), the only new data: open ones, and those
       marked done in the last 24 hours. Nothing is deleted or edited.

   Who: whoever may make a booking - the owner, an administrator, the GM, the
   hotel manager and reception (roleGate.ts MY_SHIFT, the menu's own test).
   Core, not a service's: it reads finance, the night audit and the front
   desk, and owns none of them.
   ══════════════════════════════════════════════════════════════════ */

export const myShift = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_MAX = 500;
const TODO_ROWS = 50;

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

myShift.get("/:code/my-shift", async (c) => {
  const body = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const businessDate = await businessDateFor(client, hotelId);

    const { rows: [shift] } = await client.query<{ starts: string; ends: string }>(
      `select to_char(shift_start, 'HH24:MI') as starts, to_char(shift_end, 'HH24:MI') as ends
         from staff_hotels
        where staff_id = $1 and hotel_id = $2 and shift_start is not null`,
      [session.staffId, hotelId]);

    /* Names through app.hotel_people (149): `staff` shows a clerk only their own row. */
    const { rows: waiting } = await client.query<{ amount: string; from_name: string | null; at: string }>(
      `select cs.kept_cash::text as amount, coalesce(s.full_name, hp.full_name) as from_name,
              app.hotel_clock(cs.hotel_id, cs.closed_at, 'DD Mon, HH24:MI') as at
         from cashier_shifts cs
         left join staff s on s.id = cs.staff_id
         left join app.hotel_people($1) hp on hp.id = cs.staff_id
        where cs.hotel_id = $1 and cs.handed_to = $2
          and cs.closed_at is not null and cs.kept_cash > 0
          and not exists (select 1 from cashier_float_claims f where f.closed_shift_id = cs.id)
        order by cs.closed_at`,
      [hotelId, session.staffId]);

    const { rows: tills } = await client.query<{ outlet: string; closed: boolean; orders: number }>(
      `select o.name as outlet,
              exists (select 1 from pos_day_ends d
                       where d.outlet_id = o.id and d.business_date = $2::date
                         and d.closed_at is not null) as closed,
              (select count(*)::int from pos_orders po
                where po.outlet_id = o.id and po.business_date = $2::date) as orders
         from pos_outlets o
        where o.hotel_id = $1 and o.is_active
        order by o.name`,
      [hotelId, businessDate]);

    const { rows: notes } = await client.query<{
      id: string; body: string; by: string | null; at: string; done_by: string | null; done_at: string | null;
    }>(
      `with name as (select id, full_name from staff union select id, full_name from app.hotel_people($1))
       select n.id::text, n.body,
              (select full_name from name where id = n.created_by) as by,
              app.hotel_clock(n.hotel_id, n.created_at, 'DD Mon, HH24:MI') as at,
              (select full_name from name where id = n.done_by) as done_by,
              case when n.done_at is not null
                   then app.hotel_clock(n.hotel_id, n.done_at, 'DD Mon, HH24:MI') end as done_at
         from shift_notes n
        where n.hotel_id = $1
          and (n.done_at is null or n.done_at > now() - interval '24 hours')
        order by n.done_at is not null, coalesce(n.done_at, n.created_at) desc`,
      [hotelId]);

    /* THE DESK'S TO DO (the owner, 5 December): three lists, read only. Each
       is put right through its own door - front desk's Assign room, the
       booking's confirm (reservations/desk.ts), the one voucher (guest
       messaging) - never here. `total` is the whole count; the rows stop at
       TODO_ROWS. */
    const todo = async (where: string) => {
      const { rows } = await client.query<{
        id: string; reference: string; guest: string | null; check_in: string; check_out: string;
        room_type: string | null; total: number;
      }>(
        `select r.id::text, r.reference, g.full_name as guest,
                r.check_in::text, r.check_out::text, rt.name as room_type,
                count(*) over ()::int as total
           from reservations r
           left join guests g on g.id = r.guest_id
           left join room_types rt on rt.id = r.room_type_id
          where r.hotel_id = $1 and ${where}
          order by r.check_in, r.reference
          limit ${TODO_ROWS}`,
        [hotelId, businessDate]);
      return {
        count: rows[0]?.total ?? 0,
        rows: rows.map((r) => ({
          id: r.id, reference: r.reference, guest: r.guest,
          checkIn: r.check_in, checkOut: r.check_out, roomType: r.room_type,
        })),
      };
    };
    /* Today's and tomorrow's arrivals with no room held: the stays read's own
       rule for a confirmed booking (front-desk/stays.ts, FD-17). */
    const toAssign = await todo(
      `r.status = 'confirmed' and r.check_in between $2::date and $2::date + 1
       and not exists (select 1 from room_assignments ra
                        where ra.reservation_id = r.id and ra.released_at is null)`);
    /* Waiting for the hotel, not yet over; the Manager report's 'tentative'. */
    const toConfirm = await todo(`r.status = 'tentative' and r.check_out >= $2::date`);
    /* Confirmed, still to arrive, and no voucher gone either way for its
       booking - a group's is one, about its lead (D22-41, as 289 counts it). */
    const vouchers = await todo(
      `r.status = 'confirmed' and r.check_in >= $2::date
       and r.id = coalesce(app.group_lead(r.group_id), r.id)
       and not exists (
         select 1 from messages_sent m
           join reservations x on x.hotel_id = m.hotel_id and x.id::text = m.about_id
          where m.hotel_id = r.hotel_id and m.about_kind = 'reservation'
            and m.kind in ('booking-confirmation', 'booking-voucher') and m.status = 'sent'
            and coalesce(x.group_id, x.id) = coalesce(r.group_id, r.id))`);

    return {
      businessDate,
      staffId: session.staffId,
      todo: { toAssign, toConfirm, vouchers },
      shift: shift ?? null,
      waiting: waiting.map((w) => ({ amount: Number(w.amount), from: w.from_name, at: w.at })),
      tills,
      notes: notes.map((n) => ({
        id: n.id, body: n.body, by: n.by, at: n.at,
        done: n.done_at !== null, doneBy: n.done_by, doneAt: n.done_at,
      })),
    };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

myShift.post("/:code/my-shift/notes", async (c) => {
  const input = await c.req.json<{ body?: unknown }>().catch(() => ({}) as { body?: unknown });
  const text = typeof input.body === "string" ? input.body.trim() : "";
  if (!text) return c.json(refuse("Write the note first."), 409);
  if (text.length > NOTE_MAX) return c.json(refuse(`Keep a note to ${NOTE_MAX} characters.`), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [made] } = await client.query<{ id: string }>(
      `insert into shift_notes (hotel_id, body, created_by) values ($1, $2, $3) returning id::text`,
      [hotelId, text, session.staffId]);
    return { ok: true as const, id: made!.id };
  });
  return result ? c.json(result) : c.json({ error: "No such property." }, 404);
});

myShift.post("/:code/my-shift/notes/:id/done", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json(refuse("No such note."), 404);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* Once: a note marked done keeps who marked it and when. */
    const { rowCount } = await client.query(
      `update shift_notes set done_by = $3, done_at = now()
        where id = $1 and hotel_id = $2 and done_at is null`,
      [id, hotelId, session.staffId]);
    return rowCount ? { ok: true as const } : refuse("That note is already done, or it is not here.");
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});
