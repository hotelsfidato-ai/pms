import { Hono } from "hono";
import { withSession, type Session } from "../../auth.ts";
import { withUser, type Client } from "../../db.ts";
import { issueFolioInvoice, stayBills } from "../finance/index.ts";
import { isForeign } from "../guests/index.ts";
import { closeDay } from "./nightAudit.ts";

/* ══════════════════════════════════════════════════════════════════
   THE NIGHT AUDIT'S AUTOMATIC STEPS (the owner's D22D-8, 22 December)

   "Add all the options, but don't make it default right now. Don't break
   the current system." Four switches per hotel (migration 348), all off:

     the timer        the audit runs by itself at the hotel's time, as the
                      hotel's "Automatic night audit" account - exactly a
                      person's Run (closeDay). Anything a person would have
                      to settle or accept stops it before anything changes;
                      the GM sees why on the bell, the date stays.
     unarrived        mark no-show (as always) or cancel with the hotel's
                      reason - the desk's own cancel, so only the booking's
                      terms charge anything
     extend           a guest still in on their departure day: one more
                      night, the desk's own change of dates at the stay's
                      rate; no rate for that night, no extension
     check out        a guest due out whose bill is paid: the desk's own
                      check-out, the tax invoice issued as the hotel's
                      check-out setting issues it

   No automatic check-in: the owner is asked (Indian hotels see the guest
   and their ID). Every act is a row in night_audit_automatic - the audit
   log carries it, the Night audit report lists it - and is undone by the
   paths that exist: the stay's dates, the cancelled audit's restore.
   ══════════════════════════════════════════════════════════════════ */

export interface AutomaticSettings {
  auto: boolean;
  /** HH:MM on the hotel's clock; null until set. */
  at: string | null;
  unarrived: "no_show" | "cancel";
  cancelReason: string | null;
  extend: boolean;
  checkOut: boolean;
}

export interface AutomaticAct {
  act: "checked_out" | "extended" | "cancelled";
  reservationId: string;
  room: string;
  guest: string;
  detail: string;
}

export async function automaticSettings(client: Client, hotelId: string): Promise<AutomaticSettings> {
  const { rows } = await client.query<AutomaticSettings>(
    `select night_audit_auto as auto, to_char(night_audit_auto_at, 'HH24:MI') as at,
            night_audit_unarrived as unarrived, night_audit_cancel_reason as "cancelReason",
            night_audit_extend as extend, night_audit_check_out as "checkOut"
       from hotels where id = $1`, [hotelId]);
  return rows[0] ?? { auto: false, at: null, unarrived: "no_show", cancelReason: null, extend: false, checkOut: false };
}

const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

async function record(client: Client, hotelId: string, day: string, a: AutomaticAct) {
  await client.query(
    `insert into night_audit_automatic (hotel_id, business_date, reservation_id, act, detail, done_by)
     values ($1, $2::date, $3::uuid, $4, $5, app.current_user_id())`,
    [hotelId, day, a.reservationId, a.act, a.detail]);
}

/* ── The guests still due out ───────────────────────────────────────
   Returns what was done and, for each guest neither switch could answer,
   "room · guest · why". The caller undoes everything when anybody is left.

   THE CHECK-OUTS GO LAST. The desk's check-out stops a guest's key cards
   at the lock, which no rollback takes back, so the guests it would refuse
   (owing, late, foreign: what a person is asked) are told apart first, by
   reading only, and nobody is checked out until nobody is left.
   ponytail: a check-out refused after that read (a race with the desk) is
   still left and rolled back; keys stopped for a guest before it stay
   stopped. */
