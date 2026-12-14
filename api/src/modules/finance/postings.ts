import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { resolveDate } from "../../businessDate.ts";
import { folioFor } from "../../folio.ts";
import { inr } from "../../reportRender.ts";
import { roomRateBeforeGst } from "./tax.ts";
import { overCashLimit, panFor } from "./cashLimit.ts";
import { openOwnDrawer } from "./cashier.ts";
import { FOLIO_SELECT, STANDING_INVOICE, folioBalance } from "./folios.ts";
import { RECIPIENT_COMPANY } from "./invoices.ts";
import { overCreditLimit, type OverLimit } from "./creditLimit.ts";
import { cardMachineFor } from "./cardMachines.ts";
import { POSTING_NIGHTS } from "../reports/index.ts";
/* A closed day's charge is put right by the night audit's one correction
   (D27-162), for a stay's Change rate. */
import { correctClosedCharge } from "../night-audit/index.ts";
import { can, type Role } from "../../permissions.ts";

/* Split out of api/src/routes/operations.ts on 15 September in the
   service-folder move (docs/SERVICE-FOLDERS-PLAN.md). Service: finance.
   Posting a charge, reversing one and taking a payment. The endpoints are
   unchanged; `hotelIdFor`, `Outcome` and `refuse` are copies of the front
   desk's, and `folioFor` comes from the core (../../folio.ts). */

export const postings = new Hono<{ Variables: { subject: string } }>();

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
  | { ok: false; reason: string; needs?: Needs };
type Needs = "late-reason" | "early-reason" | "pan" | "credit" | "credit-limit";

const PAYMENT_REVERSAL_WHO =
  "Reversing a payment is for the owner, an administrator, the general manager or the accountant. Ask one of them.";

const refuse = (reason: string, needs?: Needs): Outcome =>
  (needs ? { ok: false, reason, needs } : { ok: false, reason });


/* ══════════════════════════════════════════════════════════════════
   THE LEDGER

   Append-only, enforced by a trigger — `folio_postings_append_only`.
   A wrong charge is REVERSED with a second row; nothing is edited and
   nothing is deleted. That means `count(*)` goes UP when something is
   undone, which is the opposite of what most people expect and exactly
   what makes the ledger auditable.

   Every posting needs a folio. A reservation has one from check-in, so
   `folioFor` opens one on demand rather than failing on a stay that has
   not been billed yet — an empty folio is a normal state.
   ══════════════════════════════════════════════════════════════════ */

/** The interface's categories, and the schema's. */
const CATEGORY: Record<string, string> = {
  Room: "room", "Room posting": "room",
  Food: "food", Beverage: "beverage", Beverages: "beverage",
  Spa: "spa", Laundry: "laundry", Minibar: "minibar",
  Telephone: "telephone", Miscellaneous: "misc", Misc: "misc",
  Discount: "discount", Payment: "payment", Refund: "refund",
};


/* ── Post a charge ───────────────────────────────────────────────── */

/* ══════════════════════════════════════════════════════════════════
   THE DOOR A CHARGE REACHES A ROOM BILL THROUGH

   Exported from `api/src/modules/finance/index.ts`, written 18 September
   because the laundry and the spa both need D18-7 — "straight onto the
   room bill as its own charge line" — and there was nothing to call.
   Posting a charge existed only as the HTTP route below, and a service
   that cannot reach a door writes the table itself, which is how a
   ledger ends up with two sets of rules about what may be posted.

   So the route's body is HERE now and the route calls it. There is still
   ONE insert into `folio_postings` for a charge, in one place, and the
   checks in front of it cannot be skipped by whoever calls: a cancelled
   booking, a closed folio, a charge with no description and a charge of
   nothing are refused for the desk and for a service alike.

   A REFUSAL RETURNED INSIDE `withSession` IS A COMMIT (MEMORY 243), so
   this answers `{ok:false, reason}` and never throws for a refusal — the
   caller decides what to do with its own transaction.
   ══════════════════════════════════════════════════════════════════ */
export interface ChargeToPost {
  /** What the guest reads on the bill. Required: a line with no words is
      an amount nobody can query at check-out. */
  description: string;
  amount: number;
  /** The interface's word — "Laundry", "Spa", "Miscellaneous"… */
  category?: string | undefined;
  /** false where somebody has determined the charge bears no GST. That is
      a decision and it is recorded as one; there is no silent default. */
  taxable?: boolean | undefined;
  businessDate?: string | undefined;
  /** WHICH TAX RULE THE CHARGE FOLLOWS, asked of `app.gst_rate`.
      "room" unless the service has its own, which the SPA does — the
      owner's D18-21, 18 September: a treatment bills under the spa's own
      rule per property, so a property that has not set one cannot bill a
      treatment at all rather than billing it at the room's rate. Laundry
      has no rule of its own and stays on "room". */
  taxKind?: string;
  /** The desk's `idempotency-key` (011's column): a repeat of one press. */
  idempotencyKey?: string | null;
  /** Allowed over the company's credit limit, and why (D27-275): the owner,
      an administrator or the GM only. */
  overLimitReason?: string | undefined;
  /** Where the line came from (folio_postings.source_type, source_id): the
      minibar names its record (D27-383 item 10). */
  source?: { type: string; id: string } | undefined;
}

type ChargeOutcome = { ok: true; id: string } | ({ ok: false; reason: string } & Partial<OverLimit>);

export async function postCharge(
  client: Client, hotelId: string, stayId: string, input: ChargeToPost,
): Promise<ChargeOutcome> {
  /* The company its bill is addressed to (D27-275): the bill folioFor will
     post on - the same lookup, word for word - or, with none yet, the
     booking's company. */
  /* BILL TO COMPANY (292): the bill the line will land on decides - a
     guest's coffee on a Room + taxes stay is not the company's credit. */
  const { rows } = await client.query<{ status: string; reference: string; company: string | null }>(
    `select r.status, r.reference,
            case when r.btc_type is not null
                   then case when app.btc_to_company(r.btc_type, $3, $4, $5::uuid) then r.company_id end
                 when f.id is null then r.company_id else ${RECIPIENT_COMPANY} end::text as company
       from reservations r
       left join folios f
              on f.id = (select id from folios where hotel_id = $1 and reservation_id = $2
                          order by bill_to = 'company', opened_at, id limit 1)
      where r.hotel_id = $1 and r.id = $2`,
    [hotelId, stayId, CATEGORY[input.category ?? "Miscellaneous"] ?? "misc",
     input.source?.type ?? null, input.source?.id ?? null],
  );
  const stay = rows[0];
  if (!stay) return { ok: false, reason: "Reservation not found." };
  if (stay.status === "cancelled") return { ok: false, reason: "This booking was cancelled." };
  if (stay.status === "checked_out") {
    return { ok: false, reason: "This folio is closed. Reopen the stay to post to it." };
  }

  const refused = await chargeRefused(client, hotelId, input);
  if (refused) return { ok: false, reason: refused };
  const over = await overCreditLimit(client, hotelId, stay.company, await chargeTotal(client, hotelId, input),
    { reason: input.overLimitReason, title: `${input.description.trim()} on ${stay.reference}` });
  if (over) return { ok: false, ...over };

  /* The FIRST WRITE: `folioFor` opens a folio where the stay has none. It
     sat above the rate check, so a charge refused for a missing rate left
     an empty folio behind, committed (MEMORY 243) - through this route, the
     laundry's and the spa's alike. Every refusal is above it now. */
  const folioId = await folioFor(client, hotelId, stayId);
  if (!folioId) return { ok: false, reason: "Could not open a folio for this stay." };

  return { ok: true, id: await insertCharge(client, hotelId, folioId, input) };
}

