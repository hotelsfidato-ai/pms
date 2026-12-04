import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { businessDateFor } from "../../businessDate.ts";
import {
  categoryProblem, sourceProblem, movementInput, photoMissing, photoRequired, storePhoto,
  putExpensePhoto, serveExpensePhoto,
} from "./expenses.ts";

/* Split out of api/src/routes/operations.ts on 15 September in the
   service-folder move (docs/SERVICE-FOLDERS-PLAN.md). Service: finance.
   The front desk's cash drawer: open, movements, count, close. The
   endpoints are unchanged; `hotelIdFor`, `Outcome` and `refuse` are copies
   of the front desk's. */

export const cashier = new Hono<{ Variables: { subject: string } }>();

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active",
    [code],
  );
  return rows[0]?.id ?? null;
}

/** Rule 6's shape, all the way down. Refused is a result, not an error. */
type Outcome<T = unknown> =
  | { ok: true; data?: T }
  /* `needs` names WHAT WOULD SATISFY the refusal, for the refusals that
     have an answer. A screen can then open the right dialog instead of
     matching on the prose — which is a string somebody will reword one
     day, at which point the way through silently disappears. Most
     refusals have no `needs`: "the room is occupied" is not a form to
     fill in. */
  | { ok: false; reason: string; needs?: "late-reason" | "early-reason" };

const refuse = (
  reason: string, needs?: "late-reason" | "early-reason",
): Outcome => (needs ? { ok: false, reason, needs } : { ok: false, reason });


/* ══════════════════════════════════════════════════════════════════
   THE FRONT DESK SHIFT

   Open with a float, take receipts, count the drawer, hand over.
   The POS day end's shape, deliberately — a front office that
   reasons about its cash differently from its restaurant is one
   where the two get compared and nobody can.

   THE DRAWER OPENS BY ITSELF (the owner's D27-200, D27-201): the first
   cash a person takes after the night audit, or the first money they
   record in or out, opens their drawer - on the float a close handed to
   them by name, and ₹0 for anyone else. A FLOAT IS CARRIED ONCE:
   cashier_float_claims (165) says which drawer took which close's float,
   its primary key refuses a second, and openings and handovers at one
   hotel take turns so neither misses the other.
   ══════════════════════════════════════════════════════════════════ */

/* A PAID-OUT WAITS FOR A YES (the owner's D27-239, D27-242): an expense is
   raised in the approvals inbox and counts in the drawer only once the GM
   or the owner says yes (app.cash_expense_counts, 189). Its latest
   decision, for the screen. */
const EXPENSE_DECISION = (column: "status" | "decision_note") => `(
  select a.${column} from approvals a
   where a.subject_table = 'cashier_movements' and a.subject_id = m.id
   order by a.requested_at desc limit 1)`;
/** Paid-outs on this drawer still waiting for a yes: they explain that
    much of a shortage until they are decided. */
const WAITING = `
  select coalesce(sum(m.amount), 0)::text as waiting
    from cashier_movements m
   where m.shift_id = $1 and m.kind = 'expense'
     and ${EXPENSE_DECISION("status")} in ('pending', 'clarify')`;

/** One opening or handover at a time per hotel, to the end of the transaction. */
const drawerTurn = (client: Client, hotelId: string) =>
  client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`cash-drawer:${hotelId}`]);

/** Marks every float waiting for this drawer's holder as taken up by it. */
const claimFloats = (client: Client, hotelId: string, shiftId: string) =>
  client.query(
    `insert into cashier_float_claims (closed_shift_id, taken_by_shift_id)
     select cs.id, $2::uuid
       from cashier_shifts cs
      where cs.hotel_id = $1
        and cs.handed_to = (select staff_id from cashier_shifts where id = $2::uuid)
        and cs.closed_at is not null and cs.kept_cash > 0
        and not exists (select 1 from cashier_float_claims c where c.closed_shift_id = cs.id)`,
    [hotelId, shiftId]);

/** The GM or the owner (a group administrator, or owner, GM or Admin here):
    who may count and close another person's drawer (the owner, 4 December). */
const managesHotel = async (client: Client, hotelId: string) =>
  (await client.query<{ yes: boolean }>("select app.manages_hotel($1) as yes", [hotelId])).rows[0]!.yes;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The open drawer a count, a close or a read is about: the caller's own, or,
 * with `shiftId`, another person's - for the GM or the owner only (the
 * owner's decision of 4 December, after Viman Nagar's drawer left open
 * overnight stopped the night audit). A string is the refusal; null, no
 * drawer open.
 */