export async function answerDueOuts(
  client: Client, session: Session, hotelId: string, day: string, s: AutomaticSettings,
): Promise<{ acts: AutomaticAct[]; left: string[] }> {
  const frontDesk = await import("../front-desk/index.ts");
  const { rows } = await client.query<{
    id: string; room: string; guest: string; nationality: string | null;
    foreign_companion: boolean; balance: string; late: boolean; rate: string | null;
  }>(
    `select r.id::text, coalesce(rm.number, '-') as room, g.full_name as guest, g.nationality,
            exists (select 1 from stay_companions c join guests cg on cg.id = c.guest_id
                     where c.reservation_id = r.id and cg.nationality <> 'IN') as foreign_companion,
            /* the check-out's own balance: the stay's own bills */
            (select coalesce(sum(fp.amount + fp.tax_amount), 0) from folio_postings fp
               join folios f on f.id = fp.folio_id
              where f.hotel_id = r.hotel_id and f.reservation_id = r.id and fp.reverses_id is null
                and not exists (select 1 from folio_postings x where x.reverses_id = fp.id))::text as balance,
            app.departure_is_late(r.hotel_id, now(), r.check_in, r.check_out)
              and r.late_checkout_at is null as late,
            app.night_rate(r.id, $2::date)::text as rate
       from reservations r
       join guests g on g.id = r.guest_id
       left join room_assignments ra on ra.reservation_id = r.id and ra.released_at is null
       left join rooms rm on rm.id = ra.room_id
      where r.hotel_id = $1 and r.status = 'checked_in' and r.check_out = $2::date
      order by rm.number collate app.room_order`,
    [hotelId, day]);

  const acts: AutomaticAct[] = [];
  const left: string[] = [];
  const outs: typeof rows = [];

  for (const r of rows) {
    const balance = Math.round(Number(r.balance) * 100) / 100;
    const cannotLeave = balance > 0.5 ? `${rupees(balance)} still owed`
      : balance < -0.5 ? `overpaid by ${rupees(-balance)}`
      : r.late ? "past the check-out time: a late departure needs a person"
      : isForeign(r.nationality) || r.foreign_companion ? "a foreign guest: Form III asks where they go next"
      : null;
    if (s.checkOut && !cannotLeave) { outs.push(r); continue; }

    if (!s.extend) { left.push(`${r.room} · ${r.guest} · ${cannotLeave}`); continue; }
    /* No rate for the night, no extension: no default prices. */
    if (r.rate === null) { left.push(`${r.room} · ${r.guest} · no rate for the night of ${day}`); continue; }
    await client.query("savepoint night_audit_extend");
    const res = await frontDesk.amendBooking(client, session, hotelId, r.id, { checkOut: nextDay(day) });
    if (!res.ok) {
      await client.query("rollback to savepoint night_audit_extend");
      left.push(`${r.room} · ${r.guest} · ${"reason" in res ? res.reason : "could not be kept on"}`);
      continue;
    }
    await client.query("release savepoint night_audit_extend");
    /* The price the night was given: the kept price for a stay priced night
       by night (the calendar's, as the desk's change of dates gives it). */
    const { rows: [p] } = await client.query<{ rate: string | null }>(
      "select app.night_rate($1, $2::date)::text as rate", [r.id, day]);
    acts.push({ act: "extended", reservationId: r.id, room: r.room, guest: r.guest,
      detail: `Kept on one more night, to ${nextDay(day)}, at ${p?.rate == null ? "-" : rupees(Number(p.rate))} before tax` });
  }
  if (left.length) return { acts, left };

  const { rows: [h] } = await client.query<{ mode: string }>(
    "select invoice_at_checkout as mode from hotels where id = $1", [hotelId]);
  for (const r of outs) {
    await client.query("savepoint night_audit_check_out");
    const res = await frontDesk.checkOutStay(client, session, hotelId, r.id, {});
    if (!res.ok) {
      await client.query("rollback to savepoint night_audit_check_out");
      left.push(`${r.room} · ${r.guest} · ${res.reason}`);
      continue;
    }
    await client.query("release savepoint night_audit_check_out");
    /* The tax invoice as the desk's check-out issues it (229): "print" issues
       each bill's at once - nobody is there to print it; the kept copy is
       made all the same. "offer" and "invoices" leave it to a person. A bill
       that cannot be issued says why, and the check-out stands - as at the
       desk, where the Bill tab shows the reason under the button. */
    const said: string[] = [];
    if (h?.mode === "print") {
      for (const b of (await stayBills(client, hotelId, r.id, null)).filter((x) => x.charged)) {
        await client.query("savepoint night_audit_invoice");
        const inv = await issueFolioInvoice(client, hotelId, b.id, { name: b.name, gstin: b.gstin, address: b.address });
        if (inv.ok) {
          await client.query("release savepoint night_audit_invoice");
          said.push(`tax invoice ${inv.number}`);
        } else {
          await client.query("rollback to savepoint night_audit_invoice");
          said.push(`no tax invoice: ${"reason" in inv ? inv.reason : "it could not be issued"}`);
        }
      }
    }
    acts.push({ act: "checked_out", reservationId: r.id, room: r.room, guest: r.guest,
      detail: ["Checked out: nothing owed", ...said].join(", ").slice(0, 300) });
  }
  if (left.length) return { acts, left };
  for (const a of acts) await record(client, hotelId, day, a);
  return { acts, left };
}

