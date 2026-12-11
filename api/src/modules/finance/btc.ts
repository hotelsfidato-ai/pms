import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { businessDateFor } from "../../businessDate.ts";
import { inr } from "../../reportRender.ts";
import { STANDING_INVOICE } from "./folios.ts";
import { COMPANY_PAYMENT_METHODS } from "./companyPayments.ts";

/* ══════════════════════════════════════════════════════════════════
   BTC - BILLS SENT TO A COMPANY, SETTLED BILL BY BILL
   (the owner, 8-10 December: BT-1, BT-2; migration 312)

   A bill is a transfer to the City ledger ("Bill to company"). Accounts
   records the company's payment against the bills it pays - all of one,
   part of another - with the TDS the company kept back on each, typed
   (section and amount; the PMS works out nothing). Paid + TDS settles a
   bill. The payment itself is still a row of company_payments (189), so
   Company accounts, the City ledger, the day book and Tally read it as
   before; a payment recorded before 312 is "not matched to a bill" until
   accounts match it here.

   Who may: roleGate's - seeing it is Company accounts' (`invoice` view),
   recording a payment `payment` create, as on Company accounts.
   Every refusal before the first write (MEMORY 243); 312's guard refuses
   the same under a lock, for two people at once.
   ══════════════════════════════════════════════════════════════════ */

export const btc = new Hono<{ Variables: { subject: string } }>();

/** The TDS sections a company may deduct under (BT-2): contract work (194C),
    commission (194H), rent (194I), professional or technical fees (194J). */
export const TDS_SECTIONS = ["194C", "194H", "194I", "194J"] as const;

