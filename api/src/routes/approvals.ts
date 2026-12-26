import { Hono } from "hono";
import type { PoolClient as Client } from "pg";
import { withSession } from "../auth.ts";
import { performPosRequest, rejectPosRequest } from "../modules/pos/index.ts";
import { performStayRequest, rejectStayRequest } from "../modules/front-desk/index.ts";
import { performBillDiscount, rejectBillDiscount } from "../modules/finance/index.ts";
import { ROLE_NAMES } from "../modules/equipment/index.ts";

/* ══════════════════════════════════════════════════════════════════
   APPROVALS

   One queue, whatever is waiting in it. A purchase, a cash expense and
   a stock adjustment are three requirements describing the same act —
   somebody asks, somebody else decides, and both can see it afterwards.

   ⚠ THIS FILE EXISTS BECAUSE THE ENGINE WOULD OTHERWISE BE UNREACHABLE.
   The most common defect recorded in this project is a thing built and
   never wired to a screen: the admin endpoints, the group list, the
   group panel, `outboxAvailable()`. A database function with no route
   is the same fault one level down. The routes come with the table.

   THE DATABASE IS THE AUTHORITY, NOT THIS FILE. Nobody-approves-their-
   own and a-decision-is-final are enforced in `app.decide_approval`,
   so they hold for anything that ever reaches this data — a script, a
   later endpoint, a bulk import. What is here is Rule 6: the refusal a
   person reads, in the same words, before they press the button.
   ══════════════════════════════════════════════════════════════════ */

export const approvals = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = $1",
    [code.toUpperCase()],
  );
  return rows[0]?.id ?? null;
}

/** The caller's own staff id and their role at this property. Both are
    needed: the id to refuse self-approval with a sentence rather than a
    database error, the role to know whether this queue is theirs. */
async function meAt(
  client: Client, hotelId: string,
): Promise<{ staffId: string; role: string | null; isOwner: boolean }> {
  const { rows } = await client.query<{
    id: string; role: string | null; is_group_admin: boolean;
  }>(
    `select s.id::text,
            (select sh.role from staff_hotels sh
              where sh.staff_id = s.id and sh.hotel_id = $1) as role,
            s.is_group_admin
       from staff s where s.id = app.current_user_id()`,
    [hotelId],
  );
  const r = rows[0];
  return {
    staffId: r?.id ?? "",
    /* A group admin has authority everywhere without needing a row per
       property. Reported as 'owner' so the queue reads the same for
       them as the rule that named it. */
    role: r?.is_group_admin ? "owner" : (r?.role ?? null),
    isOwner: r?.is_group_admin ?? false,
  };
}

/** May this person decide a request frozen with these roles? The first
    approver, any backup the rule named (095, S14 — the owner, an
    administrator or the GM when the Inventory Manager is away), or the
    group owner. Nobody-approves-their-own is checked separately, and in
    the database. */
function decides(
  me: { role: string | null; isOwner: boolean },
  approverRole: string, alsoDecidedBy: readonly string[],
): boolean {
  if (me.isOwner) return true;
  if (me.role === null) return false;
  return me.role === approverRole || alsoDecidedBy.includes(me.role);
}

/* ── The queue ─────────────────────────────────────────────────────
   Everything waiting, and what has been decided lately. BOTH, because
   the owner's answer was that the GM and the Owner stay in the loop —
   a queue that empties the instant somebody decides tells the person
   who asked nothing at all.
   ═══════════════════════════════════════════════════════════════════ */
