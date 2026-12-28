import { Hono } from "hono";
import { withSession } from "../auth.ts";
import type { Client } from "../db.ts";
import { businessDateFor } from "../businessDate.ts";
import { can, type Role } from "../permissions.ts";
import { teamsFor } from "../modules/guest-services/index.ts";
import { setupReminders, STEP_TITLES } from "../modules/admin/index.ts";
import { expiryAlerts } from "../modules/stores/index.ts";
import { FEEDBACK_ROLES, lowScore } from "../modules/reputation/index.ts";
import { allows, WRITE_RULES } from "../roleGate.ts";
import { drawerShiftAlerts } from "../modules/finance/index.ts";
import { automaticAuditStopped } from "../modules/night-audit/index.ts";
import { holdAlerts } from "../modules/reservations/index.ts";

/* Split out of billing.ts on 15 September in the service-folder move
   (docs/SERVICE-FOLDERS-PLAN.md). The core's: the bell reads arrivals,
   balances, refunds, blocked rooms and reversals, which belong to several
   services, and is owned by none. The endpoint is unchanged; `hotelIdFor`
   is a copy of billing's. */

export const notifications = new Hono<{ Variables: { subject: string } }>();

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active",
    [code],
  );
  return rows[0]?.id ?? null;
}


/* ── Notifications ───────────────────────────────────────────────
   Derived, never stored — so nothing here can go stale while the
   thing it describes changes. Check a guest in and the arrival notice
   disappears, because nothing keeps it alive.

   These began as hand-written prose citing a ₹45,000 settlement and a
   ₹1,24,500 night audit, neither of which existed anywhere in the
   ledger. Anyone comparing the bell against the Manager Report would
   have found two different hotels.
   ═══════════════════════════════════════════════════════════════ */