const refuse = (reason: string) => ({ ok: false as const, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const paise = (n: number) => Math.round(n * 100);
const isPaise = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

/* 312's guard said it in words: a race the checks above it could not see. */
const dbRefusal = (err: unknown) => {
  const e = err as { code?: string; message?: string };
  if (e.code === "23514" && e.message && !e.message.includes("violates")) return refuse(e.message);
  throw err;
};

/* A payment's live lines: its payment not reversed. */
const LIVE_LINE = "not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)";

/* Every bill sent to an account: the City ledger's transfers (reports'
   cityLedgerMoves names the account the same way), with what standing
   payments put on each. */
const BILLS = `
  select fp.id::text, fp.business_date::text as date, g.full_name as guest,
         app.stay_room(r.id) as room, r.reference,
         coalesce(fc.name, app.booking_source_label(bs.name, rc.name, r.source)) as account,
         coalesce(fc.id, rc.id)::text as company_id,
         (case when coalesce(fc.id, rc.id) is null then r.booking_source_id end)::text as source_id,
         ${STANDING_INVOICE} as invoice,
         (-fp.amount)::text as amount,
         coalesce((select sum(a.amount) from company_payment_bills a where a.posting_id = fp.id and ${LIVE_LINE}), 0)::text as received,
         coalesce((select sum(a.tds_amount) from company_payment_bills a where a.posting_id = fp.id and ${LIVE_LINE}), 0)::text as tds,
         ($2::date - fp.business_date) as age, false as opening
    from folio_postings fp
    join payments p on p.posting_id = fp.id and p.method = 'city_ledger'
    join folios f on f.id = fp.folio_id
    left join reservations r on r.id = coalesce(fp.reservation_id, f.reservation_id)
    left join companies fc on fc.id = f.company_id
    left join companies rc on rc.id = r.company_id
    left join booking_sources bs on bs.id = r.booking_source_id
    left join guests g on g.id = r.guest_id
   where fp.hotel_id = $1 and fp.category = 'payment'
     and fp.reverses_id is null
     and not exists (select 1 from folio_postings x where x.reverses_id = fp.id)`;

/* A COMPANY'S OPENING BILLS (release 42, FIN-3; migration 316): its unpaid
   bills from before Fidato, listed and paid like the bills above. Their id is
   the opening bill's (a uuid), a transfer's is its line's (digits). */
const OPENING = `
  select o.id::text, o.bill_date::text as date, null::text as guest, null::text as room, o.reference,
         co.name as account, co.id::text as company_id, null::text as source_id, null::text as invoice,
         o.amount::text as amount,
         coalesce((select sum(a.amount) from company_payment_bills a where a.opening_bill_id = o.id and ${LIVE_LINE}), 0)::text as received,
         coalesce((select sum(a.tds_amount) from company_payment_bills a where a.opening_bill_id = o.id and ${LIVE_LINE}), 0)::text as tds,
         ($2::date - o.bill_date) as age, true as opening
    from company_opening_bills o join companies co on co.id = o.company_id
   where o.hotel_id = $1 and o.reverses_id is null
     and not exists (select 1 from company_opening_bills x where x.reverses_id = o.id)`;

type BillRow = {
  id: string; date: string; guest: string | null; room: string | null; reference: string | null;
  account: string | null; company_id: string | null; source_id: string | null; invoice: string | null;
  amount: string; received: string; tds: string; age: number; opening: boolean;
};

btc.get("/:code/btc", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const businessDate = await businessDateFor(client, hotelId);
    const { rows: bills } = await client.query<BillRow>(
      `select * from (${BILLS} union all ${OPENING}) b order by b.date, b.opening desc, b.id`, [hotelId, businessDate]);

    const { rows: lines } = await client.query<{
      posting_id: string; payment_id: string; received_on: string; method: string; reference: string | null;
      amount: string; tds_section: string | null; tds_amount: string | null;
    }>(
      `select coalesce(a.posting_id::text, a.opening_bill_id::text) as posting_id, a.payment_id::text, cp.received_on::text, cp.method, cp.reference,
              a.amount::text, a.tds_section, a.tds_amount::text
         from company_payment_bills a join company_payments cp on cp.id = a.payment_id
        where a.hotel_id = $1 and ${LIVE_LINE}
        order by cp.received_on, a.recorded_at`, [hotelId]);

    const { rows: unmatched } = await client.query<{
      id: string; account: string; company_id: string | null; source_id: string | null;
      received_on: string; method: string; reference: string | null; amount: string; left: string;
    }>(
      `select cp.id::text, coalesce(co.name, bs.name) as account, cp.company_id::text,
              cp.booking_source_id::text as source_id, cp.received_on::text, cp.method, cp.reference,
              cp.amount::text,
              (cp.amount - coalesce((select sum(a.amount) from company_payment_bills a where a.payment_id = cp.id), 0))::text as left
         from company_payments cp
         left join companies co on co.id = cp.company_id
         left join booking_sources bs on bs.id = cp.booking_source_id
        where cp.hotel_id = $1 and cp.reverses_id is null
          and not exists (select 1 from company_payments r where r.reverses_id = cp.id)
          and cp.amount > coalesce((select sum(a.amount) from company_payment_bills a where a.payment_id = cp.id), 0)
        order by cp.received_on, cp.recorded_at`, [hotelId]);

    return {
      businessDate,
      methods: COMPANY_PAYMENT_METHODS,
      sections: TDS_SECTIONS,
      bills: bills.map((b) => {
        const left = (paise(Number(b.amount)) - paise(Number(b.received)) - paise(Number(b.tds))) / 100;
        return {
          id: b.id, opening: b.opening, date: b.date, guest: b.guest, room: b.room, reference: b.reference,
          account: b.account ?? "-", companyId: b.company_id, bookingSourceId: b.source_id, invoice: b.invoice,
          amount: Number(b.amount), received: Number(b.received), tds: Number(b.tds), left, age: b.age,
          state: left <= 0 ? "paid" : Number(b.received) + Number(b.tds) > 0 ? "part" : "open",
          payments: lines.filter((l) => l.posting_id === b.id).map((l) => ({
            paymentId: l.payment_id, receivedOn: l.received_on,
            method: COMPANY_PAYMENT_METHODS[l.method] ?? l.method, reference: l.reference,
            amount: Number(l.amount),
            tds: l.tds_section ? { section: l.tds_section, amount: Number(l.tds_amount) } : null,
          })),
        };
      }),
      unmatched: unmatched.map((u) => ({
        id: u.id, account: u.account, companyId: u.company_id, bookingSourceId: u.source_id,
        receivedOn: u.received_on, method: COMPANY_PAYMENT_METHODS[u.method] ?? u.method,
        reference: u.reference, amount: Number(u.amount), left: Number(u.left),
      })),
    };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

/* ── What each bill takes, read and checked before anything is written ── */

type Line = { id: string; amount: number; tds: { section: string; amount: number } | null };

function linesOf(raw: unknown): Line[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "Choose the bills this payment is for.";
  const out: Line[] = [];
  for (const x of raw as { id?: unknown; amount?: unknown; tdsSection?: unknown; tdsAmount?: unknown }[]) {
    if (typeof x?.id !== "string" || !(/^\d+$/.test(x.id) || UUID.test(x.id))) return "That bill is not on record.";
    if (out.some((l) => l.id === x.id)) return "Each bill once: put its amounts on one line.";
    const amount = x.amount ?? 0;
    if (!isPaise(amount)) return "An amount is in rupees and paise, not below zero.";
    const hasTds = x.tdsSection !== undefined && x.tdsSection !== null && x.tdsSection !== "";
    if (hasTds !== (x.tdsAmount !== undefined && x.tdsAmount !== null)) {
      return "TDS is its section and its amount: both, or neither.";
    }
    if (hasTds && !TDS_SECTIONS.includes(x.tdsSection as (typeof TDS_SECTIONS)[number])) {
      return `Pick the TDS section: ${TDS_SECTIONS.join(", ")}.`;
    }
    if (hasTds && !(isPaise(x.tdsAmount) && (x.tdsAmount as number) > 0)) {
      return "Type the TDS amount the company deducted: more than zero.";
    }
    if (amount === 0 && !hasTds) return "Each bill chosen takes an amount, or its TDS.";
    out.push({ id: x.id, amount, tds: hasTds ? { section: x.tdsSection as string, amount: x.tdsAmount as number } : null });
  }
  return out;
}

/** Each line against its bill, as the guard will see it: a refusal, or null. */
async function billsProblem(
  client: Client, hotelId: string, lines: Line[],
  account: { companyId: string | null; bookingSourceId: string | null },
): Promise<string | null> {
  const ids = (uuid: boolean) => lines.filter((l) => UUID.test(l.id) === uuid).map((l) => l.id);
  const { rows } = await client.query<BillRow>(
    `${BILLS} and fp.id = any($3::bigint[]) union all ${OPENING} and o.id = any($4::uuid[])`,
    [hotelId, "1970-01-01", ids(false), ids(true)]);
  for (const l of lines) {
    const b = rows.find((r) => r.id === l.id);
    if (!b) return "That bill is not on record: it was reversed, or it is not a bill sent to a company.";
    if (b.company_id !== account.companyId || b.source_id !== account.bookingSourceId) {
      return `The bill of ${b.date} was sent to ${b.account ?? "another account"}, not this one.`;
    }
    const left = paise(Number(b.amount)) - paise(Number(b.received)) - paise(Number(b.tds));
    if (paise(l.amount) + paise(l.tds?.amount ?? 0) > left) {
      return `The bill of ${b.date} (${b.guest ?? "no guest"}) has ₹${inr(left / 100)} left: `
        + "the payment and the TDS on it are more than that.";
    }
  }
  return null;
}

async function writeLines(client: Client, hotelId: string, paymentId: string, lines: Line[]) {
  for (const l of lines) {
    await client.query(
      `insert into company_payment_bills
         (hotel_id, payment_id, posting_id, opening_bill_id, amount, tds_section, tds_amount, recorded_by)
       values ($1, $2::uuid, $3::bigint, $4::uuid, $5, $6, $7, app.current_user_id())`,
      [hotelId, paymentId, UUID.test(l.id) ? null : l.id, UUID.test(l.id) ? l.id : null,
       l.amount.toFixed(2), l.tds?.section ?? null, l.tds ? l.tds.amount.toFixed(2) : null]);
  }
}

/* ── A company's payment, against chosen bills ───────────────────── */

btc.post("/:code/btc/payments", async (c) => {
  type Body = {
    companyId?: string; bookingSourceId?: string; receivedOn?: string; method?: string;
    reference?: string; note?: string; bills?: unknown;
  };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const companyId = input.companyId || null;
  const sourceId = input.bookingSourceId || null;
  if ((companyId === null) === (sourceId === null)) return c.json(refuse("Which company or booking site paid? Choose one account."), 409);
  if (![companyId, sourceId].every((x) => x === null || UUID.test(x))) return c.json(refuse("That account is not on record."), 409);
  if (!input.receivedOn || !ISO.test(input.receivedOn)) return c.json(refuse("On what date did the money reach the hotel?"), 409);
  if (!input.method || !COMPANY_PAYMENT_METHODS[input.method]) {
    return c.json(refuse("How was it paid - bank transfer, cheque, UPI or card?"), 409);
  }
  const lines = linesOf(input.bills);
  if (typeof lines === "string") return c.json(refuse(lines), 409);
  const total = lines.reduce((t, l) => t + paise(l.amount), 0);
  if (total <= 0) return c.json(refuse("How much was paid? TDS alone is not a payment."), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (input.receivedOn! > await businessDateFor(client, hotelId)) {
      return refuse("A payment cannot be dated after today's business date.");
    }
    const problem = await billsProblem(client, hotelId, lines, { companyId, bookingSourceId: sourceId });
    if (problem) return refuse(problem);

    const { rows } = await client.query<{ id: string }>(
      `insert into company_payments (hotel_id, company_id, booking_source_id, amount, received_on,
                                     method, reference, note, recorded_by)
       values ($1, $2::uuid, $3::uuid, $4, $5::date, $6, nullif($7, ''), nullif($8, ''), app.current_user_id())
       returning id::text`,
      [hotelId, companyId, sourceId, (total / 100).toFixed(2), input.receivedOn, input.method,
       input.reference?.trim() ?? "", input.note?.trim() ?? ""]);
    await writeLines(client, hotelId, rows[0]!.id, lines);
    return { ok: true as const, id: rows[0]!.id, amount: total / 100 };
  }).catch(dbRefusal);
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── A payment recorded before, matched to bills ─────────────────── */

btc.post("/:code/btc/payments/:id/match", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json(refuse("No such payment."), 409);
  const input = await c.req.json<{ bills?: unknown }>().catch(() => ({}) as { bills?: unknown });
  const lines = linesOf(input.bills);
  if (typeof lines === "string") return c.json(refuse(lines), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [p] } = await client.query<{
      company_id: string | null; source_id: string | null; reversal: boolean; reversed: boolean; left: string;
    }>(
      `select cp.company_id::text, cp.booking_source_id::text as source_id, cp.reverses_id is not null as reversal,
              exists (select 1 from company_payments r where r.reverses_id = cp.id) as reversed,
              (cp.amount - coalesce((select sum(a.amount) from company_payment_bills a where a.payment_id = cp.id), 0))::text as left
         from company_payments cp where cp.id = $1::uuid and cp.hotel_id = $2`, [id, hotelId]);
    if (!p) return refuse("No such payment.");
    if (p.reversal || p.reversed) return refuse("This payment was reversed; nothing is matched to it.");
    const total = lines.reduce((t, l) => t + paise(l.amount), 0);
    if (total > paise(Number(p.left))) {
      return refuse(`This payment has ₹${inr(Number(p.left))} not matched to a bill; the bills chosen take more.`);
    }
    const problem = await billsProblem(client, hotelId, lines, { companyId: p.company_id, bookingSourceId: p.source_id });
    if (problem) return refuse(problem);
    await writeLines(client, hotelId, id, lines);
    return { ok: true as const };
  }).catch(dbRefusal);
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ══════════════════════════════════════════════════════════════════
   CORRECT HOW IT WAS PAID: TO THE COMPANY (the owner, 10 December)

   A closed bill whose payment was typed as cash (or another way) when it
   was really billed to the company. The ledger is append-only and the
   payment's day may be closed, so nothing is changed: two lines are added,
   dated today, in one transaction -
     * the payment taken back (+amount, its own payments row of the same
       way), so the methods report, the drawer, the day book and Tally see
       the money go back out today; the wrong payment and its day stay;
     * a transfer to the City ledger (-amount, "Bill to company"), which
       BTC lists as an open bill of the company's.
   The bill stays at ₹0 and closed; its tax invoice is not touched. Who and
   when are the lines' own (posted_by, created_at; the payments rows are
   in the audit trail); the reason is on the line taken back. The owner,
   an Admin or the GM (roleGate, as Change how it was paid). 312 refuses a
   second correction of one payment, and reversing either side.
   ══════════════════════════════════════════════════════════════════ */

btc.post("/:code/stays/:id/payments/:postingId/to-company", async (c) => {
  const input = await c.req.json<{ amount?: unknown; reason?: unknown }>().catch(() => ({}) as { amount?: unknown; reason?: unknown });
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason || reason.length > 300) return c.json(refuse("Say why it is corrected. It stays on the bill, on the line taken back."), 409);
  if (!isPaise(input.amount) || input.amount <= 0) return c.json(refuse("Type the payment's amount."), 409);
  const stayId = c.req.param("id");
  const postingId = c.req.param("postingId");
  if (!UUID.test(stayId) || !/^\d+$/.test(postingId)) return c.json(refuse("No such payment on this bill."), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [p] } = await client.query<{
      folio_id: string; amount: string; payment_id: string; kind: string; label: string; round_off: string;
      status: string; company: string | null; reversal: boolean; reversed: boolean; moved: boolean;
    }>(
      `select fp.folio_id::text, (-fp.amount)::text as amount, pay.id::text as payment_id, pay.method as kind,
              coalesce(pay.method_label, pay.method) as label, pay.round_off::text, f.status, co.name as company,
              fp.reverses_id is not null as reversal,
              exists (select 1 from folio_postings x where x.reverses_id = fp.id) as reversed,
              exists (select 1 from folio_postings x where x.source_type = 'to_company' and x.source_id = pay.id) as moved
         from folio_postings fp
         join folios f on f.id = fp.folio_id
         join reservations r on r.id = f.reservation_id
         join payments pay on pay.posting_id = fp.id
         left join companies co on co.id = coalesce(f.company_id, r.company_id)
        where f.hotel_id = $1 and f.reservation_id = $2::uuid and fp.id = $3::bigint and fp.category = 'payment'`,
      [hotelId, stayId, postingId]);
    if (!p) return refuse("No such payment on this bill.");
    if (p.moved) return refuse("This payment was moved to the company's bill already.");
    if (p.reversal || p.reversed) return refuse("This payment is reversed already: there is nothing to move.");
    if (p.kind === "city_ledger") return refuse("This is billed to the company already.");
    if (!(Number(p.amount) > 0)) return refuse("This line is not money taken.");
    if (p.status !== "closed") {
      return refuse("This bill is still open. Reverse the payment and settle it Bill to company instead.");
    }
    if (!p.company) return refuse("This bill has no company to send it to. Only a company's bill is corrected this way.");
    if (paise(input.amount as number) !== paise(Number(p.amount))) {
      return refuse(`The amount is the payment's own, ₹${inr(Number(p.amount))}: the whole payment is moved, never a part.`);
    }

    const amount = Number(p.amount).toFixed(2);
    const today = await businessDateFor(client, hotelId);
    const { rows: [back] } = await client.query<{ id: string }>(
      `insert into folio_postings
         (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount, source_type, source_id)
       values ($1, $2::uuid, $3::date, 'payment', $4, $5, 0, 0, 'to_company', $6::uuid)
       returning id::text`,
      [hotelId, p.folio_id, today, `Taken back - ${p.label}, billed to ${p.company} instead (why: ${reason})`,
       amount, p.payment_id]);
    await client.query(
      `insert into payments (hotel_id, posting_id, method, method_label, amount, round_off)
       values ($1, $2::bigint, $3, $4, $5, $6)`,
      [hotelId, back!.id, p.kind, p.label, `-${amount}`, (-Number(p.round_off)).toFixed(2)]);
    const { rows: [sent] } = await client.query<{ id: string }>(
      `insert into folio_postings
         (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
       values ($1, $2::uuid, $3::date, 'payment', 'Transferred to city ledger', $4, 0, 0)
       returning id::text`,
      [hotelId, p.folio_id, today, `-${amount}`]);
    await client.query(
      `insert into payments (hotel_id, posting_id, method, method_label, amount)
       values ($1, $2::bigint, 'city_ledger', 'Bill to company', $3)`,
      [hotelId, sent!.id, amount]);
    return { ok: true as const, id: sent!.id };
  }).catch(dbRefusal);
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});