approvals.get("/:code/approvals", async (c) => {
  const status = c.req.query("status") ?? "pending";

  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const me = await meAt(client, hotelId);

    const { rows } = await client.query<{
      id: string; kind: string; subject_table: string; subject_id: string;
      reason: string; amount: string | null; status: string;
      approver_role: string; also_decided_by: string[]; requested_at: string;
      requested_by: string; requested_by_name: string | null;
      decided_by_name: string | null;
      requested_by_colleague: string | null; decided_by_colleague: string | null;
      decided_at: string | null; decision_note: string | null; detail: string | null;
    }>(
      `select a.id::text, a.kind, a.subject_table, a.subject_id::text,
              a.reason, a.amount::text, a.status, a.approver_role,
              a.also_decided_by, a.requested_at::text,
              a.requested_by::text,
              rq.full_name as requested_by_name,
              dc.full_name as decided_by_name,
              app.colleague_name(a.requested_by, a.hotel_id) as requested_by_colleague,
              app.colleague_name(a.decided_by, a.hotel_id) as decided_by_colleague,
              a.decided_at::text, a.decision_note,
              coalesce(pr.summary, sr.summary) as detail
         from approvals a
         /* A waiter's request to the GM: what exactly (D27-363). */
         left join pos_requests pr on a.subject_table = 'pos_requests' and pr.id = a.subject_id
         /* The front desk's, after check-in (D27-397). */
         left join stay_requests sr on a.subject_table = 'stay_requests' and sr.id = a.subject_id
         /* ⚠ LEFT, NOT INNER (16 September). The staff table is row-secured: most
            roles read only their own row (027). An inner join therefore
            HID every request somebody else raised - the Inventory Manager,
            the one person the equipment queue is for, saw it empty, and
            so did an administrator. A waiting request is never hidden;
            where the name is not visible it is null, and the screen shows
            a dash. The owner then answered (16 September, migration 096):
            the people who may decide see who asked - see "names" below. */
         left join staff rq on rq.id = a.requested_by
         left join staff dc on dc.id = a.decided_by
        where a.hotel_id = $1
          and ($2 = 'all' or a.status = $2)
        order by a.status = 'pending' desc, a.requested_at desc
        limit 200`,
      [hotelId, status],
    );

    /* NAMES — the owner's answer, 16 September: the person who approves
       sees who asked, and the person who asked sees who decided. Anybody
       else sees what the staff table already lets them see (a GM sees
       everyone; most roles, nobody but themselves). `colleague_name` only
       ever answers for someone rostered at this property (096). */
    const named = (r: (typeof rows)[number]) => {
      const involved =
        decides(me, r.approver_role, r.also_decided_by) || r.requested_by === me.staffId;
      return {
        requestedBy: r.requested_by_name ?? (involved ? r.requested_by_colleague : null),
        decidedBy: r.decided_by_name ?? (involved ? r.decided_by_colleague : null),
      };
    };

    return {
      me: { staffId: me.staffId, role: me.role },
      rows: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        subject: { table: r.subject_table, id: r.subject_id },
        reason: r.reason,
        /* What a waiter's request is, in a line (D27-363); null on any other kind. */
        detail: r.detail,
        /* Money stays a string all the way to the wire. A JS number
           cannot hold every numeric(12,2) without loss, and this is
           exactly the column where that matters. Null is a real answer:
           a stock adjustment has no amount, and a dash is honest where
           a zero would be a claim. */
        amount: r.amount,
        status: r.status,
        approverRole: r.approver_role,
        alsoDecidedBy: r.also_decided_by,
        requestedBy: named(r).requestedBy,
        requestedAt: r.requested_at,
        decidedBy: named(r).decidedBy,
        decidedAt: r.decided_at,
        decisionNote: r.decision_note,
        /* ⚠ RULE 6: THE BUTTON AND THE SERVER MUST AGREE. This is the
           same test `app.decide_approval` applies, computed here so the
           screen can disable the control AND say why — rather than
           offering it and answering with a database error.

           Both exist deliberately. This one is a courtesy; the one in
           the database is the guarantee. */
        /* The requester test was missing until 16 September: the
           person who asked was offered Approve, and the server then
           refused it — exactly the disagreement this rule forbids. */
        mayDecide:
          r.status === "pending" &&
          me.staffId !== "" &&
          r.requested_by !== me.staffId &&
          decides(me, r.approver_role, r.also_decided_by),
        blockedBecause:
          r.status !== "pending"
            ? `Already ${r.status}.`
            : r.requested_by === me.staffId
              ? "You asked for this one, so you cannot be the person who approves it."
              : !decides(me, r.approver_role, r.also_decided_by)
              ? `This one is for ${ROLE_NAMES[r.approver_role] ?? r.approver_role} to decide.`
              : undefined,
      })),
    };
  });

  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