/** THE SAME DOOR, BY THE BILL (round E, 28 September): a banquet
    function's bill is a folio with no stay, so its hall and courses are
    posted by the folio's own id - the same checks and the same insert as a
    stay's charge. Whether that folio may take a charge (open, the
    function not cancelled) is the caller's to ask first. */
export async function postFolioCharge(
  client: Client, hotelId: string, folioId: string, input: ChargeToPost,
): Promise<ChargeOutcome> {
  const { rows } = await client.query<{ company: string | null }>(
    `select ${RECIPIENT_COMPANY}::text as company
       from folios f left join reservations r on r.id = f.reservation_id
      where f.id = $1::uuid and f.hotel_id = $2`, [folioId, hotelId]);
  if (!rows.length) return { ok: false, reason: "No such bill." };
  const refused = await chargeRefused(client, hotelId, input);
  if (refused) return { ok: false, reason: refused };
  const over = await overCreditLimit(client, hotelId, rows[0]!.company, await chargeTotal(client, hotelId, input),
    { reason: input.overLimitReason, title: input.description.trim() });
  if (over) return { ok: false, ...over };
  return { ok: true, id: await insertCharge(client, hotelId, folioId, input) };
}

/** What a charge bills, with its GST: insertCharge's own sum. Asked after
    chargeRefused, which has made sure a taxable charge has its rate. */
async function chargeTotal(client: Client, hotelId: string, input: ChargeToPost): Promise<number> {
  const amount = Math.round(input.amount * 100) / 100;
  if (input.taxable === false) return amount;
  const { rows } = await client.query<{ total: string }>(
    `select ($2::numeric + round($2::numeric * app.gst_rate_or_null($1, $3::text, $2::numeric) / 100.0, 2))::text as total`,
    [hotelId, amount, input.taxKind ?? "room"]);
  return Number(rows[0]!.total);
}

/** Why a charge may not be posted, or null. Reads only - it sits above
    every write (MEMORY 243). */
async function chargeRefused(
  client: Client, hotelId: string, input: ChargeToPost,
): Promise<string | null> {
  /* MONEY IN OR OUT IS NOT A CHARGE (the review of 1 October): a "Payment"
     here wrote a payment line with no payment record and no drawer, and a
     "Refund" one with GST on it. No screen sends either; a direct call did. */
  const category = CATEGORY[input.category ?? "Miscellaneous"];
  if (category === "payment") return "Take a payment through Payments.";
  if (category === "refund") return "A refund is not a charge. Give it with Refund on the bill.";
  const description = input.description?.trim();
  if (!description) return "A charge needs a description.";
  if (!input.amount) return "A charge of zero is not a charge.";
  /* NO MONEY OFF A BILL BY A MINUS SIGN (QA FI-4): a −₹50 "charge" was a
     discount nobody approved, outside the reversal and its reason. */
  if (!(input.amount > 0)) {
    return "A charge is more than zero. To take money off a bill, reverse the charge it corrects.";
  }
  /* THE RATE COMES FROM THE RULE, AND ZERO IS STILL A DECISION.
     This read `(cgst_rate + sgst_rate) ?? 5` — a property rate with a
     hardcoded 5% behind it, which is a shipped price in a project
     whose first rule is that nothing ships a price. A property that
     had never set a rate billed at five percent and looked correct.

     `taxable: false` stays: a clerk saying a charge bears no GST is
     making a determination, and it is recorded as one. What is gone
     is the silent fallback for the case where nobody said anything.

     Everything the front desk posts follows the ROOM rule — laundry,
     transport, a damage charge are ancillary to the accommodation and
     carry its rate. The till's own outlets follow theirs, and since
     D18-21 so does the spa: `taxKind` names which, and it is "room"
     for every caller that does not say otherwise. */
  const amount = Math.round(input.amount * 100) / 100;
  const taxKind = input.taxKind ?? "room";
  const taxable = input.taxable ?? true;

  /* ASK BEFORE POSTING, BECAUSE `app.gst_rate` RAISES.
     A property with no rule for this kind is a real and ordinary state —
     the spa's own rule (D18-21) is one somebody sets once, and until they
     do, a treatment cannot be billed at all. `gst_rate` answers that by
     raising, which ABORTS THE TRANSACTION: a caller that meant to refuse
     politely would instead lose everything else it had done, and a
     refusal returned after an abort is a commit of nothing (MEMORY 243).

     So the rate is asked for with `gst_rate_or_null` first and the
     refusal carries the sentence that says what to do. The raise stays
     where it is as the backstop for anybody who posts without asking. */
  /* ALCOHOL IS VAT, NEVER GST (D21-91), and only where the property serves
     it (D21-90) - the till's rule, for a drink from the minibar (D27-383
     item 10). Its line carries tax_scheme 'vat' (insertCharge). */
  if (taxKind === "alcohol") {
    const { rows: on } = await client.query<{ on: boolean }>(
      "select app.module_enabled($1, 'alcohol') as on", [hotelId]);
    if (!on[0]?.on) return "This property is not switched on for alcohol, so a drink cannot be billed.";
    if (!taxable) return "Alcohol always carries its VAT.";
  }
  if (taxable) {
    const { rows: rate } = await client.query<{ rate: string | null }>(
      "select app.gst_rate_or_null($1, $2, $3::numeric) as rate",
      [hotelId, taxKind, amount],
    );
    if (taxKind === "alcohol" && (rate[0]?.rate === null || rate[0]?.rate === undefined)) {
      return "This property has no VAT rate for alcohol. Set it in the tax card, under Settings → Taxes and billing. "
           + "A missing rate is not zero - nothing is billed until somebody sets it.";
    }
    if (rate[0]?.rate === null || rate[0]?.rate === undefined) {
      return `This property has no GST rule for ${taxKind}. Set it in the GST card, under Settings → Taxes and billing or Finance → Invoices. `
           + "A missing rate is not zero - nothing is billed until somebody sets it.";
    }
  }
  return null;
}

/** The one insert of a charge. Only after chargeRefused has said nothing. */
async function insertCharge(
  client: Client, hotelId: string, folioId: string, input: ChargeToPost,
): Promise<string> {
  const amount = Math.round(input.amount * 100) / 100;
  const taxKind = input.taxKind ?? "room";
  const taxable = input.taxable ?? true;
  const { rows: made } = await client.query<{ id: string }>(
    `insert into folio_postings
       (hotel_id, folio_id, business_date, category, description,
        amount, tax_rate, tax_amount, idempotency_key, tax_kind,
        tax_scheme, source_type, source_id)
     select $1::uuid, $2::uuid, $3::date, $4::text, $5::text, $6::numeric,
            t.rate, round($6::numeric * t.rate / 100.0, 2), $9::uuid,
            /* The kind it is taxed by, kept for its invoice line's SAC (D27-258 Q6). */
            $8::text,
            /* Alcohol's rate is VAT (D21-91), as the till posts it. */
            case when $8::text = 'alcohol' then 'vat' else 'gst' end,
            $10::text, $11::uuid
       from (select case when $7::boolean
                         then app.gst_rate($1, $8::text, $6::numeric)
                         else 0::numeric end as rate) t
     returning id::text`,
    [hotelId, folioId, await resolveDate(client, hotelId, input.businessDate),
     CATEGORY[input.category ?? "Miscellaneous"] ?? "misc",
     input.description.trim(), amount, taxable, taxKind, input.idempotencyKey ?? null,
     input.source?.type ?? null, input.source?.id ?? null],
  );

  return made[0]!.id;
}

/** The line already posted under this key, if any: asked before anything is
    written or refused, so a repeat gets the first answer (folio_postings_idem_idx,
    011, is the guarantee behind it). */