/* ── The arrivals that never came, cancelled (the hotel's choice) ──── */
export async function cancelUnarrived(
  client: Client, session: Session, hotelId: string, day: string, reason: string,
): Promise<{ acts: AutomaticAct[]; refused: string | null }> {
  const { cancelBooking } = await import("../reservations/index.ts");
  const { rows } = await client.query<{ id: string; reference: string; guest: string; room: string }>(
    `select r.id::text, r.reference, g.full_name as guest, coalesce(app.stay_room(r.id), '-') as room
       from reservations r join guests g on g.id = r.guest_id
      where r.hotel_id = $1 and r.status = 'confirmed' and r.check_in <= $2::date
        and not app.money_held(r.id)   -- left for the desk (RES-20): nightAudit.ts names them
      order by r.check_in, r.reference`, [hotelId, day]);
  const acts: AutomaticAct[] = [];
  for (const r of rows) {
    const res = await cancelBooking(client, hotelId, r.id, session.staffId, { reason, dryRun: false, waive: false });
    if (!res.ok) return { acts, refused: `${r.reference} could not be cancelled: ${"reason" in res ? res.reason : ""}` };
    const charged = "charged" in res && typeof res.charged === "number" && res.charged > 0 ? res.charged : 0;
    acts.push({ act: "cancelled", reservationId: r.id, room: r.room, guest: r.guest,
      detail: `Cancelled, never arrived: ${reason}`
        + (charged ? `. ${rupees(charged)} charged by the booking's terms` : "") });
  }
  for (const a of acts) await record(client, hotelId, day, a);
  return { acts, refused: null };
}

/* ── The settings (Settings › Times and rules) ───────────────────────── */

export const automatic = new Hono<{ Variables: { subject: string } }>();

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

automatic.get("/:code/night-audit/automatic", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows } = await client.query<{ label: string }>(
      `select label from hotel_lists where hotel_id = $1 and kind = 'reason_cancel' and active
        order by sort, label`, [hotelId]);
    const { rows: [m] } = await client.query<{ may: boolean }>(
      "select app.manages_hotel($1) as may", [hotelId]);
    return { ...(await automaticSettings(client, hotelId)), cancelReasons: rows.map((r) => r.label), mayChange: m!.may };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