async function drawerFor(
  client: Client, hotelId: string, staffId: string, shiftId?: unknown,
): Promise<{ id: string; staffId: string; holder: string | null; counted: string | null; mine: boolean } | string | null> {
  if (shiftId !== undefined && shiftId !== null && (typeof shiftId !== "string" || !UUID.test(shiftId))) {
    return "No such drawer.";
  }
  const { rows: [d] } = await client.query<{ id: string; staff_id: string; holder: string | null; counted: string | null }>(
    `select cs.id::text, cs.staff_id::text, coalesce(s.full_name, hp.full_name) as holder,
            cs.counted_cash::text as counted
       from cashier_shifts cs
       left join staff s on s.id = cs.staff_id
       left join app.hotel_people($1) hp on hp.id = cs.staff_id
      where cs.hotel_id = $1 and cs.closed_at is null
        and case when $3::uuid is null then cs.staff_id = $2 else cs.id = $3::uuid end`,
    [hotelId, staffId, shiftId ?? null]);
  if (!d) return null;
  const mine = d.staff_id === staffId;
  if (!mine && !(await managesHotel(client, hotelId))) {
    return "Only the GM or the owner counts and closes another person's drawer.";
  }
  return { id: d.id, staffId: d.staff_id, holder: d.holder, counted: d.counted, mine };
}

/**
 * Opens the caller's drawer if they hold none, on the float waiting for them
 * (app.cashier_float_waiting; ₹0 when nothing was handed to them).
 *
 * A WRITE: call it after every refusal (MEMORY 243). The shift's `opened_at`
 * is this transaction's own time, so the payment that opened it is counted
 * in it (app.cashier_expected_cash asks created_at >= opened_at).
 *
 * NOT refused while somebody else's drawer is open (the owner, 4 December):
 * only the open BY HAND is. This runs inside taking a payment, and a guest's
 * money is never turned away because a colleague left a drawer open.
 */
export async function openOwnDrawer(
  client: Client, hotelId: string, businessDate: string,
): Promise<void> {
  const open = `select 1 from cashier_shifts
                 where hotel_id = $1 and staff_id = app.current_user_id() and closed_at is null`;
  if ((await client.query(open, [hotelId])).rows.length) return;
  await drawerTurn(client, hotelId);
  const { rows: made } = await client.query<{ id: string }>(
    `insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, opened_by)
     select $1, app.current_user_id(), $2::date,
            app.cashier_float_waiting($1, app.current_user_id()), app.current_user_id()
      where not exists (${open})
     returning id::text`,
    [hotelId, businessDate]);
  if (made[0]) await claimFloats(client, hotelId, made[0].id);
}