async function postedWith(client: Client, hotelId: string, key: string | null) {
  if (!key) return null;
  const { rows } = await client.query<{ id: string }>(
    "select id::text from folio_postings where hotel_id = $1 and idempotency_key = $2",
    [hotelId, key]);
  return rows[0]?.id ?? null;
}

postings.post("/:code/stays/:id/charges", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    category?: string; description?: string; amount?: number;
    taxable?: boolean; businessDate?: string; overLimitReason?: string;
    /* Picked from the hotel's list (292): its row, so a pickup or a drop is
       known to be travel - a Bill-to-company stay's Room + taxes + travel. */
    inclusionId?: string;
  };

  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;

    /* ONE PRESS, ONE CHARGE (28 September, the release review): a repeat
       of a press the ledger already holds answers with that line. */
    const key = c.req.header("idempotency-key") ?? null;
    const done = await postedWith(client, hotelId, key);
    if (done) return { ok: true, data: { id: done } };

    if (body.inclusionId !== undefined) {
      const { rows: listed } = UUID.test(String(body.inclusionId))
        ? await client.query("select 1 from inclusions where id = $1 and hotel_id = $2", [body.inclusionId, hotelId])
        : { rows: [] };
      if (!listed.length) return refuse("That charge is not on this hotel's list.");
    }
    const posted = await postCharge(client, hotelId, c.req.param("id"), {
      ...(body.inclusionId !== undefined ? { source: { type: "inclusion", id: body.inclusionId } } : {}),
      description: body.description ?? "",
      amount: body.amount as number,
      category: body.category,
      taxable: body.taxable,
      businessDate: body.businessDate,
      idempotencyKey: key,
      ...(typeof body.overLimitReason === "string" ? { overLimitReason: body.overLimitReason } : {}),
    });
    return posted.ok ? { ok: true, data: { id: posted.id } } : refuse(posted.reason, posted.needs);
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Reverse one ─────────────────────────────────────────────────── */

