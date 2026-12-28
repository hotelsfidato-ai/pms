import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { withUser, type Client } from "../../db.ts";
import { canSend, messageIdFor, send, type Message } from "../../sending.ts";
import { ownWording } from "../guest-messaging/index.ts";

/* ══════════════════════════════════════════════════════════════════
   HOLDS WITH A RELEASE DATE (D22D-6, migration 347)

   A hold is the Waiting booking (status 'tentative'). Where the hotel has
   switched on "Release dates on Waiting bookings" (Settings > Front desk
   rules), it may carry a release date and time on the hotel's clock and
   "remind the guest N days before". Two more switches, both off, make
   something happen on its own:

     automatic release   at the time, a still-Waiting booking is cancelled,
                         "Hold released", no fee; the bell says so
     guest reminder      one email, through the one door out (sending.ts)

   With the first switch off, the two fields are refused and nothing is
   shown: the booking is exactly as before 347.
   ══════════════════════════════════════════════════════════════════ */

export const holds = new Hono<{ Variables: { subject: string } }>();

export const HOLD_RELEASED = "Hold released";
export const HOLDS_OFF =
  "Release dates on Waiting bookings are off at this hotel. Settings > Front desk rules switches them on.";
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export interface HoldAsked { holdReleaseAt?: unknown; holdRemindDays?: unknown }
export interface Hold { at: string; days: number | null }

const given = (v: unknown) => v !== undefined && v !== null && v !== "";

/** The hold a request asks for: null for none (every booking until a hotel
    switches it on), or the refusal in a sentence. Above any write. */
export async function holdFrom(
  client: Client, hotelId: string, asked: HoldAsked, waiting: boolean, checkIn: string,
): Promise<{ ok: true; hold: Hold | null } | { ok: false; reason: string }> {
  if (!given(asked.holdReleaseAt) && !given(asked.holdRemindDays)) return { ok: true, hold: null };
  const { rows: [h] } = await client.query<{ on: boolean }>(
    "select holds_release_on as on from hotels where id = $1", [hotelId]);
  if (!h?.on) return { ok: false, reason: HOLDS_OFF };
  if (!waiting) return { ok: false, reason: "A release date is for a Waiting booking only." };
  const at = asked.holdReleaseAt;
  if (typeof at !== "string" || !LOCAL.test(at)) {
    return { ok: false, reason: "Say when the hold is released: a date and a time." };
  }
  if (at.slice(0, 10) > checkIn) return { ok: false, reason: "A hold is released on or before its arrival day." };
  const { rows: [t] } = await client.query<{ future: boolean }>(
    "select app.hotel_moment($1, $2) > now() as future", [hotelId, at]);
  if (!t?.future) return { ok: false, reason: "The release time has already passed." };
  let days: number | null = null;
  if (given(asked.holdRemindDays)) {
    days = Number(asked.holdRemindDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      return { ok: false, reason: "Remind the guest 1 to 90 days before the release, or leave it blank." };
    }
  }
  return { ok: true, hold: { at, days } };
}

/** Kept on the rooms just made, or cleared with null. Below the last refusal. */
export async function saveHold(client: Client, hotelId: string, ids: string[], hold: Hold | null) {
  await client.query(
    `update reservations set hold_release_at = app.hotel_moment($1, $3), hold_remind_days = $4
      where hotel_id = $1 and id = any($2::uuid[])`,
    [hotelId, ids, hold?.at ?? null, hold?.days ?? null]);
}

/* ── Changing a hold on a Waiting booking: every waiting room of its group,
   as Confirm and Cancel do. `reservation: edit` (roleGate). ──────────── */
