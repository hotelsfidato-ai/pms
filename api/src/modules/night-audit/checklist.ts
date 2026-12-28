import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { businessDateFor } from "../../businessDate.ts";
import { blockersFor, earlyAudit, earlyRefusal, POSTS_TONIGHT } from "./nightAudit.ts";
import { automaticSettings, lastAutomaticRun } from "./automatic.ts";
import { drawersOfDay } from "../finance/index.ts";
import { can, type Role } from "../../permissions.ts";

/* Split out of api/src/routes/billing.ts on 15 September in the
   service-folder move (docs/SERVICE-FOLDERS-PLAN.md). Service: night audit.
   What the audit would check before a day closes. The endpoint is
   unchanged; `hotelIdFor` is a copy of billing's, and `blockersFor` is
   the night audit's own, beside it. */

export const checklist = new Hono<{ Variables: { subject: string } }>();

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active",
    [code],
  );
  return rows[0]?.id ?? null;
}

/* ── Night audit — the pre-flight checklist ──────────────────────── */

checklist.get("/:code/night-audit", async (c) => {
  const asOnParam = c.req.query("asOn");

  const body = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const bd = await businessDateFor(client, hotelId);
    const asOn = asOnParam ?? bd;

    const { rows } = await client.query<{
      outstanding: string; due_out: string; owing: string;
      to_post: string; dirty: string; reversals: string;
    }>(
      `with live as (
         /* The bill a line is ON (the owner's D27-226): a guest owes their own
            bills, not the nights their group's master carries for them. */
         select fp.*, f.reservation_id as bill_stay
           from folio_postings fp
           join folios f on f.id = fp.folio_id
          where fp.hotel_id = $1
            and fp.reverses_id is null
            and not exists (
              select 1 from folio_postings rev where rev.reverses_id = fp.id
            )
       )
       select
         (select count(*) from reservations r
           where r.hotel_id = $1 and r.status = 'confirmed'
             and r.check_in = $2::date)::text                          as outstanding,
         (select count(*) from reservations r
           where r.hotel_id = $1 and r.status = 'checked_in'
             and r.check_out = $2::date)::text                         as due_out,
         (select count(*) from reservations r
           where r.hotel_id = $1 and r.status = 'checked_in'
             and (select coalesce(sum(amount + tax_amount), 0) from live
                   where bill_stay = r.id) > 0.5)::text                as owing,
         /* What the run posts (QA NA-5). A stay due out today is left out:
            the run is refused until it has left (blockersFor), so its room
            is never charged tonight. */
         (select count(*) from reservations r
           where ${POSTS_TONIGHT} and not r.is_complimentary
             and r.check_out <> $2::date)::text                      as to_post,
         (select count(*) from rooms rm
           where rm.hotel_id = $1 and rm.housekeeping_status = 'dirty')::text as dirty,
         (select count(*) from folio_postings fp
           where fp.hotel_id = $1 and fp.reverses_id is not null
             and fp.business_date = $2::date)::text                    as reversals`,
      [hotelId, asOn],
    );

    const r = rows[0]!;
    const next = new Date(`${asOn}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);

    /* ONE definition of whether the day may close, shared with
       POST /night-audit/run. Rule 6 works only if the disabled button
       and the server's refusal are the same answer. */
    /* With the due-out steps switched on (D22D-8) a guest still due out is
       the run's to answer first; one it cannot answer, it refuses with. */
    const automatic = await automaticSettings(client, hotelId);
    const dueOutSteps = automatic.extend || automatic.checkOut;
    const blockers = (await blockersFor(client, hotelId, asOn))
      .filter((b) => !(dueOutSteps && b.id === "departures"));
    /* The 16 hours (D27-389), as they stand for THIS person: not a blocker -
       the owner, an Admin and the GM may go on with a reason - but for anyone
       else the button is refused with its sentence, as the run would be. */
    const early = await earlyAudit(client, hotelId, asOn, session);
    const stopped = early?.may === "refused" ? earlyRefusal(early) : null;
    /* `blockers` joined on 17 September, when the unused
       GET /night-audit/can-run was removed (D17-42): this answer was already
       the one the screen and POST /run share, so it is the one kept. */
    const canRun = {
      allowed: blockers.length === 0 && !stopped,
      ...(blockers.length || stopped
        ? { reason: [...blockers.map((b) => b.reason), ...(stopped ? [stopped] : [])].join(" ") }
        : {}),
      blockers,
    };

    const { rows: last } = await client.query<{ d: string; at: Date | null; today: string }>(
      `select to_char(max(business_date), 'DD Mon YYYY') as d, max(completed_at) as at,
              (select to_char((now() at time zone h.timezone)::date, 'YYYY-MM-DD')
                 from hotels h where h.id = $1) as today
         from night_audit_runs
        where hotel_id = $1 and status = 'completed'`,
      [hotelId],
    );
    const lastRun = last[0]?.d ?? null;

    const n = (v: string) => Number(v);

    return {
      businessDate: asOn,
      /* The hotel's automatic steps (D22D-8): all off, nothing changes. */
      automatic,
      /* What the last audit did, when it ran by itself (V-3). */
      lastAutomatic: await lastAutomaticRun(client, hotelId),
      nextBusinessDate: next.toISOString().slice(0, 10),
      checks: [
        {
          id: "arrivals",
          label: "Arrivals still outstanding",
          detail: automatic.unarrived === "cancel"
            ? `An arrival left unchecked at roll-over is cancelled: ${automatic.cancelReason}. A charge posts only if the booking's terms say so.`
            : "An arrival left unchecked at roll-over becomes a no-show. A retention posts against it only if the booking has cancellation terms.",
          state: n(r.outstanding) ? "attention" : "ok",
          count: n(r.outstanding),
          link: `/h/${c.req.param("code")}/arrivals`,
        },
        {
          id: "departures",
          label: "Departures not yet checked out",
          detail: dueOutSteps
            ? [automatic.checkOut && "A guest whose bill is paid is checked out by the audit.", automatic.extend && "A guest still in is kept on one more night at the stay's rate."].filter(Boolean).join(" ") + " Any it cannot answer stops the audit, named."
            : "A room still showing due out holds its inventory into tomorrow.",
          state: n(r.due_out) ? "attention" : "ok",
          count: n(r.due_out),
          link: `/h/${c.req.param("code")}/in-house/due-out`,
        },
        {
          id: "balances",
          label: "In-house folios carrying a balance",
          detail: "These roll forward. Nothing is wrong with that - it is worth seeing before it happens.",
          state: n(r.owing) ? "attention" : "ok",
          count: n(r.owing),
          link: `/h/${c.req.param("code")}/folios`,
        },
        {
          id: "room-charges",
          label: "Room charges to post",
          detail: "One night's tariff and tax for each room the run will charge. A stay charged for tonight already (the first night is charged at check-in), a day-use stay and a complimentary room are not counted.",
          state: "ok",
          count: n(r.to_post),
        },
        {
          id: "housekeeping",
          label: "Rooms still marked dirty",
          detail: "Not a blocker. A room left dirty overnight is a room the morning shift inherits.",
          state: n(r.dirty) ? "attention" : "ok",
          count: n(r.dirty),
          link: `/h/${c.req.param("code")}/housekeeping`,
        },
        {
          id: "reversals",
          label: "Postings reversed today",
          detail: "Every reversal is somebody correcting something. Worth reading before the day closes.",
          state: n(r.reversals) ? "attention" : "ok",
          count: n(r.reversals),
          link: "/admin/audit-log",   // ADM-4: there is no /h/:code/admin/audit-log
        },
      ],
      /* Was hard-coded `allowed: false` with the reason "the business
         date is fixed in this stage, so the roll-over has nowhere to
         go". That condition was written down when the limitation was
         added, and CP11 met it — the date now comes from
         night_audit_runs. Both now come from the audit itself, so the
         button and the server cannot disagree about whether a day can
         close. */
      canRun,
      lastRun,
      /* For the window before Run (D27-389): the hotel's own today, when the
         last audit finished, and the 16 hours for this person, or null. */
      calendarDate: last[0]?.today ?? null,
      lastCompletedAt: last[0]?.at ? last[0].at.toISOString() : null,
      early,
      /* The Cash section (the owner, 4 December): every front-desk drawer of
         the day closing, read only. The till's is its own day end's - never
         added to this. */
      /* Q3 (the owner, 4 December): only for a role that reads payments -
         the figures are not sent to anybody else, not merely hidden. */
      ...(await readsPayments(client, hotelId, session)
        ? { cash: await drawersOfDay(client, hotelId, asOn) } : {}),
    };
  });

  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

/** The role here reads payments: a group administrator counts as the owner, as the bell reads it. */
async function readsPayments(client: Client, hotelId: string, session: { staffId: string; isGroupAdmin: boolean }) {
  const role: Role | null = session.isGroupAdmin ? "owner"
    : ((await client.query<{ role: Role }>(
        "select role from staff_hotels where staff_id = $1 and hotel_id = $2",
        [session.staffId, hotelId])).rows[0]?.role ?? null);
  return role !== null && can(role, "view", "payment");
}