postings.post("/:code/stays/:id/charges/:postingId/reverse", async (c) => {
  /* D27-117: "Are you sure?", with a REQUIRED reason - asked here too, not
     only by the dialog. It went at once on one click (QA FI-5). */
  const reason = ((await c.req.json().catch(() => ({}))) as { reason?: string }).reason?.trim();

  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const done = await reverseFolioCharge(client, hotelId, c.req.param("postingId"), reason,
      { reservationId: c.req.param("id") });
    return done.ok ? { ok: true, data: { id: done.id } } : refuse(done.reason);
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/**
 * Takes one line off a bill: its own reversal line, pointing at it, with the
 * reason on it (D27-117). The ↺ route and a function's reopened bill
 * (banquet, D27-154) both come here, so there is one insert for a reversal.
 * `within` is the bill the line must be on: a stay's, or one folio.
 *
 * Answers {ok:false, reason} for a refusal and never throws for one: a
 * refusal returned inside `withSession` is a COMMIT (MEMORY 243), so a
 * caller that has already written must throw on it.
 */
export async function reverseFolioCharge(
  client: Client, hotelId: string, postingId: string, reason: string | undefined,
  within: { reservationId: string } | { folioId: string },
  /** Who reverses it, when it is not a person at the bill: 'check_in_undo',
      an undone check-in's own first night (D27-397), which the night audit
      and the next check-in do not count as charged (roomNight.ts). */
  source?: "check_in_undo",
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  /* A stay's line: on its own bill, or its own room night on its group's
     (D27-204 posts a routed room's first night there on an open day). */
  const [column, value] = "folioId" in within
    ? ["f.id", within.folioId]
    : ["coalesce(f.reservation_id, fp.reservation_id)", within.reservationId];
  const { rows } = await client.query<{
    id: string; folio_id: string; business_date: string; category: string;
    description: string; amount: string; tax_rate: string; tax_amount: string;
    reverses_id: string | null; already: boolean;
    day_closed: boolean; invoice: string | null;
  }>(
    `select fp.id::text, fp.folio_id, fp.business_date::text, fp.category,
            fp.description, fp.amount, fp.tax_rate, fp.tax_amount,
            fp.reverses_id::text, ${STANDING_INVOICE} as invoice,
            exists (select 1 from folio_postings r where r.reverses_id = fp.id) as already,
            exists (select 1 from night_audit_runs na
                     where na.hotel_id = fp.hotel_id
                       and na.business_date = fp.business_date
                       and na.status = 'completed') as day_closed
       from folio_postings fp
       join folios f on f.id = fp.folio_id
      where f.hotel_id = $1 and ${column} = $2 and fp.id = $3::bigint`,
    [hotelId, value, postingId],
  );
  const no = (why: string) => ({ ok: false as const, reason: why });

  const p = rows[0];
  if (!p) return no("Posting not found.");
  if (p.already) return no("That posting has already been reversed.");
  if (p.reverses_id) return no("A reversal cannot itself be reversed.");
  /* BTC (312): a bill a company has paid on stands until that payment is
     reversed; a payment moved to the company's bill, and the line that took
     it back, stand for good. 312's guard refuses the same in the database. */
  if (p.category === "payment") {
    const { rows: [held] } = await client.query<{ paid: boolean; moved: boolean }>(
      `select exists (select 1 from company_payment_bills a where a.posting_id = $1::bigint
                       and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)) as paid,
              exists (select 1 from folio_postings x where x.id = $1::bigint and x.source_type = 'to_company')
              or exists (select 1 from folio_postings x join payments pay on pay.id = x.source_id
                          where x.source_type = 'to_company' and pay.posting_id = $1::bigint) as moved`,
      [postingId]);
    if (held?.paid) return no("The company has paid on this bill. Reverse that payment on Company accounts first.");
    if (held?.moved) return no("This payment was moved to the company's bill. It is not reversed again.");
  }
  /* A line on a closed day reverses on its own day, which the database
     refuses (012), and this said "Something went wrong". The owner's D24-9
     and D25-11: every charge is corrected on Closed days (the night audit's
     CORRECTABLE); a payment, refund or discount is not changed at all. */
  if (p.day_closed) {
    return no(["payment", "refund", "discount", "tax"].includes(p.category)
      ? "This day is closed. Its payments, refunds and discounts are not changed - put the difference right today."
      : "This day is closed - correct it on Closed days.");
  }
  /* ONCE A TAX INVOICE STANDS, A CREDIT NOTE CORRECTS THE BILL (D27-162): a
     charge or discount taken off after it leaves the bill and the invoice
     saying two things. A payment or refund is on no invoice, so a bounced
     card can still be undone by the four who may (D27-125). */
  if (p.invoice && !["payment", "refund"].includes(p.category)) {
    return no(`This bill has tax invoice ${p.invoice}. Only a credit note corrects it now.`);
  }

  if (!reason) return no("Say why it is being reversed. The reason stays on the line.");
  /* A PAYMENT IS UNDONE BY A MANAGER (the owner's D27-125, QA FI-5): a
     clerk could take cash and reverse the receipt. The owner, an
     administrator, the GM or the accountant - `approve` on an invoice,
     the four who cancel an invoice. A charge stays reception's. A refund
     is taken back by the same four who give one (D27-315 B; 219 asks too). */
  if (p.category === "payment" || p.category === "refund") {
    const { rows: me } = await client.query<{ role: string | null }>(
      `select case when exists (select 1 from staff s
                                 where s.id = app.current_user_id() and s.is_group_admin)
                   then 'owner'
                   else (select sh.role from staff_hotels sh
                          where sh.staff_id = app.current_user_id() and sh.hotel_id = $1)
              end as role`, [hotelId]);
    if (!can((me[0]?.role ?? "") as Role, "approve", "invoice")) {
      return no(PAYMENT_REVERSAL_WHO);
    }
  }
  /* The reversal is its OWN row, pointing at what it undoes. The
     original stays exactly as it was — that is the whole point of an
     append-only ledger, and it is why the posting count goes UP.

     No lock. `pms_app` has no UPDATE on this table (append-only), so
     `SELECT ... FOR UPDATE` is refused outright — the permission was
     telling me the lock was the wrong tool. Migration 021 puts a
     unique index on `reverses_id` instead, so two concurrent
     reversals leave one inserted and one refused by the database. */
  try {
    const { rows: made } = await client.query<{ id: string }>(
      `insert into folio_postings
         (hotel_id, folio_id, business_date, category, description,
          amount, tax_rate, tax_amount, reverses_id, source_type)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10)
       returning id::text`,
      [hotelId, p.folio_id, p.business_date, p.category,
       /* The reason rides on the reversal's own line, which the desk
          reads and the guest's bill and invoice never print (both
          leave a reversed pair out). */
       `Reversal - ${p.description} (why: ${reason})`,
       -Number(p.amount), p.tax_rate, -Number(p.tax_amount), postingId, source ?? null],
    );
    return { ok: true, id: made[0]!.id };
  } catch (error) {
    /* The index caught a second reversal. That is a refusal a clerk
       can act on, not a server error — somebody else got there
       first, and the credit is already on the folio. */
    if ((error as { code?: string }).code === "23505") {
      return no("That posting has already been reversed.");
    }
    throw error;
  }
}

/* ── How a payment was taken (the owner's D27-397, 6 November) ──────
   "Methods": cash typed instead of UPI is the common mistake. The ledger is
   append-only, so the payment is reversed and the same amount is received
   again, the same day, the new way - the reversal carrying the reason, the
   new line naming the old way and pointing at the old payment (source
   'method_change', the old payment's id). Never a refund, never another
   amount. The owner, an Admin or the GM (roleGate); the front desk asks the
   GM (front-desk/afterCheckIn.ts), and approving comes here as the GM.
   Finance had no way to correct one before: a manager reversed it and took
   it again, two acts nothing tied together. The restaurant's tender change
   (pos/tenderChanges.ts) is the till's, for a restaurant bill. */
postings.post("/:code/stays/:id/payments/:postingId/method", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { method?: unknown; reason?: unknown; cardMachineId?: unknown };
  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const done = await changePaymentMethod(client, hotelId, c.req.param("id"), c.req.param("postingId"),
      typeof body.method === "string" ? body.method : "", typeof body.reason === "string" ? body.reason : "",
      body.cardMachineId);
    return done.ok ? { ok: true, data: { id: done.id } } : refuse(done.reason);
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/** Every refusal before the first write (MEMORY 243); a refusal is returned. */
export async function changePaymentMethod(
  client: Client, hotelId: string, stayId: string, postingId: string, method: string, reason: string,
  /** The card machine, when it was really paid by card (330): the same check as taking it. */
  cardMachineId?: unknown,
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const no = (why: string) => ({ ok: false as const, reason: why });
  const why = reason.trim();
  if (!why || why.length > 300) return no("Say why it is changed. It stays on the bill, on the reversed line.");
  if (!/^\d+$/.test(postingId) || !UUID.test(stayId)) return no("No such payment on this bill.");
  const { rows: [p] } = await client.query<{
    folio_id: string; business_date: string; amount: string; kind: string; label: string;
    payment_id: string; posted_by: string | null; foreign: boolean;
    reversal: boolean; reversed: boolean; day_closed: boolean; drawer_closed: boolean;
  }>(
    `select fp.folio_id::text, fp.business_date::text, (-fp.amount)::text as amount,
            pay.method as kind, coalesce(pay.method_label, pay.method) as label, pay.id::text as payment_id,
            fp.posted_by::text, g.nationality <> 'IN' as foreign,
            fp.reverses_id is not null as reversal,
            exists (select 1 from folio_postings x where x.reverses_id = fp.id) as reversed,
            exists (select 1 from night_audit_runs na where na.hotel_id = fp.hotel_id
                     and na.business_date = fp.business_date and na.status = 'completed') as day_closed,
            /* The drawer the cash went into, or comes into: the taker's shift
               over the moment it was taken, counted and closed. */
            exists (select 1 from cashier_shifts cs
                     where cs.hotel_id = fp.hotel_id and cs.staff_id = fp.posted_by
                       and cs.opened_at <= fp.created_at and cs.closed_at is not null
                       and fp.created_at < cs.closed_at) as drawer_closed
       from folio_postings fp
       join folios f on f.id = fp.folio_id
       join reservations r on r.id = f.reservation_id
       join guests g on g.id = r.guest_id
       join payments pay on pay.posting_id = fp.id
      where f.hotel_id = $1 and f.reservation_id = $2::uuid and fp.id = $3::bigint
        and fp.category = 'payment'`,
    [hotelId, stayId, postingId]);
  if (!p) return no("No such payment on this bill.");
  if (p.reversal || p.reversed) return no("This payment is reversed already. Take the money again the right way instead.");
  if (p.day_closed) return no("This day is closed by the Night audit. Its payments are not changed - put it right today.");
  if (p.kind === "city_ledger") return no("A transfer to the city ledger is not money taken. Reverse it instead.");
  const { rows: [way] } = await client.query<{ label: string; kind: string }>(
    "select label, kind from payment_methods where hotel_id = $1 and is_active and label = $2",
    [hotelId, method.trim()]);
  if (!way) return no(`"${method}" is not a way of paying this hotel takes.`);
  if (way.kind === "city_ledger") return no("Billing a company is not a way of paying. Choose how the money came.");
  if (way.label === p.label) return no(`It was taken by ${p.label} already.`);
  const machine = way.kind === "card" ? await cardMachineFor(client, hotelId, cardMachineId) : null;
  if (machine && !machine.ok) return machine;
  const cash = p.kind === "cash" || way.kind === "cash";
  if (cash && p.drawer_closed) {
    return no("The cash drawer this payment was counted in has been closed. "
      + "A counted drawer is not changed - put the difference right on today's drawer.");
  }
  const amount = Number(p.amount);
  let roundOff = 0;
  if (way.kind === "cash") {
    /* Counted where the money is: the drawer of whoever took it, open now. */
    const { rows: [open] } = await client.query(
      "select 1 from cashier_shifts where hotel_id = $1 and staff_id = $2::uuid and closed_at is null",
      [hotelId, p.posted_by]);
    if (!open) {
      return no("The person who took it has no cash drawer open. They open it on Cashiering first, "
        + "so the cash is counted there.");
    }
    /* The same cash checks as taking it (D25-40): over the limit, or over the
       PAN's line, is refused here rather than asked - reverse it and take it
       in cash at the desk, with the PAN. */
    const { rows: [taken] } = await client.query<{ n: string }>(
      "select app.cash_taken($1, $2::date)::text as n", [stayId, p.business_date]);
    const over = overCashLimit(Number(taken!.n), amount, "the way it was taken");
    if (over) return no(over);
    const pan = panFor(amount, { foreign: p.foreign });
    if (!pan.ok) return no("More than ₹1,00,000 in cash needs the guest's PAN. Reverse it and take it in cash with the PAN.");
    roundOff = Math.round((Math.round(amount) - amount) * 100) / 100;
  }

  const reversed = await reverseFolioCharge(client, hotelId, postingId,
    `${p.label} to ${way.label}: ${why}`, { reservationId: stayId });
  if (!reversed.ok) return reversed;
  /* The same amount, the same day, the same bill, in the name of whoever took
     it - so a drawer still open counts it where the money is. */
  const { rows: [made] } = await client.query<{ id: string }>(
    `insert into folio_postings
       (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount,
        posted_by, source_type, source_id)
     values ($1, $2, $3::date, 'payment', $4, $5, 0, 0, $6, 'method_change', $7::uuid)
     returning id::text`,
    [hotelId, p.folio_id, p.business_date, `Received - ${way.label} (was ${p.label})`,
     -amount, p.posted_by, p.payment_id]);
  await client.query(
    `insert into payments (hotel_id, posting_id, method, method_label, amount, round_off, receipt_id, card_machine_id)
     values ($1, $2::bigint, $3, $4, $5, $6, (select receipt_id from payments where id = $7::uuid), $8::uuid)`,
    [hotelId, made!.id, way.kind, way.label, amount, roundOff, p.payment_id, machine?.id ?? null]);
  return { ok: true, id: made!.id };
}

/* ── Edit one ────────────────────────────────────────────────────── */

postings.post("/:code/stays/:id/charges/:postingId/edit", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as ChargeEdit;
  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const done = await editFolioCharge(client, hotelId, c.req.param("postingId"), body,
      { reservationId: c.req.param("id") });
    return done.ok ? { ok: true, data: { id: done.id } } : refuse(done.reason);
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/** What an Edit changes: the words, the price before tax, or both - and why. */
export interface ChargeEdit { description?: string; amount?: number; reason?: string }

/**
 * EDIT A CHARGE (the owner's D27-157, D27-162): the old line reversed, with
 * the reason on the reversal, and the corrected one posted - one step, one
 * transaction, nothing changed in place. The owner, an administrator or the
 * GM (roleGate). Refused on a closed day (Closed days corrects those) and
 * once a tax invoice stands (a credit note does) - both by the reversal -
 * and for drinks whose VAT bill is issued (cancel it first).
 *
 * The corrected line keeps the old one's bill, date, heading, tax scheme and
 * source, so a restaurant line stays the restaurant's in every report. Its
 * tax: a room night follows the slab on its price PER NIGHT, as the walk-in
 * and the night audit ask it; any other line keeps the rate it was charged
 * at (D25-9). A room night's words carry its nights ("Room 201 · 2 nights"),
 * which the night audit and every report count, so they stay.
 *
 * {ok:false, reason} for a refusal, all asked before the first write
 * (MEMORY 243); nothing is refused after the reversal is written.
 */
export async function editFolioCharge(
  client: Client, hotelId: string, postingId: string, edit: ChargeEdit,
  within: { reservationId: string },
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const no = (why: string) => ({ ok: false as const, reason: why });
  if (edit.amount !== undefined && !Number.isFinite(Number(edit.amount))) {
    return no("The price is a number.");
  }
  const { rows } = await client.query<{
    folio_id: string; reservation_id: string | null; business_date: string;
    category: string; description: string; amount: string; tax_rate: string;
    tax_scheme: string; source_type: string | null; source_id: string | null;
    nights: number; vat_bill: string | null; tax_kind: string | null;
  }>(
    `select fp.folio_id::text, fp.reservation_id::text, fp.business_date::text,
            fp.category, fp.description, fp.amount::text, fp.tax_rate::text,
            fp.tax_scheme, fp.source_type, fp.source_id::text, fp.tax_kind,
            ${POSTING_NIGHTS} as nights,
            (select v.number from vat_bills v
              where fp.tax_scheme = 'vat' and v.folio_id = fp.folio_id and v.cancels_id is null
                and not exists (select 1 from vat_bills c where c.cancels_id = v.id)
              order by v.issued_at desc limit 1) as vat_bill
       from folio_postings fp
       join folios f on f.id = fp.folio_id
      where f.hotel_id = $1 and coalesce(f.reservation_id, fp.reservation_id) = $2
        and fp.id = $3::bigint`,
    [hotelId, within.reservationId, postingId],
  );
  const p = rows[0];
  if (!p) return no("Posting not found.");
  if (["payment", "refund", "discount", "tax"].includes(p.category) || !(Number(p.amount) > 0)) {
    return no("Only a charge is edited. A payment, refund, discount or reversal is reversed instead.");
  }
  if (p.vat_bill) return no(`This bill has VAT bill ${p.vat_bill}. Cancel the VAT bill first.`);

  const description = edit.description?.trim() || p.description;
  const amount = edit.amount === undefined
    ? Number(p.amount) : Math.round(Number(edit.amount) * 100) / 100;
  if (!(amount > 0)) return no("A charge is more than zero. To take it off the bill, reverse it.");
  if (p.category === "room" && description !== p.description) {
    return no("A room night's words count its nights. Change its price only.");
  }
  if (description === p.description && amount === Number(p.amount)) {
    return no("That is what the charge already says.");
  }

  let rate = Number(p.tax_rate);
  if (p.category === "room") {
    const { rows: slab } = await client.query<{ rate: string | null }>(
      "select app.gst_rate_or_null($1, 'room', $2::numeric)::text as rate",
      [hotelId, Math.round((amount / p.nights) * 100) / 100],
    );
    if (slab[0]?.rate == null) {
      return no("This property has no GST rule for rooms. Set it under Settings → Taxes and billing, "
        + "in the GST card. A missing rate is not zero.");
    }
    rate = Number(slab[0].rate);
  }

  const reversed = await reverseFolioCharge(client, hotelId, postingId, edit.reason?.trim(), within);
  if (!reversed.ok) return reversed;

  const { rows: made } = await client.query<{ id: string }>(
    `insert into folio_postings
       (hotel_id, folio_id, reservation_id, business_date, category, description,
        amount, tax_rate, tax_amount, tax_scheme, source_type, source_id, tax_kind)
     values ($1, $2, $3, $4::date, $5, $6, $7::numeric, $8::numeric,
             round($7::numeric * $8::numeric / 100.0, 2), $9, $10, $11::uuid, $12)
     returning id::text`,
    [hotelId, p.folio_id, p.reservation_id, p.business_date, p.category, description,
     amount, rate, p.tax_scheme, p.source_type, p.source_id, p.tax_kind],
  );
  return { ok: true, id: made[0]!.id };
}

/* ── Change the stay's rate ──────────────────────────────────────── */

postings.post("/:code/stays/:id/rate", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    rate?: unknown; reason?: unknown; includesGst?: unknown;
  };
  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* "Includes GST" (D27-199): the typed figure is split as the booking's is
       (the slab gap refused, the nearest total not above it) before it is kept. */
    const typed = Number(body.rate);
    let rate = typed;
    if (body.includesGst === true) {
      const split = await roomRateBeforeGst(client, hotelId, typed);
      if (!split.ok) return refuse(split.reason);
      rate = split.pre;
    }
    const done = await changeStayRate(client, hotelId, c.req.param("id"),
      rate, typeof body.reason === "string" ? body.reason : "",
      body.includesGst === true ? typed : undefined);
    return done.ok ? { ok: true, data: { corrected: done.corrected } } : refuse(done.reason);
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/**
 * CHANGE THE RATE (the owner's D27-157, D27-162): the stay's nightly rate
 * becomes `rate`, so the night audit charges every night to come at it, and
 * every night already charged is put right to it - rate x its nights - with
 * the reason: a closed day's through the Closed days correction (the only
 * way onto a closed day), a line on an open day (a walk-in's stay posted
 * today) through Edit. The owner, an administrator or the GM (roleGate).
 *
 * ALL OR NOTHING: a night that cannot be corrected (a tax invoice on its
 * bill, a day older than last month, no room GST rule) refuses the whole
 * change, naming the night, and a savepoint takes back what was already
 * written - a bill half at the old rate and half at the new is worse than
 * either.
 */
export async function changeStayRate(
  client: Client, hotelId: string, stayId: string, rate: number, reason: string,
  /** The all-in figure typed, where `rate` is its split (D27-199): the note says it. */
  allIn?: number,
): Promise<{ ok: true; corrected: number } | { ok: false; reason: string }> {
  const no = (why: string) => ({ ok: false as const, reason: why });
  if (!Number.isFinite(rate) || !(rate > 0)) {
    return no("A rate is more than zero. A free stay is ticked complimentary instead.");
  }
  const why = reason.trim();
  if (!why) return no("Say why the rate is changing. It stays on every night it corrects.");
  const nightly = Math.round(rate * 100) / 100;

  const { rows: stay } = await client.query<{ status: string; agreed_rate: string }>(
    "select status, agreed_rate::text from reservations where hotel_id = $1 and id = $2",
    [hotelId, stayId]);
  if (!stay[0]) return no("Reservation not found.");
  if (!["confirmed", "checked_in"].includes(stay[0].status)) {
    return no("Only a booking to come or a guest in the house changes rate. "
      + "A bill after check-out is corrected on Closed days or by a credit note.");
  }

  /* The nights already charged: the stay's live room lines, wherever they
     sit (its own bill or a group's master), each for the nights it pays. */
  const { rows: nights } = await client.query<{
    id: string; business_date: string; amount: string; nights: number; closed: boolean;
  }>(
    `select fp.id::text, fp.business_date::text, fp.amount::text,
            ${POSTING_NIGHTS} as nights,
            exists (select 1 from night_audit_runs na
                     where na.hotel_id = fp.hotel_id and na.business_date = fp.business_date
                       and na.status = 'completed') as closed
       from folio_postings fp
      where fp.hotel_id = $1 and fp.reservation_id = $2 and fp.category = 'room'
        and fp.amount > 0 and fp.reverses_id is null
        and not exists (select 1 from folio_postings r where r.reverses_id = fp.id)
      order by fp.business_date, fp.id`,
    [hotelId, stayId],
  );

  await client.query("savepoint change_rate");
  await client.query("update reservations set agreed_rate = $1 where id = $2",
    [nightly.toFixed(2), stayId]);
  let corrected = 0;
  for (const n of nights) {
    const amount = Math.round(nightly * n.nights * 100) / 100;
    if (amount === Number(n.amount)) continue;
    const done = n.closed
      ? await correctClosedCharge(client, hotelId, n.business_date, n.id, amount, why)
      : await editFolioCharge(client, hotelId, n.id, { amount, reason: why }, { reservationId: stayId });
    if (!done.ok) {
      await client.query("rollback to savepoint change_rate");
      const on = new Date(`${n.business_date}T00:00:00Z`)
        .toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
      return no(`Nothing changed. The night of ${on}: ${done.reason}`);
    }
    corrected += 1;
  }
  /* NO NIGHT CHARGED YET (D27-187, D27-195): no line carries the reason, so
     the booking's notes do, as check-in keeps "ID not captured - why". */
  if (nights.length === 0) {
    await client.query(
      `update reservations
          set notes = concat_ws(' · ', nullif(notes, ''), $2::text)
        where id = $1`,
      [stayId, `Rate ₹${inr(Number(stay[0].agreed_rate))} → `
        + `${allIn === undefined ? `₹${inr(nightly)}` : `₹${inr(allIn)} incl. GST`}: ${why}`]);
  }
  await client.query("release savepoint change_rate");
  return { ok: true, corrected };
}

/* ── Take a payment ──────────────────────────────────────────────── */

/** What is paid, as the desk (or a service) hands it over. */
export interface PaymentToTake {
  method?: string | undefined;
  amount?: number | undefined;
  businessDate?: string | undefined;
  /* D25-40: asked when more than ₹1,00,000 is paid in cash at once. */
  pan?: string | undefined;
  form97?: boolean | undefined;
  /* D27-4: the desk confirmed a payment larger than the bill. */
  heldAsCredit?: boolean | undefined;
  /* One press, one payment (28 September). */
  idempotencyKey?: string | null | undefined;
  /* The lines of one payment taken in several ways share it (280). */
  receiptId?: string | undefined;
  /* The UPI, card or bank reference (release 42, FIN-1): kept on a payment
     that is not cash and not "Bill to company"; printed on its receipt. */
  reference?: string | undefined;
  /* The card machine a card payment was taken on (330, release 44 FIN2):
     optional unless the hotel's switch says otherwise; ignored on any other way. */
  cardMachineId?: string | null | undefined;
}

/** WHO IS PAYING - the caller's part. The stay route: the guest's and the
    group's turns, the cash this guest has already paid (app.cash_taken), the
    guest's nationality. A banquet function (round E): its own turn and the
    cash taken on that function's bill (s.269ST's "one event"). */
export interface Payer {
  /** Advisory locks, taken in this order, before anything is counted. */
  locks: string[];
  /** Cash already received from this payer, read AFTER the locks. */
  cashTaken: () => Promise<number>;
  /** A payer from abroad is not asked for a PAN (D25-40). */
  foreign: boolean;
  /** What the bill owes, for D27-4. Default: the folio's own balance. */
  owed?: () => Promise<number>;
  /** Only where `folioId` is null: open the bill the payment goes on. It is a
      write, so it runs after every refusal (MEMORY 243, FIN-7). */
  openFolio?: () => Promise<string | null>;
  /** The caller's own last refusal, by the method's kind and the amount -
      after every other, so it may write (a credit-limit allowance). A
      group's master bill: "Bill to company" (D27-305). */
  check?: (method: string, amount: number) => Promise<{ reason: string; needs?: Needs } | null>;
  /** A room bill (D27-317): cash is taken to the nearest rupee and the
      difference, at most ±0.50, is kept with the payment as its round-off. */
  roundCash?: boolean;
}

/* ══════════════════════════════════════════════════════════════════
   THE DOOR A PAYMENT REACHES A BILL THROUGH (28 September)

   Keyed by the FOLIO, not the stay. A split bill's Settle paid the stay's
   first folio whichever bill was open (QA FI-2), and a banquet function's
   bill has no stay at all. So the route below and the banquet both call
   this, and there is still one insert for a payment, with the same checks
   in front of it. Every refusal is above the first write (MEMORY 243);
   a refusal is returned, never thrown.
   ══════════════════════════════════════════════════════════════════ */
export async function takeFolioPayment(
  client: Client, hotelId: string, folioId: string | null,
  input: PaymentToTake, payer: Payer,
): Promise<{ ok: true; id: string; roundOff: number } | { ok: false; reason: string; needs?: Needs }> {
  if (!input.amount || input.amount <= 0) {
    return { ok: false, reason: "A payment must be greater than zero." };
  }
  /* THE HOTEL'S OWN LIST (191, the owner's D27-259): a method that is On;
     none named, the hotel's default. */
  const { rows: [way] } = await client.query<{ label: string; kind: string }>(
    `select pm.label, pm.kind from payment_methods pm
      where pm.hotel_id = $1 and pm.is_active
        and pm.label = coalesce($2, (select default_payment_method from hotels where id = $1))`,
    [hotelId, input.method ?? null]);
  if (!way) return { ok: false, reason: `"${input.method}" is not a payment method this hotel takes.` };
  const method = way.kind;
  const amount = Math.round(input.amount * 100) / 100;
  const reference = method === "cash" || method === "city_ledger" ? null
    : input.reference?.trim().slice(0, 60) || null;

  if (folioId) {
    const { rows } = await client.query(
      "select 1 from folios where id = $1::uuid and hotel_id = $2", [folioId, hotelId]);
    if (!rows.length) return { ok: false, reason: "No such bill." };
  }
  /* ITS CARD MACHINE (330): on a card payment, checked before any write. */
  const machine = method === "card" ? await cardMachineFor(client, hotelId, input.cardMachineId) : null;
  if (machine && !machine.ok) return machine;

  /* ON CREDIT ONLY WHERE CREDIT IS GIVEN (D27-184, C-9). The company is the
     one the City ledger names: the bill's own, else its booking's. A bill
     with no company (a booking site's) is not asked. */
  if (method === "city_ledger" && folioId) {
    /* BILL TO COMPANY (292): the guest's own bill on such a stay is the
       guest's to pay; the company pays its bill. A line the company takes
       after all is moved to its bill first. */
    const { rows: own } = await client.query(
      `select 1 from folios f join reservations r on r.id = f.reservation_id
        where f.id = $1::uuid and f.bill_to = 'guest' and r.btc_type is not null`, [folioId]);
    if (own.length) {
      return { ok: false, reason: "This is the guest's own bill: the company pays only its bill. "
        + "Take the guest's payment another way, or move the line to the company's bill first." };
    }
    const { rows: co } = await client.query<{ name: string }>(
      `select co.name from folios f
         left join reservations r on r.id = f.reservation_id
         join companies co on co.id = coalesce(f.company_id, r.company_id)
        where f.id = $1::uuid and not co.credit_allowed`, [folioId]);
    if (co[0]) {
      return { ok: false, reason: `${co[0].name} is not allowed credit. Take the payment another way, `
        + "or ask the owner, an administrator or the general manager to allow credit on its record." };
    }
  }
  const businessDate = await resolveDate(client, hotelId, input.businessDate);

  /* ONE PAYER'S PAYMENTS TAKE TURNS (the owner's D27-2): two clerks taking
     cash for one guest in the same second both read the cash already taken
     before either wrote, and both passed. Held to the end of this
     transaction; the counts below are read after it. Every payment waits,
     not only cash: the bill read for D27-4 has the same race. */
  for (const key of payer.locks) {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
  }

  /* ONE PRESS, ONE PAYMENT (28 September): after the payer's turn, so two
     presses cannot both miss it, and before the cash counts, which would
     otherwise count the first press against the repeat. */
  const done = await postedWith(client, hotelId, input.idempotencyKey ?? null);
  if (done) return { ok: true, id: done, roundOff: 0 };

  /* D25-40 - asked BEFORE any folio is opened (MEMORY 243). */
  let pan: string | null = null;
  let form97 = false;
  if (method === "cash") {
    const over = overCashLimit(await payer.cashTaken(), amount,
      "card, UPI, cheque or bank transfer");
    if (over) return { ok: false, reason: over };
    const kept = panFor(amount, { pan: input.pan, form97: input.form97, foreign: payer.foreign });
    if (!kept.ok) return { ok: false, reason: kept.reason, needs: "pan" };
    ({ pan, form97 } = kept);
  }

  /* MORE THAN THE BILL (the owner's D27-4): taken only once the desk has
     confirmed it is held as the guest's credit. */
  const owed = payer.owed ? await payer.owed()
    : folioId ? (await folioBalance(client, folioId))?.balance ?? 0 : 0;
  const extra = Math.round((amount - Math.max(owed, 0)) * 100) / 100;
  if (extra > 0 && input.heldAsCredit !== true) {
    return {
      ok: false, needs: "credit",
      reason: `This is ₹${inr(extra)} more than the bill; it will be held as the guest's credit.`,
    };
  }

  const last = await payer.check?.(method, amount);
  if (last) return { ok: false, ...last };

  const folio = folioId ?? (await payer.openFolio?.()) ?? null;
  if (!folio) return { ok: false, reason: "There is no bill to take this payment on." };

  /* THE DRAWER OPENS BY ITSELF (the owner's D27-200; D27-118's "every rupee
     belongs to a shift" kept): the first cash a person takes after the night
     audit opens their drawer, on any float handed to them. After every
     refusal (MEMORY 243). */
  if (method === "cash") await openOwnDrawer(client, hotelId, businessDate);

  /* CASH TO THE RUPEE ON A ROOM BILL (the owner's D27-317, 218): the bill is
     credited with its exact amount, so it settles to ₹0 and the tax invoice
     keeps its paise; the drawer gets the nearest rupee, and the difference
     is the round-off. Every other way pays the exact amount. */
  const roundOff = method === "cash" && payer.roundCash
    ? Math.round((Math.round(amount) - amount) * 100) / 100 : 0;

  /* A payment is a NEGATIVE posting. The balance is the sum of the
     ledger, so money received reduces it by being part of the sum —
     there is no separate "paid" column to keep in step. */
  const { rows: made } = await client.query<{ id: string }>(
    `insert into folio_postings
       (hotel_id, folio_id, business_date, category, description,
        amount, tax_rate, tax_amount, idempotency_key)
     values ($1,$2,$3,'payment',$4,$5,0,0,$6)
     returning id::text`,
    [hotelId, folio, businessDate,
     roundOff ? `Received - ${way.label} (₹${inr(amount + roundOff)} taken, round-off `
       + `${roundOff > 0 ? "+" : "-"}₹${inr(Math.abs(roundOff))})`
       : method !== "city_ledger" ? `Received - ${way.label}`
       : way.label === "Bill to company" ? "Transferred to city ledger"
       : `Transferred to city ledger - ${way.label}`,
     -amount, input.idempotencyKey ?? null],
  );

  await client.query(
    `insert into payments (hotel_id, posting_id, method, method_label, amount, pan, form_97, round_off, receipt_id, reference,
                           card_machine_id)
     values ($1, $2::bigint, $3, $4, $5, $6, $7, $8, $9::uuid, $10, $11::uuid)`,
    [hotelId, made[0]!.id, method, way.label, amount, pan, form97, roundOff, input.receiptId ?? null, reference,
     machine?.ok ? machine.id : null],
  );

  return { ok: true, id: made[0]!.id, roundOff };
}

/* ══════════════════════════════════════════════════════════════════
   ONE PAYMENT, SEVERAL WAYS (the owner, 2 December): ₹1,000 as Cash ₹500
   and UPI ₹500. `lines` absent, it is the one-way payment above, unchanged.
   Present, they must add up to `amount`, each above 0, each way once and
   cash on one line (so the PAN's line and the cash limit see the cash as
   one sum). Each line is its own payment through the door above - the
   drawer, the methods report and the bill stay right - sharing one receipt
   id (280). All of them or none: a line refused undoes the ones before it.
   ══════════════════════════════════════════════════════════════════ */
export async function takePayment(
  client: Client, hotelId: string, folioId: string | null,
  input: PaymentToTake & { lines?: unknown }, payer: Payer,
): Promise<{ ok: true; id: string; roundOff: number } | { ok: false; reason: string; needs?: Needs }> {
  const { lines, receiptId: _, ...one } = input;
  if (lines === undefined) return takeFolioPayment(client, hotelId, folioId, one, payer);
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!Array.isArray(lines) || lines.length === 0) return no("Say how it was paid.");
  const ways = lines as { method?: unknown; amount?: unknown; cardMachineId?: unknown }[];
  for (const [i, l] of ways.entries()) {
    if (typeof l?.amount !== "number" || !Number.isFinite(l.amount) || l.amount <= 0) {
      return no(`Line ${i + 1}: an amount above 0.`);
    }
  }
  const paise = ways.reduce((n, l) => n + Math.round((l.amount as number) * 100), 0);
  if (typeof input.amount !== "number" || paise !== Math.round(input.amount * 100)) {
    return no(`The lines come to ₹${inr(paise / 100)}, not ₹${inr(Number(input.amount) || 0)}.`);
  }
  const labels = ways.map((l) => String(l.method ?? ""));
  if (new Set(labels).size !== labels.length) return no("Each way of paying once: put its amounts on one line.");
  const { rows: known } = await client.query<{ label: string; kind: string }>(
    "select label, kind from payment_methods where hotel_id = $1 and is_active and label = any($2::text[])",
    [hotelId, labels]);
  const unknown = labels.find((l) => !known.some((k) => k.label === l));
  if (unknown !== undefined) return no(`"${unknown}" is not a payment method this hotel takes.`);
  if (known.filter((k) => k.kind === "cash").length > 1) return no("Cash is one line: put it together.");

  /* The payer's turn first, then the press: a repeat finds line 1 taken, and
     so all of them (one transaction). */
  for (const key of payer.locks) {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
  }
  const done = await postedWith(client, hotelId, input.idempotencyKey ?? null);
  if (done) return { ok: true, id: done, roundOff: 0 };

  const receiptId = input.idempotencyKey ?? randomUUID();
  await client.query("savepoint several_ways");
  let id = "";
  let roundOff = 0;
  for (const [i, l] of ways.entries()) {
    const taken = await takeFolioPayment(client, hotelId, folioId, {
      ...one, method: labels[i], amount: l.amount as number,
      /* A line's own machine (330), else the payment's. */
      cardMachineId: typeof l.cardMachineId === "string" ? l.cardMachineId : one.cardMachineId,
      idempotencyKey: i === 0 ? input.idempotencyKey : null, receiptId,
    }, payer);
    if (!taken.ok) {
      await client.query("rollback to savepoint several_ways");
      return { ...taken, reason: `${labels[i]} ₹${inr(l.amount as number)}: ${taken.reason}` };
    }
    id ||= taken.id;
    roundOff = Math.round((roundOff + taken.roundOff) * 100) / 100;
  }
  await client.query("release savepoint several_ways");
  return { ok: true, id, roundOff };
}

const UUID =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

postings.post("/:code/stays/:id/payments", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as PaymentToTake & {
    /* Which bill, when the stay's is split (QA FI-2). Without it, the
       stay's first bill, as before. */
    folioId?: string;
    /* Several ways of paying, adding up to `amount` (2 December). */
    lines?: unknown;
  };

  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const stayId = c.req.param("id");

    const { rows: stay } = await client.query<{
      guest_id: string; group_id: string | null; foreign: boolean;
    }>(
      `select r.guest_id::text, r.group_id::text, g.nationality <> 'IN' as foreign
         from reservations r join guests g on g.id = r.guest_id
        where r.hotel_id = $1 and r.id = $2`,
      [hotelId, stayId]);
    if (!stay[0]) return refuse("Reservation not found.");

    if (body.folioId !== undefined && !UUID.test(String(body.folioId))) {
      return refuse("That bill is not on this stay.");
    }
    const { rows: bills } = await client.query<{ id: string }>(
      `select id::text from folios
        where hotel_id = $1 and reservation_id = $2 and ($3::uuid is null or id = $3::uuid)
        order by bill_to = 'company', opened_at, id limit 1`,
      [hotelId, stayId, body.folioId ?? null]);
    if (body.folioId && !bills[0]) return refuse("That bill is not on this stay.");

    const taken = await takePayment(client, hotelId, bills[0]?.id ?? null, {
      ...body, idempotencyKey: c.req.header("idempotency-key") ?? null,
    }, {
      /* The guest's turn, then the group's - always in that order, so two
         payments never wait on each other. */
      locks: [`payment-guest:${stay[0].guest_id}`,
              ...(stay[0].group_id ? [`payment-group:${stay[0].group_id}`] : [])],
      cashTaken: async () => {
        const { rows: cash } = await client.query<{ taken: string }>(
          "select app.cash_taken($1, $2::date)::text as taken",
          [stayId, await resolveDate(client, hotelId, body.businessDate)]);
        return Number(cash[0]!.taken);
      },
      foreign: stay[0].foreign,
      /* A named bill owes its own balance. Unnamed, the stay's, as the Settle
         dialog shows it: the guest's own bills only - not the nights the
         group's master bill carries for this stay (the owner's D27-226). */
      ...(body.folioId ? {} : {
        owed: async () => {
          const { rows: bill } = await client.query<{ balance: string }>(
            `${FOLIO_SELECT} having l.bill_stay = $2`, [hotelId, stayId]);
          return Number(bill[0]?.balance ?? 0);
        },
      }),
      openFolio: () => folioFor(client, hotelId, stayId),
      roundCash: true,
    });
    if (!taken.ok) return refuse(taken.reason, taken.needs);
    /* AN ADVANCE GETS ITS RECEIPT NUMBER (release 42, FIN-1; migration 315):
       money on a booking or a guest in house - none for "Bill to company" or
       after check-out. The same number again on a repeat press. */
    const { rows: [receipt] } = await client.query<{ number: string | null }>(
      "select app.issue_advance_receipt($1::bigint) as number", [taken.id]);
    return { ok: true, data: { id: taken.id, roundOff: taken.roundOff, receipt: receipt?.number ?? null } };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Settle a group's master bill (the owner's D27-305 (10)) ─────────────
   The group's page takes a payment on its open master bill ("Host pays",
   056) through the stay's own door, in any of the hotel's ways of paying.
   "Bill to company" sends it to the City ledger of the company the master
   is addressed to (its company since D27-305; none - refused, there is no
   account to send it to), counted against that company's credit limit
   across the group (D27-279); the owner, an administrator or the GM may
   allow it with a reason, as a charge on a stay is (D27-275). The group's
   payments take the group's turn, as its rooms' do. Cash counts the
   group's bills, the master's and its rooms' (D25-40, "its group"). */
postings.post("/:code/groups/:id/payments", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as PaymentToTake & { overLimitReason?: string; lines?: unknown };

  const result = await withSession(c.get("subject"), async (client): Promise<Outcome | null> => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const groupId = c.req.param("id");
    if (!UUID.test(groupId)) return refuse("No such group.");

    const { rows: [master] } = await client.query<{
      id: string; company_id: string | null; name: string; foreign: boolean;
    }>(
      `select f.id::text, f.company_id::text, g.name,
              coalesce((select gu.nationality <> 'IN' from reservations r
                          join guests gu on gu.id = r.guest_id
                         where r.id = app.group_lead(g.id)), false) as foreign
         from folios f join reservation_groups g on g.id = f.group_id
        where f.hotel_id = $1 and f.group_id = $2 and f.status = 'open'`,
      [hotelId, groupId]);
    if (!master) return refuse("This group has no host account to settle.");

    const taken = await takePayment(client, hotelId, master.id, {
      ...body, idempotencyKey: c.req.header("idempotency-key") ?? null,
    }, {
      locks: [`payment-group:${groupId}`],
      cashTaken: async () => Number((await client.query<{ n: string }>(
        `select coalesce(sum(p.amount), 0)::text as n
           from payments p
           join folio_postings fp on fp.id = p.posting_id
           join folios f on f.id = fp.folio_id
          where p.method = 'cash'
            and not exists (select 1 from folio_postings x where x.reverses_id = fp.id)
            and (f.group_id = $1
                 or f.reservation_id in (select r.id from reservations r where r.group_id = $1))`,
        [groupId])).rows[0]!.n),
      foreign: master.foreign,
      check: async (method, amount) => {
        if (method !== "city_ledger") return null;
        if (!master.company_id) {
          return { reason: `${master.name} is not billed to a company, so its bill cannot go to `
            + "the city ledger. Take the payment another way." };
        }
        return overCreditLimit(client, hotelId, master.company_id, amount,
          { reason: body.overLimitReason, title: `${master.name}, the host's bill` });
      },
      /* It carries room nights: cash to the rupee, as a room bill (D27-337 (c)). */
      roundCash: true,
    });
    return taken.ok ? { ok: true, data: { id: taken.id, roundOff: taken.roundOff } }
      : refuse(taken.reason, taken.needs);
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});