notifications.get("/:code/notifications", async (c) => {
  const asOnParam = c.req.query("asOn");
  const code = c.req.param("code");

  const body = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, code);
    if (!hotelId) return null;
    const bd = await businessDateFor(client, hotelId);
    const asOn = asOnParam ?? bd;

    /* THE BELL FOLLOWS THE READ RULES (D27-153): a guest's name only for a
       role holding `customer`, a balance only for one holding `invoice`.
       Everybody else still gets the alert, without those details. */
    const role: Role | null = session.isGroupAdmin ? "owner"
      : ((await client.query<{ role: Role }>(
          "select role from staff_hotels where staff_id = $1 and hotel_id = $2",
          [session.staffId, hotelId])).rows[0]?.role ?? null);
    const names = role !== null && can(role, "view", "customer");
    const sums = role !== null && can(role, "view", "invoice");

    const { rows } = await client.query<{
      kind: string; id: string; label: string; detail: string; amount: string | null;
    }>(
      /* ONE PASS OVER THE LINES (D27-387, the load test): this asked for a balance
         per booking ever made, and every open screen asks every 30 seconds, so it
         grew with the hotel's past: 0.8-1 s at three years. The arrivals need no
         balance, and the balances are summed once. The bill a line is ON (the
         owner's D27-226): a guest owes their own bills, not the nights their
         group's master carries for them.
         ponytail: still every line of the hotel, because a refund can be owed on
         any stay ever; a running balance on the bill is the next step if it shows. */
      `with totals as (
         select f.reservation_id as id, sum(fp.amount + fp.tax_amount) as balance
           from folio_postings fp
           join folios f on f.id = fp.folio_id
          where fp.hotel_id = $1
            and fp.reverses_id is null
            and not exists (
              select 1 from folio_postings rev where rev.reverses_id = fp.id
            )
          group by f.reservation_id
       )
       /* app.stay_room (086), not the HELD assignment: a refund is owed to
          somebody who has LEFT, and their room was released at check-out. */
       select 'arrival' as kind, r.id::text, g.full_name as label,
              coalesce(app.stay_room(r.id), '-') as detail, null::text as amount
         from reservations r
         join guests g on g.id = r.guest_id
        where r.hotel_id = $1 and r.status = 'confirmed'
          and r.check_in = $2::date and r.check_out > $2::date
       union all
       select 'owing', r.id::text, g.full_name, coalesce(app.stay_room(r.id), '-'), t.balance::text
         from reservations r
         join guests g on g.id = r.guest_id
         join totals t on t.id = r.id
        where r.hotel_id = $1 and r.status = 'checked_in' and r.check_out = $2::date
          and t.balance > 0.5
       union all
       select 'refund', r.id::text, g.full_name, coalesce(app.stay_room(r.id), '-'), t.balance::text
         from totals t
         join reservations r on r.id = t.id
         join guests g on g.id = r.guest_id
        where r.hotel_id = $1 and t.balance < -0.5
       union all
       select 'blocked', rm.id::text, rm.number, '', null
         from rooms rm
        where rm.hotel_id = $1
          and exists (select 1 from room_blocks bl
                       where bl.room_id = rm.id
                         and $2::date >= bl.from_date
                         and (bl.to_date is null or $2::date <= bl.to_date))
       union all
       select 'reversal', fp.id::text, fp.description, '', null
         from folio_postings fp
        where fp.hotel_id = $1 and fp.reverses_id is not null
          and fp.business_date = $2::date`,
      [hotelId, asOn],
    );

    const at = `${asOn}T09:00:00+05:30`;
    const money = (n: number) =>
      `₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

    const by = (kind: string) => rows.filter((r) => r.kind === kind);
    const out: Array<Record<string, unknown>> = [];

    const arrivals = by("arrival");
    if (arrivals.length) {
      out.push({
        id: "arrivals-outstanding", hotelId: code, category: "reservation",
        title: `${arrivals.length} arrival${arrivals.length === 1 ? "" : "s"} not yet checked in`,
        body: arrivals.slice(0, 3).map((a) => (names ? `${a.label} · room ${a.detail}` : `room ${a.detail}`)).join(", ")
          + (arrivals.length > 3 ? ` and ${arrivals.length - 3} more` : ""),
        isRead: false, at, link: `/h/${code}/arrivals`, actionRequired: true,
      });
    }

    for (const o of by("owing")) {
      out.push({
        id: `balance-${o.id}`, hotelId: code, category: "payment",
        title: sums ? `${money(Number(o.amount))} outstanding on room ${o.detail}` : `A balance is outstanding on room ${o.detail}`,
        body: `${names ? o.label : "The guest"} is due out today. Settle the folio before the room releases.`,
        isRead: false, at, link: `/h/${code}/folios`, actionRequired: true,
      });
    }

    for (const r of by("refund")) {
      out.push({
        id: `refund-${r.id}`, hotelId: code, category: "payment",
        title: `${sums ? `${money(Number(r.amount))} to refund` : "Money to refund"} - ${names ? r.label : `room ${r.detail}`}`,
        body: `Room ${r.detail} is paid beyond its charges. The hotel is holding money that is not its own.`,
        isRead: false, at, link: `/h/${code}/folios`, actionRequired: true,
      });
    }

    const blocked = by("blocked");
    if (blocked.length) {
      out.push({
        id: "rooms-out-of-service", hotelId: code, category: "system",
        title: `${blocked.length} room${blocked.length === 1 ? "" : "s"} out of service`,
        body: `Room ${blocked.map((b) => b.label).join(", ")}. Occupancy divides by the sellable house, not the physical one.`,
        isRead: false, at, link: `/h/${code}/housekeeping`, actionRequired: false,
      });
    }

    /* A guest's message to the desk (QA GP-5): it waited in Guest messages
       and nothing told the desk. Only for the roles that read guests'
       messages (D27-144). */
    if (names) {
      const { rows: [waiting] } = await client.query<{ n: number }>(
        `select count(*)::int as n from guest_requests
          where hotel_id = $1 and kind = 'desk' and status = 'open'`, [hotelId]);
      if (waiting!.n) {
        out.push({
          id: "guest-messages-waiting", hotelId: code, category: "customer",
          title: `${waiting!.n} guest message${waiting!.n === 1 ? "" : "s"} waiting`,
          body: "Written to the front desk from the guest's own page. Read it and mark it handled.",
          isRead: false, at, link: `/h/${code}/guest-messages`, actionRequired: true,
        });
      }
    }

    /* An in-stay request nobody has taken yet (D27-181): for the team that
       receives it, and for the desk, which sees every one. */
    const teams = teamsFor(role);
    if (teams.length) {
      const { rows: [open] } = await client.query<{ n: number }>(
        `select count(*)::int as n from work_orders
          where hotel_id = $1 and reservation_id is not null and status = 'open'
            and app.module_enabled($1, 'guest_requests')
            and (case when category in ('housekeeping', 'fnb') then category
                      else 'maintenance' end) = any($2::text[])`, [hotelId, teams]);
      if (open!.n) {
        out.push({
          id: "guest-requests-waiting", hotelId: code, category: "customer",
          title: `${open!.n} guest request${open!.n === 1 ? "" : "s"} waiting`,
          body: `Nobody has taken ${open!.n === 1 ? "it" : "them"} yet. Take one on Guest requests and mark it done.`,
          isRead: false, at, link: `/h/${code}/requests`, actionRequired: true,
        });
      }
    }

    /* THE AUTOMATIC NIGHT AUDIT STOPPED (D22D-8): for whoever may run the
       audit, until a person closes the day - the date has not moved. */
    if (role && allows(WRITE_RULES["POST /api/hotels/:code/night-audit/run"]!, role)) {
      const stopped = await automaticAuditStopped(client, hotelId);
      if (stopped) {
        out.push({
          id: `night-audit-stopped-${stopped.iso}`, hotelId: code, category: "system",
          title: `The automatic night audit did not close ${stopped.day}`,
          body: `${stopped.reason} Nothing was changed. Settle it, then run the night audit.`,
          isRead: false, at: stopped.at.toISOString(), link: `/h/${code}/night-audit`, actionRequired: true,
        });
      }
    }

    /* A guest's room-service order from their own page (D27-224): for
       whoever may ring the till, who accepts or declines it on the Terminal. */
    if (role && allows(WRITE_RULES["POST /api/hotels/:code/till/orders/batch"]!, role)) {
      const { rows: [food] } = await client.query<{ n: number }>(
        `select count(*)::int as n from guest_food_orders
          where hotel_id = $1 and status = 'waiting'`, [hotelId]);
      if (food!.n) {
        out.push({
          id: "guest-food-orders-waiting", hotelId: code, category: "customer",
          title: `${food!.n} room-service order${food!.n === 1 ? "" : "s"} waiting`,
          body: "From a guest's own page. Accept and send it, or decline it with a reason, on the Terminal.",
          isRead: false, at, link: `/h/${code}/till/terminal`, actionRequired: true,
        });
      }
    }

    /* THE MONTHLY CROCKERY COUNT (D27-242 Q11): for whoever may correct a
       count, each place holding crockery or cutlery that has not been counted
       for 30 business days or more - or ever. */
    if (role !== null && can(role, "edit", "stock")) {
      const { rows: due } = await client.query<{ place: string; last: string | null }>(
        `select l.name as place,
                (select to_char(max(c.business_date), 'FMDD Mon')
                   from stock_count_lines c join stock_items ci on ci.id = c.item_id
                  where c.location_id = l.id and ci.crockery) as last
           from locations l
          where l.hotel_id = $1 and l.is_active
            and exists (select 1 from stock_items i
                         where i.hotel_id = l.hotel_id and i.crockery
                           and app.stock_on_hand(i.id, l.id) > 0)
            and not exists (select 1 from stock_count_lines c join stock_items ci on ci.id = c.item_id
                             where c.location_id = l.id and ci.crockery
                               and c.business_date > $2::date - 30)
          order by l.name`, [hotelId, bd]);
      for (const d of due) {
        out.push({
          id: `crockery-count-${d.place}`, hotelId: code, category: "approval",
          title: `Crockery in ${d.place}: ${d.last ? `last counted ${d.last}` : "never counted"}`,
          body: "Crockery and cutlery is counted every month. On the Store, Count a store, then choose "
            + `${d.place}.`,
          isRead: false, at, link: `/h/${code}/stores`, actionRequired: true,
        });
      }

      /* EXPIRY (D27-383 item 11): what is past its use-by and still on a
         shelf, and what is within the hotel's warning - oldest first, from the
         Store's own reading. A new day, or a new count, is a new notice. */
      const { warnDays, today, alerts } = await expiryAlerts(client, hotelId);
      const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
        day: "numeric", month: "short", timeZone: "UTC" });
      const listed = (list: typeof alerts) => list.slice(0, 3)
        .map((a) => `${a.item} - ${a.store}: ${Math.round(a.quantity * 1000) / 1000} ${a.unit}, use by ${day(a.useBy)}`)
        .join("; ") + (list.length > 3 ? `; and ${list.length - 3} more` : "") + ".";
      for (const [expired, list] of [[true, alerts.filter((a) => a.expired)], [false, alerts.filter((a) => !a.expired)]] as const) {
        if (!list.length) continue;
        out.push({
          id: `stock-${expired ? "expired" : "expiring"}-${today}-${list.length}`, hotelId: code, category: "approval",
          title: expired
            ? `${list.length} deliver${list.length === 1 ? "y" : "ies"} past the use-by, still on the shelf`
            : `${list.length} deliver${list.length === 1 ? "y" : "ies"} to use within ${warnDays} day${warnDays === 1 ? "" : "s"}`,
          body: listed(list) + (expired ? " Take it off with Waste on the Store." : " Use these first."),
          isRead: false, at, link: `/h/${code}/stores?tile=${expired ? "expired" : "expiring"}`, actionRequired: true,
        });
      }
    }

    /* Wake-up calls (D27-241): due from fifteen minutes before until done,
       and a guest's ask waiting for the desk - for the desk only. */
    if (role !== null && ["owner", "admin", "gm", "hotel_manager", "front_desk"].includes(role)) {
      const { rows: [wake] } = await client.query<{ due: number; asked: number }>(
        `select count(*) filter (where status = 'set' and call_at <= now() + interval '15 minutes')::int as due,
                count(*) filter (where status = 'asked')::int as asked
           from wake_up_calls where hotel_id = $1 and app.module_enabled($1, 'wake_up_calls')`, [hotelId]);
      if (wake!.due) {
        out.push({
          id: "wake-up-calls-due", hotelId: code, category: "customer",
          title: `${wake!.due} wake-up call${wake!.due === 1 ? "" : "s"} due`,
          body: "Call the room, then mark it done on Wake-up calls.",
          isRead: false, at, link: `/h/${code}/wake-up-calls`, actionRequired: true,
        });
      }
      if (wake!.asked) {
        out.push({
          id: "wake-up-calls-asked", hotelId: code, category: "customer",
          title: `${wake!.asked} wake-up call${wake!.asked === 1 ? "" : "s"} asked for by guests`,
          body: "Confirm it on Wake-up calls, or cancel it with a reason.",
          isRead: false, at, link: `/h/${code}/wake-up-calls`, actionRequired: true,
        });
      }
    }

    /* A BOOKING ARRIVED (the owner, 2 December; lane A): made in the last 24
       hours by anybody else - the channel manager, the website, another desk,
       a group - for the desk, who may make one (the live stream's rule). One
       entry, named by the newest booking, so the next one makes it unread. */
    if (role !== null && can(role, "create", "reservation")) {
      const { rows: made } = await client.query<{
        id: string; reference: string; guest: string; dates: string; type: string;
        source: string; at: Date; total: number;
      }>(
        `select r.id::text, r.reference, g.full_name as guest,
                to_char(r.check_in, 'FMDD Mon') || ' - ' || to_char(r.check_out, 'FMDD Mon') as dates,
                rt.name as type, r.source, r.created_at as at, count(*) over ()::int as total
           from reservations r
           join guests g on g.id = r.guest_id
           join room_types rt on rt.id = r.room_type_id
          where r.hotel_id = $1 and r.created_at > now() - interval '24 hours'
            and r.status <> 'cancelled'
            and r.created_by is distinct from app.current_user_id()
          order by r.created_at desc, r.reference desc
          limit 3`, [hotelId]);
      const first = made[0];
      if (first) {
        const who = (m: typeof first) => (names ? m.guest : "A guest");
        out.push({
          id: `bookings-arrived-${first.id}`, hotelId: code, category: "reservation",
          title: first.total === 1
            ? `New booking · ${who(first)} · ${first.dates} · ${first.type}`
            : `${first.total} new bookings in the last 24 hours`,
          body: first.total === 1
            ? `${first.reference}, from ${first.source}.`
            : made.map((m) => `${who(m)} · ${m.dates}`).join(", ")
              + (first.total > 3 ? ` and ${first.total - 3} more` : ""),
          isRead: false, at: first.at.toISOString(),
          link: first.total === 1 ? `/h/${code}/reservations?res=${first.id}` : `/h/${code}/reservations`,
          actionRequired: false,
        });
      }
    }

    /* A LOW FEEDBACK SCORE (D27-383 item 10): 1 or 2, overall or any part,
       answered on a guest's page in the last seven days - for the GM, the
       owner and an administrator, who read Guest feedback. */
    if (role !== null && FEEDBACK_ROLES.includes(role)) {
      const { rows: low } = await client.query<{ id: string; overall: number; room: string }>(
        `select f.id::text, f.overall, coalesce(app.stay_room(f.reservation_id), '-') as room
           from guest_feedback f
          where f.hotel_id = $1 and f.answered_at > now() - interval '7 days' and ${lowScore("f.")}
          order by f.answered_at desc`, [hotelId]);
      for (const f of low) {
        out.push({
          id: `low-feedback-${f.id}`, hotelId: code, category: "customer",
          title: `A low feedback score: ${f.overall} of 5 overall - room ${f.room}`,
          body: "From the survey on the guest's own page after check-out. Read it on Guest feedback.",
          isRead: false, at, link: `/h/${code}/feedback`, actionRequired: true,
        });
      }
    }

    const reversals = by("reversal");
    if (reversals.length) {
      out.push({
        id: "reversals-today", hotelId: code, category: "approval",
        title: `${reversals.length} posting${reversals.length === 1 ? "" : "s"} reversed today`,
        body: "The ledger is append-only, so each reversal is its own line. Worth a look before the night audit.",
        isRead: false, at, link: "/admin/audit-log", actionRequired: false,   // ADM-4
      });
    }

    /* TABLES A GUEST ASKED FOR, WAITING FOR AN ANSWER (D27-221, D27-224): for
       the people who answer them - whoever may ring an order (roleGate
       TABLE_ANSWER) - at this hotel, among those who read the bell (a waiter
       has none and answers on the Table bookings screen). */
    if (role !== null && (can(role, "create", "payment") || role === "pos" || role === "bar")) {
      const { rows: [tables] } = await client.query<{ n: number }>(
        "select count(*)::int as n from table_bookings where hotel_id = $1 and status = 'requested'",
        [hotelId]);
      if (tables!.n) {
        out.push({
          id: "table-bookings-waiting", hotelId: code, category: "reservation",
          title: `${tables!.n} table booking${tables!.n === 1 ? "" : "s"} waiting`,
          body: "Hotel guests asked for a table from their own page. Confirm each one, or decline it with a reason.",
          isRead: false, at, link: `/h/${code}/table-bookings`, actionRequired: true,
        });
      }
    }

    /* APPROVALS WAITING (the owner's D27-363): every request this person may
       decide - a waiter's strike, discount, NC or void, a paid-out, a
       purchase, equipment - counted, with a link to the inbox. Until now
       nothing told the GM a request was there. Who decides each is the
       request's own (approver_role, also_decided_by); the requester's own
       are not theirs to decide. */
    if (role !== null) {
      const { rows: [waiting] } = await client.query<{ n: number }>(
        `select count(*)::int as n from approvals a
          where a.hotel_id = $1 and a.status = 'pending'
            and a.requested_by <> app.current_user_id()
            and (a.approver_role = $2 or $2 = any(a.also_decided_by) or app.is_group_admin())`,
        [hotelId, role]);
      if (waiting!.n) {
        out.push({
          id: "approvals-waiting", hotelId: code, category: "approval",
          title: `${waiting!.n} request${waiting!.n === 1 ? "" : "s"} waiting for your approval`,
          body: "A void, a discount, an NC, a paid-out or a purchase sent to you. Approve or reject each, with a reason.",
          isRead: false, at, link: `/h/${code}/approvals`, actionRequired: true,
        });
      }
    }

    /* HOLDS AND THEIR RELEASE (D22D-6, 347): only where the hotel has release
       dates on. Past it and still waiting, within a day of it, and released by
       the system in the last day. */
    const holds = await holdAlerts(client, hotelId);
    if (holds.past || holds.soon) {
      out.push({
        id: "holds-release", hotelId: code, category: "reservation",
        title: holds.past
          ? `${holds.past} Waiting booking${holds.past === 1 ? " is" : "s are"} past ${holds.past === 1 ? "its" : "their"} release`
          : `${holds.soon} Waiting booking${holds.soon === 1 ? "" : "s"} release${holds.soon === 1 ? "s" : ""} within a day`,
        body: holds.past && holds.soon
          ? `And ${holds.soon} more within a day. Confirm or cancel them on All bookings.`
          : "Confirm or cancel them on All bookings.",
        isRead: false, at, link: `/h/${code}/reservations`, actionRequired: true,
      });
    }
    if (holds.releasedAt) {
      out.push({
        id: `holds-released-${holds.released.join("-")}`, hotelId: code, category: "reservation",
        title: `Hold released: ${holds.released.slice(0, 3).join(", ")}${holds.released.length > 3 ? ` and ${holds.released.length - 3} more` : ""}`,
        body: "Not confirmed by its release time, so the system cancelled it, with no charge. Its room is free.",
        isRead: false, at: holds.releasedAt.toISOString(), link: `/h/${code}/reservations`, actionRequired: false,
      });
    }

    /* A DRAWER AND ITS HOLDER'S SHIFT (the owner, 4 December, after Viman
       Nagar's drawer left open overnight; 294): in the last 30 minutes of
       their shift the holder is reminded to count, close and hand over, and
       still after it while the drawer is open; once the shift has ended the
       GM and the owner (app.manages_hotel) are told, with the way to close
       it for them. Read against now() - no job. */
    const shiftDrawers = await drawerShiftAlerts(client, hotelId);
    const manages = shiftDrawers.some((d) => d.ended && d.staffId !== session.staffId)
      && (await client.query<{ yes: boolean }>("select app.manages_hotel($1) as yes", [hotelId])).rows[0]!.yes;
    for (const d of shiftDrawers) {
      if (d.staffId === session.staffId) {
        out.push({
          id: `drawer-shift-${d.id}`, hotelId: code, category: "payment",
          title: d.ended
            ? `Your shift ended at ${d.ends} and your drawer is still open`
            : `Your shift ends at ${d.ends}: count and close your drawer`,
          body: "Count the cash, close the drawer and hand the float over to the next person by name.",
          isRead: false, at: d.from.toISOString(), link: `/h/${code}/cashiering`, actionRequired: true,
        });
      } else if (d.ended && manages) {
        out.push({
          id: `drawer-left-open-${d.id}`, hotelId: code, category: "payment",
          title: `${d.person ?? "Somebody"}'s shift ended ${d.ends}, drawer still open`,
          body: "Ask them to count it and close it, or count it yourself and close it for them, with the reason.",
          isRead: false, at: d.from.toISOString(), link: `/h/${code}/cashiering?drawer=${d.id}`,
          actionRequired: true,
        });
      }
    }

    /* A HOTEL'S BANK DETAILS WERE SET, CHANGED OR REMOVED (the owner's
       D27-216): they print on every booking voucher, so the group owner is
       told - which hotel, who, when; never the account. For group
       administrators only, and for EVERY hotel whichever one is open: it is
       there to catch a change at a hotel the owner is not looking at. Read
       from the change record the table's own trigger keeps (migration 169),
       so a write through any door shows; the newest change at a hotel, for
       seven days. */
    if (session.isGroupAdmin) {
      const { rows: changed } = await client.query<{
        id: string; action: string; at: Date; code: string; name: string; who: string | null;
      }>(
        `select distinct on (a.hotel_id) a.id::text, a.action, a.at, h.code, h.name, s.full_name as who
           from audit_log a
           join hotels h on h.id = a.hotel_id
           left join staff s on s.id = a.actor
          where a.table_name = 'hotel_bank_details' and a.at > now() - interval '7 days'
            /* D27-296: a test hotel's are practice, kept apart. */
            and h.test_of is null
          order by a.hotel_id, a.at desc`);
      const DID: Record<string, string> = { INSERT: "set", UPDATE: "changed", DELETE: "removed" };
      for (const b of changed) {
        out.push({
          id: `bank-details-${b.id}`, hotelId: code, category: "system",
          title: `${b.name}: bank details ${DID[b.action] ?? "changed"}`,
          body: `By ${b.who ?? "somebody"}. They print on this hotel's booking vouchers. `
            + "Open Settings to see them, and ask if you did not expect this.",
          isRead: false, at: b.at.toISOString(),
          link: `/h/${b.code}/settings/taxes-and-billing`, actionRequired: true,
        });
      }
    }

    /* REPEATED FAILED SIGN-INS (audit 18 Dec, 352), for a day: the owner's and
       the Admins'. Whose the database decides (app.may_see_sign_ins: an Admin,
       the people at their hotel); never an address or what was typed. The
       newest try is in the id, so more of them make it unread again. */
    if (session.isGroupAdmin || role === "owner" || role === "admin") {
      const { rows: failed } = await client.query<{ account: boolean; name: string | null; tries: number; last_at: Date }>(
        "select account, name, tries, last_at from app.sign_in_alerts()");
      for (const f of failed) {
        out.push({
          id: `failed-sign-ins-${f.account ? "account" : "address"}-${f.last_at.getTime()}`, hotelId: code, category: "system",
          title: f.account ? `${f.tries} failed sign-ins for ${f.name ?? "one account"}`
            : `${f.tries} failed sign-ins from one internet address`,
          body: f.account
            ? "Within 15 minutes. Ask them if it was them. If not, set them a new password in People and look at their devices."
            : "Within 15 minutes, for emails or sign-ins that are nobody's here, or several people's. "
              + "If nobody at a desk was trying, tell whoever looks after the server.",
          isRead: false, at: f.last_at.toISOString(), link: "/settings/people/devices", actionRequired: true,
        });
      }
    }

    /* SET UP THIS HOTEL (the owner's D27-311): a step somebody asked to be
       reminded of, from its day on (the hotel's own date), until it is done or
       the choice is cleared - the hotel's owner, Admin and GM, `setting`. */
    if (role !== null && can(role, "view", "setting")) {
      for (const s of await setupReminders(client, hotelId)) {
        out.push({
          id: `setup-reminder-${s.id}`, hotelId: code, category: "system",
          title: `Setup: ${STEP_TITLES[s.id]}`, body: "You asked to be reminded today.",
          /* From the start of its day: at 09:00 a reminder read at 2 am said
             "in about 7 hours" (seen on screen, 13 October). */
          isRead: false, at: `${s.remindOn}T00:00:00+05:30`,
          link: `/h/${code}/setup?step=${s.id}`, actionRequired: true,
        });
      }
    }

    return out;
  });

  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});