cashier.get("/:code/cashier-shift", async (c) => {
  /* `?shift=<id>`: another person's open drawer, for the GM or the owner to
     count and close for them (the owner, 4 December). */
  const asked = c.req.query("shift");
  let forbidden = "";
  const body = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;

    const businessDate = await businessDateFor(client, hotelId);

    const held = await drawerFor(client, hotelId, session.staffId, asked);
    if (typeof held === "string") { forbidden = held; return null; }

    const { rows: open } = await client.query<{
      id: string; opening: string; opened_at: string; counted: string | null;
      variance_reason: string | null;
    }>(
      `select id::text, opening_cash::text as opening,
              app.hotel_clock(hotel_id, opened_at, 'HH24:MI') as opened_at,
              counted_cash::text as counted, variance_reason
         from cashier_shifts
        where id = $1::uuid`,
      [held?.id ?? null],
    );

    /* The other people's drawers still open here, for the GM or the owner,
       each with the way to close it for them (the owner, 4 December). */
    const others = !asked && await managesHotel(client, hotelId)
      ? (await client.query<{ id: string; name: string | null; opened_at: string }>(
          `select cs.id::text, coalesce(s.full_name, hp.full_name) as name,
                  app.hotel_clock(cs.hotel_id, cs.opened_at, 'DD Mon, HH24:MI') as opened_at
             from cashier_shifts cs
             left join staff s on s.id = cs.staff_id
             left join app.hotel_people($1) hp on hp.id = cs.staff_id
            where cs.hotel_id = $1 and cs.closed_at is null and cs.staff_id <> $2
            order by cs.opened_at`,
          [hotelId, session.staffId])).rows.map((o) => ({ id: o.id, name: o.name, openedAt: o.opened_at }))
      : [];

    /* Another person's drawer that is not open (any more): nothing to show. */
    if (asked && !open[0]) {
      return { businessDate, photoRequired: false, shift: null, colleagues: [], previous: null, others };
    }

    /* No open drawer is a real state, not an error: the shift has not
       started. The screen offers to open one, and shows the last close
       so somebody taking over knows what they were handed. */
    if (!open[0]) {
      const { rows: last } = await client.query<{
        closed_at: string; counted: string; kept: string | null; handed_to: string | null;
      }>(
        /* The colleague's name through app.hotel_people (149): `staff` shows
           a clerk only their own row, so it read "handed to nobody". */
        `select app.hotel_clock(cs.hotel_id, cs.closed_at, 'DD Mon, HH24:MI') as closed_at,
                cs.counted_cash::text as counted, cs.kept_cash::text as kept,
                coalesce(s.full_name, hp.full_name) as handed_to
           from cashier_shifts cs
           left join staff s on s.id = cs.handed_to
           left join app.hotel_people($1) hp on hp.id = cs.handed_to
          where cs.hotel_id = $1 and cs.staff_id = $2
            and cs.closed_at is not null
          order by cs.closed_at desc limit 1`,
        [hotelId, session.staffId]);
      const { rows: float } = await client.query<{ waiting: string }>(
        `select app.cashier_float_waiting($1, $2)::text as waiting`,
        [hotelId, session.staffId]);
      return {
        businessDate,
        photoRequired: await photoRequired(client, hotelId),
        shift: null,
        /* What the drawer opens on when this person first takes cash: the
           float handed to them by name, 0 for anyone else (D27-201). */
        waiting: Number(float[0]!.waiting),
        colleagues: [],
        previous: last[0]
          ? { closedAt: last[0].closed_at, counted: Number(last[0].counted),
              /* What goes is on record with what came (D27-202): the float
                 kept, for whom, and so the rest to deposit. Null on a close
                 from before the float was recorded. */
              kept: last[0].kept === null ? null : Number(last[0].kept),
              handedTo: last[0].handed_to }
          : null,
        others,
      };
    }

    const shiftId = open[0].id;

    const { rows: receipts } = await client.query<{
      method: string; n: number; amount: string;
    }>(
      /* A cash refund given from this drawer (D27-315 B) is here as money
         out: negative, under the way it went back. */
      `select coalesce(p.method, rf.method, 'unrecorded') as method,
              /* With the round-off a cash room bill was taken to the
                 rupee with (D27-317): what is in the drawer. */
              count(*)::int as n,
              /* ...and a cash refund handed over to the rupee (D27-337 (d)). */
              (-sum(fp.amount) + coalesce(sum(p.round_off), 0) - coalesce(sum(rf.round_off), 0))::text as amount
         from folio_postings fp
         left join payments p on p.posting_id = fp.id
         left join refunds rf on rf.posting_id = fp.id
         join cashier_shifts cs on cs.id = $1
        where fp.hotel_id = cs.hotel_id
          and fp.category in ('payment', 'refund')
          and fp.posted_by = cs.staff_id
          and fp.created_at >= cs.opened_at
          and fp.reverses_id is null
          and not exists (
            select 1 from folio_postings rev where rev.reverses_id = fp.id)
        group by coalesce(p.method, rf.method, 'unrecorded')
        order by 1`,
      [shiftId],
    );

    const { rows: movements } = await client.query<{
      id: string; kind: string; amount: string; reason: string;
      recorded_by: string; at: string; approval: string | null; approval_note: string | null;
      category: string | null; photo: boolean; source: string | null;
    }>(
      `select m.id::text, m.kind, m.amount::text, m.reason, m.category, m.source,
              exists (select 1 from attachments a where a.subject_table = 'cashier_movements'
                         and a.subject_id = m.id) as photo,
              s.full_name as recorded_by, app.hotel_clock(m.hotel_id, m.recorded_at, 'HH24:MI') as at,
              ${EXPENSE_DECISION("status")} as approval,
              ${EXPENSE_DECISION("decision_note")} as approval_note
         from cashier_movements m join staff s on s.id = m.recorded_by
        where m.shift_id = $1 order by m.recorded_at`,
      [shiftId],
    );
    const { rows: [waiting] } = await client.query<{ waiting: string }>(WAITING, [shiftId]);

    const { rows: denoms } = await client.query<{ value: string; count: number }>(
      `select value::text, count from cashier_denominations
        where shift_id = $1 order by value desc`, [shiftId]);

    const { rows: expected } = await client.query<{ amount: string }>(
      `select app.cashier_expected_cash($1)::text as amount`, [shiftId]);

    /* WHAT COMES IS WHAT GOES (the owner, D27-202): the floats this drawer
       took up, and from whose close. */
    const { rows: received } = await client.query<{ amount: string; from_name: string | null; at: string }>(
      `select cs.kept_cash::text as amount, coalesce(s.full_name, hp.full_name) as from_name,
              app.hotel_clock(cs.hotel_id, cs.closed_at, 'DD Mon, HH24:MI') as at
         from cashier_float_claims c
         join cashier_shifts cs on cs.id = c.closed_shift_id
         left join staff s on s.id = cs.staff_id
         left join app.hotel_people($2) hp on hp.id = cs.staff_id
        where c.taken_by_shift_id = $1
        order by cs.closed_at`,
      [shiftId, hotelId]);

    /* From app.hotel_people (149, the owner's D27-97): read from `staff` and
       `staff_hotels` it was nobody for anyone who does not run the hotel -
       row security shows each person only their own roster line. */
    const { rows: mates } = await client.query<{ id: string; name: string }>(
      `select id::text, full_name as name
         from app.hotel_people($1)
        where is_active and id <> $2
        order by full_name`,
      /* Never the drawer's own holder - for a drawer closed for them too. */
      [hotelId, held!.staffId]);

    const counted = open[0].counted;
    const exp = Number(expected[0]!.amount);

    return {
      businessDate,
      /* The hotel's switch (290): an expense needs its bill's photo. */
      photoRequired: await photoRequired(client, hotelId),
      shift: {
        id: shiftId,
        openedAt: open[0].opened_at,
        opening: Number(open[0].opening),
        received: received.map((r) => ({ amount: Number(r.amount), from: r.from_name, closedAt: r.at })),
        receipts: receipts.map((r) => ({
          method: r.method, count: r.n, amount: Number(r.amount),
        })),
        movements: movements.map((m) => ({
          id: m.id, kind: m.kind, amount: Number(m.amount),
          reason: m.reason, recordedBy: m.recorded_by, at: m.at,
          /* A paid-out's yes (D27-242): pending, clarify, approved,
             rejected; null where nobody was asked. */
          approval: m.approval, approvalNote: m.approval_note,
          /* The petty cash book (D27-370): null on one from before it. */
          category: m.category, photo: m.photo,
          /* Who gave a Cash in (290): null on one from before it. */
          source: m.source,
        })),
        /* Paid-outs waiting for a yes: not in Expected yet. */
        waiting: Number(waiting!.waiting),
        expected: exp,
        counted: counted === null ? null : Number(counted),
        variance: counted === null ? null : Number(counted) - exp,
        varianceReason: open[0].variance_reason,
        denominations: denoms.map((d) => ({
          value: Number(d.value), count: d.count,
        })),
      },
      /* Who the drawer can be handed to. Nobody is a real answer — the
         last close of the night hands over to no one. */
      colleagues: mates,
      previous: null,
      /* Whose drawer this is, when it is not the reader's own (4 December). */
      holder: held!.mine ? null : held!.holder,
      others,
    };
  });

  if (forbidden) return c.json({ error: forbidden }, 403);
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