holds.put("/:code/stays/:id/hold", async (c) => {
  const input = await c.req.json<HoldAsked>().catch(() => ({}) as HoldAsked);
  const result = await withSession(c.get("subject"), async (client) => {
    const { rows: [hotel] } = await client.query<{ id: string }>(
      "select id::text from hotels where code = upper($1)", [c.req.param("code")]);
    if (!hotel) return null;
    const { rows: [stay] } = await client.query<{ status: string; check_in: string; group_id: string | null }>(
      "select status, check_in::text, group_id::text from reservations where id = $1::uuid and hotel_id = $2",
      [/^[0-9a-f-]{36}$/i.test(c.req.param("id")) ? c.req.param("id") : null, hotel.id]);
    if (!stay) return { ok: false as const, reason: "No such booking." };
    const clearing = !given(input.holdReleaseAt) && !given(input.holdRemindDays);
    const asked = await holdFrom(client, hotel.id, input, stay.status === "tentative", stay.check_in);
    if (!asked.ok) return asked;
    if (clearing) {
      const { rows: [h] } = await client.query<{ on: boolean }>(
        "select holds_release_on as on from hotels where id = $1", [hotel.id]);
      if (!h?.on) return { ok: false as const, reason: HOLDS_OFF };
      if (stay.status !== "tentative") return { ok: false as const, reason: "A release date is for a Waiting booking only." };
    }
    const { rows } = await client.query<{ id: string }>(
      `select id::text from reservations
        where hotel_id = $1 and status = 'tentative'
          and (id = $2::uuid or group_id = $3::uuid)`, [hotel.id, c.req.param("id"), stay.group_id]);
    await saveHold(client, hotel.id, rows.map((r) => r.id), asked.hold);
    return { ok: true as const, rooms: rows.length };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── The sweep (guest-messaging's minute, jobs.ts) ────────────────────
   Runs as nobody, through 347's two definers. One step per transaction,
   as the voucher sweep does: a failed reminder does not undo a release. */
type Run = <T>(fn: (client: Client) => Promise<T>) => Promise<T>;
const nobody: Run = (fn) => withUser("", fn);

interface Owed extends Record<string, unknown> {
  reservation_id: string; reference: string; hotel_id: string; hotel_code: string;
  hotel_name: string; hotel_phone: string | null; guest_name: string; guest_email: string;
  check_in: string; check_out: string; release_local: string;
}
const asWritten = (iso: string) => iso.split("-").reverse().join("/");

export function reminderFor(o: Owed): Message {
  return {
    id: messageIdFor("hold-reminder", o.reservation_id, "email"),
    channel: "email",
    kind: "hold-reminder",
    hotel: { id: o.hotel_id, code: o.hotel_code, name: o.hotel_name, phone: o.hotel_phone },
    to: { name: o.guest_name, email: o.guest_email },
    data: {
      reference: o.reference, guestName: o.guest_name, hotelName: o.hotel_name,
      checkIn: o.check_in, checkOut: o.check_out,
      checkInText: asWritten(o.check_in), checkOutText: asWritten(o.check_out),
      releaseText: `${asWritten(o.release_local.slice(0, 10))} ${o.release_local.slice(11)}`,
    },
    about: { kind: "reservation", id: o.reservation_id },
    sentBy: null,
  };
}

export async function runHolds(run: Run = nobody): Promise<{ released: number; reminded: number }> {
  const released = await run(async (client) =>
    (await client.query("select reservation_id from app.release_due_holds()")).rowCount ?? 0);
  let reminded = 0;
  /* Nothing is even asked until sending is set up (sending.ts). */
  if (!canSend()) return { released, reminded };
  const owed = await run(async (client) =>
    (await client.query<Owed>(
      `select reservation_id::text, reference, hotel_id::text, hotel_code, hotel_name, hotel_phone,
              guest_name, guest_email, check_in::text, check_out::text, release_local
         from app.hold_reminders_owed()`)).rows);
  for (const o of owed) {
    try {
      const answer = await run(async (client) => send(client, await ownWording(client, reminderFor(o))));
      if (answer.ok) reminded += 1;
    } catch (error) {
      console.error("[holds] reminder failed for", o.reference, error instanceof Error ? error.message : error);
    }
  }
  return { released, reminded };
}

/* ── The bell (the core's notifications.ts asks this) ────────────────
   Only where the hotel has release dates on. Holds past their release (still
   waiting: the automatic release is off, or not yet run), holds within a day
   of it, and holds the system released in the last day. */
export async function holdAlerts(client: Client, hotelId: string): Promise<{
  past: number; soon: number; released: string[]; /** When the newest was released. */ releasedAt: Date | null;
}> {
  /* RELEASED: by the system, in the last day. */
  const RELEASED = `r.status = 'cancelled' and r.cancel_reason = $2 and r.cancelled_by is null
                and r.cancelled_at > now() - interval '1 day'`;
  const { rows: [a] } = await client.query<{ on: boolean; past: number; soon: number; released: string[]; releasedAt: Date | null }>(
    `select h.holds_release_on as on,
            count(*) filter (where r.status = 'tentative' and r.hold_release_at <= now())::int as past,
            count(*) filter (where r.status = 'tentative' and r.hold_release_at > now()
                               and r.hold_release_at <= now() + interval '1 day')::int as soon,
            coalesce(array_agg(r.reference order by r.reference) filter (where ${RELEASED}), '{}') as released,
            max(r.cancelled_at) filter (where ${RELEASED}) as "releasedAt"
       from hotels h
       left join reservations r on r.hotel_id = h.id and r.hold_release_at is not null
      where h.id = $1
      group by h.holds_release_on`, [hotelId, HOLD_RELEASED]);
  return a?.on ? a : { past: 0, soon: 0, released: [], releasedAt: null };
}