/* ── Deciding ──────────────────────────────────────────────────────── */
approvals.post("/:code/approvals/:id/:decision", async (c) => {
  const decision = c.req.param("decision");
  if (!["approved", "rejected", "clarify"].includes(decision)) {
    return c.json(refuse("A request is approved, rejected, or sent back."), 409);
  }

  type Body = { note?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const note = input.note?.trim();

  /* Said HERE as well as in the database, and worded for a person.
     Rejecting somebody's purchase with no explanation leaves them
     unable to act — they do not know whether to buy it elsewhere,
     buy it cheaper, or not buy it. */
  if (decision !== "approved" && !note) {
    return c.json(
      refuse(
        decision === "rejected"
          ? "Say why this is refused. The person who asked has to know what to do next."
          : "Say what you need clarified.",
      ),
      409,
    );
  }

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const me = await meAt(client, hotelId);

    const { rows } = await client.query<{
      status: string; approver_role: string; also_decided_by: string[];
      requested_by: string; kind: string; subject_table: string; subject_id: string;
    }>(
      `select status, approver_role, also_decided_by, requested_by::text, kind, subject_table, subject_id::text
         from approvals where id = $1 and hotel_id = $2`,
      [c.req.param("id"), hotelId],
    );
    const row = rows[0];
    if (!row) return refuse("No such request.");

    if (row.status !== "pending") {
      return refuse(
        `That was already ${row.status}. To change it, raise a new request - ` +
        `the first decision stays on the record.`,
      );
    }
    if (row.requested_by === me.staffId) {
      return refuse(
        "You asked for this one, so you cannot be the person who approves it.",
      );
    }
    if (!decides(me, row.approver_role, row.also_decided_by)) {
      return refuse(`This one is for ${ROLE_NAMES[row.approver_role] ?? row.approver_role} to decide.`);
    }

    /* A waiter's request (D27-363): approving DOES it, as the approver,
       with the till's own checks - asked before the approval is marked,
       so a refusal leaves both waiting and says why. */
    if (row.kind === "pos_request" && row.subject_table === "pos_requests") {
      if (decision === "approved") {
        const done = await performPosRequest(client, session, hotelId, row.subject_id);
        if (!done.ok) return done;
      } else {
        await rejectPosRequest(client, session, row.subject_id, note!);
      }
    }
    /* The front desk's request after check-in (D27-397), the same way. */
    if (row.kind === "stay_request" && row.subject_table === "stay_requests") {
      if (decision === "approved") {
        const done = await performStayRequest(client, session, hotelId, row.subject_id);
        if (!done.ok) return done;
      } else {
        await rejectStayRequest(client, session, row.subject_id, note!);
      }
    }
    /* The desk's discount above the hotel's cap (release 42, FIN-2), the same way. */
    if (row.kind === "stay_request" && row.subject_table === "bill_discounts") {
      if (decision === "approved") {
        const done = await performBillDiscount(client, session, hotelId, row.subject_id);
        if (!done.ok) return done;
      } else {
        await rejectBillDiscount(client, session, row.subject_id, note!);
      }
    }

    await client.query(
      "select app.decide_approval($1::uuid, $2::text, $3::uuid, $4::text)",
      [c.req.param("id"), decision, me.staffId, note ?? null],
    );
    return { ok: true as const, status: decision };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

/* ── The rules ─────────────────────────────────────────────────────
   Who decides what, per property. A settings screen rather than a
   migration — which is the whole reason the rule is a row.
   ═══════════════════════════════════════════════════════════════════ */
approvals.get("/:code/approval-rules", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;

    const { rows } = await client.query<{
      kind: string; approver_role: string; over_amount: string | null;
      is_active: boolean; also_decided_by: string[];
    }>(
      `select kind, approver_role, over_amount::text, is_active, also_decided_by
         from approval_rules where hotel_id = $1
        order by kind, over_amount nulls first`,
      [hotelId],
    );

    return {
      rules: rows.map((r) => ({
        kind: r.kind,
        approverRole: r.approver_role,
        alsoDecidedBy: r.also_decided_by,
        /* Null is "always, whatever the amount" — NOT zero. Zero would
           read as "anything above nothing", which is the same rule said
           confusingly, and the screen shows a dash for it. */
        overAmount: r.over_amount,
        isActive: r.is_active,
      })),
    };
  });

  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

approvals.put("/:code/approval-rules/:kind", async (c) => {
  type Body = { approverRole?: string; overAmount?: number | null };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const role = input.approverRole?.trim();

  if (!role) return c.json(refuse("Which role decides this?"), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const me = await meAt(client, hotelId);

    /* ⚠ ONLY THE OWNER CHANGES WHO APPROVES. A GM who can move their
       own purchases out of the owner's queue has removed the control
       the requirement asked for, without anybody noticing — and the
       audit row would say only that a rule changed. */
    if (!me.isOwner) {
      return refuse("Only the owner can change who approves what.");
    }

    const amount =
      input.overAmount === null || input.overAmount === undefined
        ? null
        : Number(input.overAmount);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      return refuse("A threshold is an amount, or nothing at all.");
    }

    await client.query(
      `insert into approval_rules
         (hotel_id, kind, approver_role, over_amount, set_by)
       values ($1,$2,$3,$4::numeric,$5)
       on conflict (hotel_id, kind, approver_role) do update
          set over_amount = excluded.over_amount,
              is_active = true,
              set_by = excluded.set_by,
              set_at = now()`,
      [hotelId, c.req.param("kind"), role, amount, me.staffId],
    );

    return { ok: true as const };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});