cashier.post("/:code/cashier-shift/open", async (c) => {
  const input = await c.req.json<{ opening?: number }>()
    .catch(() => ({}) as { opening?: number });
  /* COUNTED, NEVER ASSUMED (D27-190): a blank float was saved as ₹0, a
     figure nobody counted. Zero is an answer only when somebody gives it. */
  const opening = input.opening;
  if (typeof opening !== "number" || !Number.isFinite(opening) || opening < 0) {
    return c.json(refuse(
      "Count the opening float first - enter 0 if the drawer is empty."), 409);
  }

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const businessDate = await businessDateFor(client, hotelId);

    /* A float counted in by hand - how a desk's first float gets in. What
       was handed to this person by name is what they are counting, so it is
       taken up here and never carried again; the count is the opening. */
    await drawerTurn(client, hotelId);
    /* NOT WHILE ANOTHER PERSON'S DRAWER IS OPEN (the owner, 4 December).
       Viman Nagar: a drawer opened by a payment at 18:03 was left open; at
       07:33 the night man counted the same notes into a drawer of his own,
       then handed them back into the open one, which then expected twice
       what it held. The cash is handed over by that person's close, or a
       manager closes it for them. Only the open by hand is refused: taking a
       payment never is (openOwnDrawer). */
    const { rows: [held] } = await client.query<{ name: string | null; since: string; mine: boolean }>(
      `select coalesce(s.full_name, hp.full_name) as name,
              app.hotel_clock(cs.hotel_id, cs.opened_at, 'HH24:MI') as since,
              cs.staff_id = $2 as mine
         from cashier_shifts cs
         left join staff s on s.id = cs.staff_id
         left join app.hotel_people($1) hp on hp.id = cs.staff_id
        where cs.hotel_id = $1 and cs.closed_at is null
        order by cs.staff_id = $2 desc, cs.opened_at
        limit 1`,
      [hotelId, session.staffId]);
    if (held?.mine) return refuse("You already have a drawer open. Close it first.");
    if (held) {
      const who = held.name ?? "Somebody";
      return refuse(
        `${who}'s drawer is still open (since ${held.since}). ${who} counts it and hands the cash `
        + "over to you; or a manager closes it for them.");
    }
    try {
      const { rows: made } = await client.query<{ id: string }>(
        `insert into cashier_shifts (hotel_id, staff_id, business_date,
                                     opening_cash, opened_by)
         values ($1,$2,$3::date,$4,$2)
         returning id::text`,
        [hotelId, session.staffId, businessDate, opening.toFixed(2)]);
      await claimFloats(client, hotelId, made[0]!.id);
      return { ok: true as const };
    } catch (error) {
      const e = error as { code?: string } | undefined;
      if (e?.code === "23505") {
        /* One open drawer per person. Two means neither can be reconciled. */
        return refuse("You already have a drawer open. Close it first.");
      }
      throw error;
    }
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

cashier.post("/:code/cashier-shift/movements", async (c) => {
  type Body = { kind: string; amount: number; reason: string; category: string; source: string };
  /* JSON, or a form with the photo of the bill or slip in it (290). */
  const { input, photo, problem } = await movementInput<Body>(c);
  if (problem) return c.json(refuse(problem), 409);

  const KINDS = ["expense", "top_up", "withdrawal"];
  if (!input.kind || !KINDS.includes(input.kind)) {
    return c.json(refuse("Money out, money in, or to the safe?"), 409);
  }
  if (!Number.isFinite(Number(input.amount)) || Number(input.amount) <= 0) {
    return c.json(refuse("How much?"), 409);
  }
  const reason = input.reason?.trim();
  if (!reason) {
    return c.json(refuse(
      "What was it for? This is the line somebody asks about."), 409);
  }
  /* The petty cash book's category (D27-370): one of five, on a paid-out. */
  const noCategory = categoryProblem(input.kind, input.category);
  if (noCategory) return c.json(refuse(noCategory), 409);
  /* Money in says who gave it (the owner, 3 December). */
  const noSource = sourceProblem(input.kind, input.source);
  if (noSource) return c.json(refuse(noSource), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* The hotel's switch: an expense comes with its bill's photo (290). */
    const noPhoto = await photoMissing(client, hotelId, input.kind!, photo);
    if (noPhoto) return refuse(noPhoto);

    /* Money in or out is cash in hand: it opens the drawer as a payment
       does (D27-200). Every refusal is above this. */
    await openOwnDrawer(client, hotelId, await businessDateFor(client, hotelId));
    const { rows: shift } = await client.query<{ id: string }>(
      `select id::text from cashier_shifts
        where hotel_id = $1 and staff_id = $2 and closed_at is null`,
      [hotelId, session.staffId]);
    if (!shift[0]) return refuse("You have no drawer open.");

    const { rows: made } = await client.query<{ id: string }>(
      `insert into cashier_movements (hotel_id, shift_id, kind, amount,
                                      reason, recorded_by, category, source)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       returning id::text`,
      [hotelId, shift[0].id, input.kind, Number(input.amount).toFixed(2),
       reason, session.staffId, input.kind === "expense" ? input.category : null,
       input.kind === "top_up" ? input.source : null]);
    if (photo) await storePhoto(client, hotelId, "cashier_movements", made[0]!.id, photo, session.staffId);
    /* A paid-out waits for the GM's or the owner's yes (D27-242). */
    if (input.kind === "expense") {
      await client.query(
        `select app.request_approval($1::uuid, 'cash_expense', 'cashier_movements',
                $2::uuid, $3, $4, $5::uuid)`,
        [hotelId, made[0]!.id, `Front desk drawer: ${reason}`,
         Number(input.amount).toFixed(2), session.staffId]);
    }
    /* Its id, for the photo of the bill that may follow (D27-370). */
    return { ok: true as const, id: made[0]!.id };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

/* A paid-out's photo of its bill (D27-370), when recorded or afterwards. */
cashier.post("/:code/cashier-shift/movements/:id/photo", (c) => putExpensePhoto(c, "cashier_movements"));
cashier.get("/:code/cashier-shift/movements/:id/photo", (c) => serveExpensePhoto(c, "cashier_movements"));

cashier.post("/:code/cashier-shift/count", async (c) => {
  /* `shiftId`: another person's drawer, counted by the GM or the owner (4 December). */
  type Body = { denominations?: { value: number; count: number }[]; shiftId?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  /* A COUNT IS NOTES IN A DRAWER (QA FI-10): "₹500 × −3" was dropped on the
     way and saved as nothing counted, and the close then said short by the
     lot. Refused whole, before anything is replaced. */
  if ((input.denominations ?? []).some((d) =>
    !Number.isFinite(d.value) || d.value <= 0 || !Number.isInteger(d.count) || d.count < 0)) {
    return c.json(refuse("A count is a whole number of notes or coins - zero or more."), 409);
  }

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;

    const held = await drawerFor(client, hotelId, session.staffId, input.shiftId);
    if (typeof held === "string") return refuse(held);
    if (!held) return refuse(input.shiftId ? "That drawer is not open any more." : "You have no drawer open.");
    const id = held.id;

    /* Replaced wholesale. A count is one act — somebody empties the drawer
       and counts it — and merging a new count into an old one leaves
       denominations nobody typed this time. */
    await client.query(
      `delete from cashier_denominations where shift_id = $1`, [id]);
    for (const d of input.denominations ?? []) {
      if (!Number.isFinite(d.value) || d.value <= 0) continue;
      if (!Number.isInteger(d.count) || d.count <= 0) continue;
      await client.query(
        `insert into cashier_denominations (shift_id, value, count)
         values ($1,$2,$3)`, [id, d.value, d.count]);
    }

    const { rows: total } = await client.query<{ total: string }>(
      `select coalesce(sum(value * count),0)::text as total
         from cashier_denominations where shift_id = $1`, [id]);
    await client.query(
      `update cashier_shifts set counted_cash = $1 where id = $2`,
      [total[0]!.total, id]);

    return { ok: true as const, counted: Number(total[0]!.total) };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

cashier.post("/:code/cashier-shift/close", async (c) => {
  /* `shiftId` and `closeReason`: the GM or the owner closing another person's
     drawer for them, and why (the owner, 4 December). */
  type Body = {
    varianceReason?: string; handOverTo?: string | null; keptCash?: unknown;
    shiftId?: string; closeReason?: string;
  };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;

    const held = await drawerFor(client, hotelId, session.staffId, input.shiftId);
    if (typeof held === "string") return refuse(held);
    if (!held) return refuse(input.shiftId ? "That drawer is not open any more." : "You have no drawer open.");
    /* A WRITTEN REASON, ALWAYS, for a drawer closed for somebody else. */
    const closeReason = held.mine ? null : (typeof input.closeReason === "string" ? input.closeReason.trim() : "");
    if (closeReason === "") {
      return refuse(`Say why you are closing ${held.holder ?? "this person"}'s drawer for them - it is kept with the drawer.`);
    }
    if (held.counted === null) return refuse("Count the drawer first.");

    const { rows: expected } = await client.query<{ amount: string }>(
      `select app.cashier_expected_cash($1)::text as amount`, [held.id]);
    const variance = Number(held.counted) - Number(expected[0]!.amount);
    /* Paid-outs waiting for a yes explain that much of a shortage
       (D27-242): a reason is asked only for the rest. */
    const { rows: [waits] } = await client.query<{ waiting: string }>(WAITING, [held.id]);
    const unexplained = variance + Number(waits!.waiting);

    /* A difference is RECORDED, not refused. The money is already whatever
       it is, and a desk that cannot hand over is worse than a difference
       written down — the same rule the POS close uses. */
    if (Math.abs(unexplained) >= 0.01 && !input.varianceReason?.trim()) {
      return refuse(
        `The drawer is ${unexplained > 0 ? "over" : "short"} by `
        + `${Math.abs(unexplained).toFixed(2)}`
        + (Number(waits!.waiting) > 0 ? ", beyond the paid-outs waiting for a yes" : "")
        + ". Say why, and it closes.");
    }

    /* THE FLOAT KEPT (D27-191, D27-202): typed at every close, 0 up to the
       count, never assumed; the rest of the count is cash to deposit. To
       hand the whole drawer over, the whole count is typed. */
    const counted = Number(held.counted);
    const kept = input.keptCash;
    if (typeof kept !== "number" || !Number.isFinite(kept) || kept < 0 || kept > counted) {
      return refuse(
        `Say what float is kept for the next shift - from 0 to the ${counted.toFixed(2)} counted.`);
    }
    /* A KEPT FLOAT NAMES THE NEXT PERSON (the owner's D27-201): it waits for
       them, and their drawer opens on it. Kept with nobody named it would be
       nobody's. ₹0 kept needs no name. */
    if (kept > 0 && !input.handOverTo) {
      return refuse(
        "Say who takes the float: a float kept needs the next person's name, and it "
        + "waits for them. Keep 0 to deposit it all.");
    }

    /* Handovers and openings take turns, so the float below is either seen
       by the next person's opening or added to the drawer they hold. */
    if (kept > 0) await drawerTurn(client, hotelId);

    /* NOT INTO A DRAWER LEFT OPEN FROM AN EARLIER DAY (the owner, 4 December,
       Q1): the float would be added to a drawer whose holder has gone home -
       Viman Nagar's ₹2,000 counted twice. A same-day overlap still takes it,
       below. */
    if (kept > 0) {
      const { rows: [stale] } = await client.query<{ name: string | null; day: string }>(
        `select coalesce(s.full_name, hp.full_name) as name, to_char(t.business_date, 'FMDD Mon') as day
           from cashier_shifts t
           join cashier_shifts me on me.id = $3::uuid
           left join staff s on s.id = t.staff_id
           left join app.hotel_people($1) hp on hp.id = t.staff_id
          where t.hotel_id = $1 and t.staff_id = $2::uuid and t.closed_at is null
            and t.business_date < me.business_date`,
        [hotelId, input.handOverTo, held.id]);
      if (stale) {
        const who = stale.name ?? "Their";
        return refuse(
          `${who}'s drawer is still open from ${stale.day}. Have it closed first (${stale.name ?? "them"}, `
          + "or a manager with Close for them), then hand over.");
      }
    }

    await client.query(
      `update cashier_shifts
          set variance_reason = $1, handed_to = $2, closed_by = $3,
              closed_at = now(), kept_cash = $5, closed_for_reason = $6
        where id = $4`,
      [input.varianceReason?.trim() || null, input.handOverTo || null,
       session.staffId, held.id, kept.toFixed(2), closeReason]);

    /* THE NEXT PERSON IS ALREADY OPEN (a shift overlap): the float goes into
       the drawer they hold, and is taken up here so it is never carried
       again (D27-201). Otherwise it waits for their next opening. */
    if (kept > 0) {
      const { rows: theirs } = await client.query<{ id: string }>(
        `update cashier_shifts set opening_cash = opening_cash + $3
          where hotel_id = $1 and staff_id = $2::uuid and closed_at is null
         returning id::text`,
        [hotelId, input.handOverTo, kept.toFixed(2)]);
      if (theirs[0]) {
        await client.query(
          `insert into cashier_float_claims (closed_shift_id, taken_by_shift_id)
           values ($1::uuid, $2::uuid)`, [held.id, theirs[0].id]);
      }
    }

    return { ok: true as const, variance, toDeposit: counted - kept };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

/* ══════════════════════════════════════════════════════════════════
   THE DESK'S CASH, DRAWER BY DRAWER (the owner, 4 December)

   For the Night audit's Cash section: every front-desk drawer of the day
   being closed - and any drawer still open from before it, which is what
   stops the audit. Read only. Expected is app.cashier_expected_cash, the
   one definition; the lines before it say what it is made of, by the same
   rules (227's text: a reversed receipt is no money, a cash refund is
   out, a paid-out counts once approved). The till is not here: it is
   counted at its own day end, and the two are never added together.
   ══════════════════════════════════════════════════════════════════ */
export interface DayDrawer {
  id: string;
  /** Whose drawer it is: My shift tells the reader's own from the others'. */
  staffId: string;
  person: string | null;
  openedAt: string;
  closedAt: string | null;
  opening: number;
  /** Whose closes the opening float came from (cashier_float_claims); empty
      when it was counted in by hand or opened at ₹0. */
  floatFrom: string[];
  cashTaken: number;
  cashRefunded: number;
  /** Cash in (top-ups). */
  moneyIn: number;
  /** Approved paid-outs and cash to the safe. */
  moneyOut: number;
  expected: number;
  /** Null until counted: a dash, never a zero. */
  counted: number | null;
  difference: number | null;
  varianceReason: string | null;
  /** Null while open, and on a close from before the float was recorded. */
  kept: number | null;
  handedTo: string | null;
  /** Set only when somebody else closed it for its holder (293). */
  closedBy: string | null;
  closedForReason: string | null;
  /** Still open after its holder's shift ended (294): the end, HH:MI, hotel
      time. Null when closed, still within the shift, or no shift is set. */
  shiftEnded: string | null;
}

/** An open drawer `cs` whose holder's shift has ended (294): the end, HH:MI
    on the hotel's clock; null otherwise. Read against now() - no job. */
export const SHIFT_ENDED = `(select app.hotel_clock(cs.hotel_id, t.e, 'HH24:MI')
    from app.drawer_shift_end(cs.id) as t(e) where cs.closed_at is null and t.e <= now())`;

export async function drawersOfDay(client: Client, hotelId: string, day: string): Promise<DayDrawer[]> {
  const { rows } = await client.query<{
    id: string; staff_id: string; person: string | null; opened_at: string; closed_at: string | null; opening: string;
    float_from: string[]; taken: string; refunded: string; money_in: string; money_out: string;
    expected: string; counted: string | null; variance_reason: string | null; kept: string | null;
    handed_to: string | null; closed_by: string | null; closed_for_reason: string | null;
    shift_ended: string | null;
  }>(
    /* Names through app.hotel_people (149): `staff` shows a clerk only their
       own row; and `staff` for a group administrator, who is on no roster. */
    `with name as (select id, full_name from staff union select id, full_name from app.hotel_people($1))
     select cs.id::text, cs.staff_id::text,
            (select full_name from name where id = cs.staff_id) as person,
            app.hotel_clock(cs.hotel_id, cs.opened_at, 'DD Mon, HH24:MI') as opened_at,
            case when cs.closed_at is not null
                 then app.hotel_clock(cs.hotel_id, cs.closed_at, 'DD Mon, HH24:MI') end as closed_at,
            cs.opening_cash::text as opening,
            array(select coalesce((select full_name from name where id = f.staff_id), '-')
                    from cashier_float_claims c join cashier_shifts f on f.id = c.closed_shift_id
                   where c.taken_by_shift_id = cs.id order by f.closed_at) as float_from,
            coalesce((select sum(-fp.amount + p.round_off)
                        from folio_postings fp join payments p on p.posting_id = fp.id
                       where fp.hotel_id = cs.hotel_id and fp.category = 'payment' and p.method = 'cash'
                         and fp.posted_by = cs.staff_id
                         and fp.created_at >= cs.opened_at and fp.created_at < coalesce(cs.closed_at, now())
                         and fp.reverses_id is null
                         and not exists (select 1 from folio_postings rev where rev.reverses_id = fp.id)), 0)::text as taken,
            coalesce((select sum(fp.amount + rf.round_off)
                        from folio_postings fp join refunds rf on rf.posting_id = fp.id
                       where fp.hotel_id = cs.hotel_id and fp.category = 'refund' and rf.method = 'cash'
                         and fp.posted_by = cs.staff_id
                         and fp.created_at >= cs.opened_at and fp.created_at < coalesce(cs.closed_at, now())
                         and not exists (select 1 from folio_postings rev where rev.reverses_id = fp.id)), 0)::text as refunded,
            coalesce((select sum(m.amount) from cashier_movements m
                       where m.shift_id = cs.id and m.kind = 'top_up'), 0)::text as money_in,
            coalesce((select sum(m.amount) from cashier_movements m
                       where m.shift_id = cs.id
                         and (m.kind = 'withdrawal'
                              or (m.kind = 'expense' and app.cash_expense_counts('cashier_movements', m.id)))), 0)::text as money_out,
            app.cashier_expected_cash(cs.id)::text as expected,
            cs.counted_cash::text as counted, cs.variance_reason, cs.kept_cash::text as kept,
            (select full_name from name where id = cs.handed_to) as handed_to,
            case when cs.closed_by <> cs.staff_id
                 then coalesce((select full_name from name where id = cs.closed_by), '-') end as closed_by,
            cs.closed_for_reason,
            ${SHIFT_ENDED} as shift_ended
       from cashier_shifts cs
      where cs.hotel_id = $1
        and (cs.business_date = $2::date or (cs.closed_at is null and cs.business_date < $2::date))
      order by cs.opened_at`,
    [hotelId, day]);
  const n = (x: string | null) => (x === null ? null : Number(x));
  return rows.map((r) => ({
    id: r.id, staffId: r.staff_id, person: r.person, openedAt: r.opened_at, closedAt: r.closed_at,
    opening: Number(r.opening), floatFrom: r.float_from,
    cashTaken: Number(r.taken), cashRefunded: Number(r.refunded),
    moneyIn: Number(r.money_in), moneyOut: Number(r.money_out),
    expected: Number(r.expected), counted: n(r.counted),
    difference: r.counted === null ? null : Math.round((Number(r.counted) - Number(r.expected)) * 100) / 100,
    varianceReason: r.variance_reason, kept: n(r.kept), handedTo: r.handed_to,
    closedBy: r.closed_by, closedForReason: r.closed_for_reason, shiftEnded: r.shift_ended,
  }));
}

/**
 * Open drawers at this hotel in, or past, the last 30 minutes of their
 * holder's shift (the owner, 4 December), for the bell: the holder is
 * reminded to count, close and hand over; once the shift has ended, the GM
 * and the owner are told. Computed on read against now(), no job; only a
 * holder with a shift set (294) is here.
 */
export async function drawerShiftAlerts(client: Client, hotelId: string): Promise<{
  id: string; staffId: string; person: string | null; ends: string; ended: boolean; from: Date;
}[]> {
  const { rows } = await client.query<{
    id: string; staff_id: string; person: string | null; ends: string; ended: boolean; from: Date;
  }>(
    `select cs.id::text, cs.staff_id::text, coalesce(s.full_name, hp.full_name) as person,
            app.hotel_clock(cs.hotel_id, t.e, 'HH24:MI') as ends, t.e <= now() as ended,
            t.e - interval '30 minutes' as "from"
       from cashier_shifts cs
       cross join lateral app.drawer_shift_end(cs.id) as t(e)
       left join staff s on s.id = cs.staff_id
       left join app.hotel_people($1) hp on hp.id = cs.staff_id
      where cs.hotel_id = $1 and cs.closed_at is null
        and t.e - interval '30 minutes' <= now()
      order by t.e`,
    [hotelId]);
  return rows.map((r) => ({
    id: r.id, staffId: r.staff_id, person: r.person, ends: r.ends, ended: r.ended, from: r.from,
  }));
}