automatic.put("/:code/night-audit/automatic", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Partial<Record<keyof AutomaticSettings, unknown>>;
  const no = (reason: string) => c.json({ ok: false, reason }, 409);
  const flag = (v: unknown) => v === true;
  const at = typeof b.at === "string" && b.at ? b.at : null;
  if (at !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return no("The time is HH:MM, by the hotel's clock.");
  if (flag(b.auto) && !at) return no("Say at what time the audit runs by itself.");
  const unarrived = b.unarrived === "cancel" ? "cancel" : b.unarrived === "no_show" || b.unarrived === undefined ? "no_show" : null;
  if (!unarrived) return no("Arrivals that never came are marked no-show or cancelled.");
  const reason = typeof b.cancelReason === "string" ? b.cancelReason.trim() : "";
  if (unarrived === "cancel" && !reason) return no("Pick the reason the cancelled bookings carry.");
  if (reason.length > 200) return no("Keep the reason to 200 characters.");

  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* The owner, an Admin or the GM - the people who set the hotel up. */
    const { rows: [m] } = await client.query<{ may: boolean }>("select app.manages_hotel($1) as may", [hotelId]);
    if (!m!.may) return { ok: false as const, reason: "The night audit's settings are changed by the owner, an administrator or the GM." };
    if (flag(b.auto)) await client.query("select app.night_audit_account_make($1)", [hotelId]);
    await client.query(
      `update hotels
          set night_audit_auto_since = case when $2 and not night_audit_auto then now()
                                            else night_audit_auto_since end,
              night_audit_auto = $2, night_audit_auto_at = $3::time,
              night_audit_unarrived = $4, night_audit_cancel_reason = $5,
              night_audit_extend = $6, night_audit_check_out = $7
        where id = $1`,
      [hotelId, flag(b.auto), at, unarrived, unarrived === "cancel" ? reason : null,
       flag(b.extend), flag(b.checkOut)]);
    return { ok: true as const, ...(await automaticSettings(client, hotelId)) };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  return c.json(body, body.ok ? 200 : 409);
});

/* ── The timer ──────────────────────────────────────────────────────
   Asked once a minute by guest messaging's sweep (its jobs.ts, which the
   server starts): no timer of its own.

   WHEN: the business date's audit time - the first time it comes after the
   day's "Night audit opens at" (16:00 to begin): 23:30 is that evening,
   03:00 the next morning - and not before the switch was put on, so a day
   already behind is a person's to catch up.
   ONCE: one night_audit_auto_tries row per hotel and business date, its
   primary key the lock. A stop is final for the day: a person runs it.
   NEVER BESIDE A PERSON: their Run holds the audit's lock; the timer only
   tries it, and comes back next minute. */
export async function autoAuditHotel(hotelId: string, runAs: string): Promise<string> {
  return withSession(runAs, async (client, session) => {
    const { rows: [w] } = await client.query<{ day: string; due: boolean }>(
      `select to_char(app.business_date(h.id), 'YYYY-MM-DD') as day,
              m.at <= now() and m.at >= h.night_audit_auto_since as due
         from hotels h
        cross join lateral (select ((app.business_date(h.id)
                   + case when h.night_audit_auto_at >= h.night_audit_opens_at then 0 else 1 end)
                   + h.night_audit_auto_at) at time zone h.timezone as at) m
        where h.id = $1 and h.night_audit_auto`, [hotelId]);
    if (!w?.due) return "not due";
    const { rows: [tried] } = await client.query(
      "select 1 from night_audit_auto_tries where hotel_id = $1 and business_date = $2::date", [hotelId, w.day]);
    if (tried) return "tried";
    const { rows: [lock] } = await client.query<{ got: boolean }>(
      "select pg_try_advisory_xact_lock(hashtext('night_audit:' || $1::text)) as got", [hotelId]);
    if (!lock!.got) return "busy";

    await client.query("savepoint night_audit_timer");
    let result: Record<string, unknown>;
    try {
      result = await closeDay(client, session, hotelId, w.day, "", true);
    } catch (error) {
      result = { ok: false, reason: error instanceof Error ? error.message : "The audit failed." };
    }
    if (!result["ok"]) await client.query("rollback to savepoint night_audit_timer");
    else await client.query("release savepoint night_audit_timer");
    await client.query(
      `insert into night_audit_auto_tries (hotel_id, business_date, outcome, reason)
       values ($1, $2::date, $3, $4)`,
      [hotelId, w.day, result["ok"] ? "completed" : "stopped",
       result["ok"] ? null : String(result["reason"] ?? "The audit stopped.").slice(0, 2000)]);
    return result["ok"] ? "completed" : "stopped";
  });
}

export async function runAutomaticAudits(): Promise<void> {
  const due = await withUser("", async (client) => (await client.query<{ hotel_id: string; run_as: string }>(
    /* A hidden hotel (285) is never closed by itself. */
    `select hotel_id::text, run_as::text from app.night_audit_auto_hotels()
      where app.hotel_is_open(hotel_id)`)).rows);
  for (const h of due) {
    try {
      await autoAuditHotel(h.hotel_id, h.run_as);
    } catch (error) {
      console.error("[night-audit] the automatic audit failed for hotel", h.hotel_id,
        error instanceof Error ? error.message : error);
    }
  }
}

/** The bell: today's automatic audit stopped, and why - for whoever may
    run the audit (notifications.ts). Null when it did not stop. */
export async function automaticAuditStopped(
  client: Client, hotelId: string,
): Promise<{ day: string; iso: string; reason: string; at: Date } | null> {
  const { rows: [t] } = await client.query<{ day: string; iso: string; reason: string; at: Date }>(
    `select to_char(t.business_date, 'FMDD Mon') as day, t.business_date::text as iso, t.reason, t.tried_at as at
       from night_audit_auto_tries t
      where t.hotel_id = $1 and t.business_date = app.business_date($1) and t.outcome = 'stopped'`,
    [hotelId]);
  return t ?? null;
}

/** The Night audit page (V-3): what the last audit did, when it ran by itself -
    what a person sees on the green card after their own run. Null once a person
    has run one since: theirs is the last then. The restaurant's day and the
    drawers are on the printed Night audit report. */
export async function lastAutomaticRun(client: Client, hotelId: string) {
  const { rows: [n] } = await client.query<{
    day: string; at: Date; rooms: number | null; revenue: string | null; no_shows: number | null; timer: boolean;
  }>(
    `select n.business_date::text as day, n.completed_at as at, n.rooms_posted as rooms,
            n.revenue_posted::text as revenue, n.no_shows,
            coalesce(n.run_by = app.night_audit_account(n.hotel_id), false) as timer
       from night_audit_runs n
      where n.hotel_id = $1 and n.status = 'completed'
      order by n.business_date desc limit 1`, [hotelId]);
  if (!n?.timer) return null;
  const { rows: acts } = await client.query<AutomaticAct>(
    `select a.act, a.reservation_id::text as "reservationId", coalesce(app.stay_room(a.reservation_id), '-') as room,
            g.full_name as guest, a.detail
       from night_audit_automatic a
       join reservations r on r.id = a.reservation_id
       join guests g on g.id = r.guest_id
      where a.hotel_id = $1 and a.business_date = $2::date
      order by a.done_at, room`, [hotelId, n.day]);
  return {
    businessDate: n.day, completedAt: n.at.toISOString(), roomsPosted: n.rooms,
    revenuePosted: n.revenue === null ? null : Number(n.revenue), noShows: n.no_shows,
    automatic: acts, leftForTheDesk: await leftForTheDesk(client, hotelId, n.day),
  };
}

/** Arrivals that never came, left as they are because money is held (RES-20). */
export async function leftForTheDesk(client: Client, hotelId: string, day: string): Promise<string[]> {
  const { rows } = await client.query<{ line: string }>(
    `select r.reference || ' · ' || g.full_name || ' · money held on the booking or its group: left for the desk' as line
       from reservations r join guests g on g.id = r.guest_id
      where r.hotel_id = $1 and r.status = 'confirmed' and r.check_in <= $2::date
        and app.money_held(r.id)
      order by r.check_in, r.reference`, [hotelId, day]);
  return rows.map((r) => r.line);
}
