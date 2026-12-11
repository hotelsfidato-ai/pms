import { Hono } from "hono";
import { withSession, type Session } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { inr } from "../../reportRender.ts";
import { roleAt } from "./deposits.ts";

/* ══════════════════════════════════════════════════════════════════
   A DISCOUNT AT CHECK-OUT, BY THE DESK (release 42, lane FIN item 2;
   migration 315)

   Hill Top's desk gave a discount on the lodging bill from a reason list,
   up to a limit. Here: a reason list and a cap % per hotel (Settings,
   Money, "Discount at check-out"; the cap starts at 10, the desk's fixed
   cap until now). A percentage of the stay's ROOM charges, as posted:

     up to the cap      the desk gives it, with a reason (counted with what
                        the desk already gave this stay)
     above the cap      a request to the GM, through the approvals the front
                        desk already asks by (kind 'stay_request'); approving
                        DOES it, as the GM, with every check asked again
     owner, Admin, GM   give any, with a reason

   It posts as discount lines, one per bill and GST rate, each carrying its
   rate (015: the tax follows the line's rate), so the tax invoice states
   the room charges less the discount. BEFORE a tax invoice only: a stay
   with a standing tax invoice is refused; after one, the correction is a
   credit note. Every refusal before the first write (MEMORY 243).

   GET  /:code/stays/:id/discount     the cap, the reasons, what was given, what waits
   POST /:code/stays/:id/discount     { percent, reason, note? } - given, or asked
   GET  /:code/discount-rules         the cap and the reasons (Settings)
   PUT  /:code/discount-rules         { cap, reasons } - the owner, an Admin, the GM
   ══════════════════════════════════════════════════════════════════ */

export const deskDiscount = new Hono<{ Variables: { subject: string } }>();

type No = { ok: false; reason: string };
const refuse = (reason: string): No => ({ ok: false, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const THE_THREE = ["owner", "admin", "gm"];

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

/* The stay's standing room charges, per bill and rate (the loyalty
   redemption's grouping, 213): what a percentage is taken of. */
const ROOM_GROUPS = `
  select fp.folio_id, fp.tax_rate, sum(fp.amount) as net
    from folio_postings fp join folios f on f.id = fp.folio_id
   where f.reservation_id = $1::uuid and fp.category = 'room'
     and fp.reverses_id is null
     and not exists (select 1 from folio_postings x where x.reverses_id = fp.id)
   group by fp.folio_id, fp.tax_rate
  having sum(fp.amount) > 0`;

/** What the stay stands at: its status, the room charges, the % the desk
    and the GM gave so far (standing lines only), what waits, an invoice. */
async function standing(client: Client, hotelId: string, stayId: string) {
  const { rows: [s] } = await client.query<{
    status: string; guest: string; room: string | null; reference: string;
    room_charges: string; given: string; pending: string | null; invoice: string | null;
    cap: string; reasons: string[];
  }>(
    `select r.status, g.full_name as guest, app.stay_room(r.id) as room, r.reference,
            coalesce((select sum(net) from (${ROOM_GROUPS}) t), 0)::text as room_charges,
            coalesce((select sum(d.percent) from bill_discounts d
                       where d.reservation_id = r.id and d.status in ('given', 'approved')
                         and exists (select 1 from folio_postings fp
                                      where fp.source_type = 'bill_discount' and fp.source_id = d.id
                                        and not exists (select 1 from folio_postings x where x.reverses_id = fp.id))), 0)::text as given,
            (select d.percent::text || '% - ' || d.reason from bill_discounts d
              where d.reservation_id = r.id and d.status = 'pending') as pending,
            (select i.number from invoices i join folios f on f.id = i.folio_id
              where f.reservation_id = r.id and i.credits_id is null
                and not exists (select 1 from invoices cn where cn.credits_id = i.id)
              limit 1) as invoice,
            h.desk_discount_cap::text as cap, h.discount_reasons as reasons
       from reservations r join guests g on g.id = r.guest_id join hotels h on h.id = r.hotel_id
      where r.hotel_id = $2 and r.id = $1::uuid`, [stayId, hotelId]);
  return s ?? null;
}
type Standing = NonNullable<Awaited<ReturnType<typeof standing>>>;

/** Why this discount may not be given now, or null. Reads only. */
function problemOf(s: Standing, percent: number, reason: string): string | null {
  if (s.status !== "checked_in") return "A discount at check-out is given while the guest is in the house.";
  if (s.invoice) {
    return `This stay has tax invoice ${s.invoice}. A discount goes on the bill before its tax invoice, never after: `
      + "the invoice is corrected with a credit note.";
  }
  if (!s.reasons.includes(reason)) return "Pick the reason from the hotel's list.";
  if (!(Number(s.room_charges) > 0)) return "There are no room charges on this bill yet to take a discount off.";
  if (Number(s.given) + percent > 100) {
    return `${Number(s.given)}% has been given on this stay already: no more than 100% in all.`;
  }
  return null;
}

const percentOf = (raw: unknown): number | null => {
  const n = typeof raw === "number" ? raw : Number.NaN;
  return Number.isFinite(n) && n > 0 && n <= 100 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : null;
};

/** The discount's lines: a share of each bill's room charges at its rate. */
async function postLines(client: Client, hotelId: string, stayId: string, discountId: string,
  percent: number, reason: string, key: string | null): Promise<number> {
  const { rows: groups } = await client.query<{ folio_id: string; tax_rate: string; net: string }>(
    ROOM_GROUPS, [stayId]);
  let total = 0;
  for (const [i, g] of groups.entries()) {
    const off = Math.round(Number(g.net) * percent) / 100;
    if (off <= 0) continue;
    total += off;
    await client.query(
      `insert into folio_postings
         (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount,
          source_type, source_id, idempotency_key)
       values ($1, $2::uuid, app.business_date($1), 'discount', $3, $4::numeric, $5::numeric,
               round($4::numeric * $5::numeric / 100.0, 2), 'bill_discount', $6::uuid, $7::uuid)`,
      [hotelId, g.folio_id, `Discount ${percent}%: ${reason}`, (-off).toFixed(2), g.tax_rate, discountId,
       i === 0 ? key : null]);
  }
  return Math.round(total * 100) / 100;
}

deskDiscount.get("/:code/stays/:id/discount", async (c) => {
  const stayId = c.req.param("id");
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId || !UUID.test(stayId)) return null;
    const s = await standing(client, hotelId, stayId);
    if (!s) return null;
    const role = await roleAt(client, hotelId);
    return {
      cap: Number(s.cap), reasons: s.reasons, roomCharges: Number(s.room_charges),
      given: Number(s.given), pending: s.pending, invoice: s.invoice,
      /* The owner, an Admin and the GM give any; everybody else up to the cap. */
      anyAmount: role !== null && THE_THREE.includes(role),
    };
  });
  return body ? c.json(body) : c.json({ error: "No such stay." }, 404);
});

deskDiscount.post("/:code/stays/:id/discount", async (c) => {
  const input = await c.req.json<{ percent?: unknown; reason?: unknown; note?: unknown }>()
    .catch(() => ({}) as { percent?: unknown; reason?: unknown; note?: unknown });
  const percent = percentOf(input.percent);
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 300) : null;
  const stayId = c.req.param("id");
  if (percent === null) return c.json(refuse("A discount is a percentage above 0 and at most 100."), 409);
  if (!reason) return c.json(refuse("Say why: pick the reason."), 409);
  const key = c.req.header("idempotency-key") ?? null;

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId || !UUID.test(stayId)) return null;
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`bill-discount:${stayId}`]);
    if (key && UUID.test(key)) {
      const { rows: done } = await client.query("select 1 from folio_postings where hotel_id = $1 and idempotency_key = $2::uuid", [hotelId, key]);
      if (done.length) return { ok: true as const, given: true };
    }
    const s = await standing(client, hotelId, stayId);
    if (!s) return null;
    const problem = problemOf(s, percent, reason);
    if (problem) return refuse(problem);
    if (s.pending) return refuse(`A discount for this stay is with the GM already (${s.pending}).`);

    const role = await roleAt(client, hotelId);
    const cap = Number(s.cap);
    if ((role !== null && THE_THREE.includes(role)) || Number(s.given) + percent <= cap) {
      const { rows: [d] } = await client.query<{ id: string }>(
        `insert into bill_discounts (hotel_id, reservation_id, percent, reason, note, status, requested_by)
         values ($1, $2::uuid, $3, $4, $5, 'given', $6) returning id::text`,
        [hotelId, stayId, percent, reason, note, session.staffId]);
      const amount = await postLines(client, hotelId, stayId, d!.id, percent, reason, key && UUID.test(key) ? key : null);
      return { ok: true as const, given: true, amount };
    }

    /* ABOVE THE CAP: the GM decides. Somebody must be there to, or nothing is
       written (MEMORY 243). */
    const { rows: [rule] } = await client.query(
      "select 1 from approval_rules where hotel_id = $1 and kind = 'stay_request' and is_active", [hotelId]);
    if (!rule) return refuse(`Above ${cap}% the GM approves, and nobody is set to approve at this hotel. Call the GM.`);
    const estimate = Math.round(Number(s.room_charges) * percent) / 100;
    const { rows: [d] } = await client.query<{ id: string }>(
      `insert into bill_discounts (hotel_id, reservation_id, percent, reason, note, status, requested_by)
       values ($1, $2::uuid, $3, $4, $5, 'pending', $6) returning id::text`,
      [hotelId, stayId, percent, reason, note, session.staffId]);
    const summary = `Discount ${percent}% at check-out (about ₹${inr(estimate)} before GST) - ${s.guest}, `
      + `room ${s.room ?? "-"}, ${s.reference}. Why: ${reason}${note ? `, ${note}` : ""}`;
    const { rows: [a] } = await client.query<{ id: string | null }>(
      "select app.request_approval($1, 'stay_request', 'bill_discounts', $2::uuid, $3, $4, $5)::text as id",
      [hotelId, d!.id, summary, estimate, session.staffId]);
    if (!a?.id) throw new Error("A discount request was written with no approval: the rule went away under it.");
    await client.query("update bill_discounts set approval_id = $2::uuid where id = $1::uuid", [d!.id, a.id]);
    return { ok: true as const, given: false, asked: true };
  });
  if (!result) return c.json({ error: "No such stay." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/** The GM approves a discount the desk asked for: done as the GM, with the
    checks asked again now (routes/approvals.ts calls this through the front
    door before marking the approval). A refusal leaves both waiting. */
export async function performBillDiscount(
  client: Client, session: Session, hotelId: string, id: string,
): Promise<{ ok: true } | No> {
  const { rows: [d] } = await client.query<{ reservation_id: string; percent: string; reason: string; status: string }>(
    `select reservation_id::text, percent::text, reason, status from bill_discounts
      where id::text = $1 and hotel_id = $2 for update`, [id, hotelId]);
  if (!d) return refuse("No such request.");
  if (d.status !== "pending") return refuse(`This request was ${d.status} already.`);
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`bill-discount:${d.reservation_id}`]);
  const s = await standing(client, hotelId, d.reservation_id);
  if (!s) return refuse("No such stay.");
  const problem = problemOf(s, Number(d.percent), d.reason);
  if (problem) return refuse(problem);
  await client.query(
    "update bill_discounts set status = 'approved', decided_by = $2, decided_at = now() where id::text = $1",
    [id, session.staffId]);
  await postLines(client, hotelId, d.reservation_id, id, Number(d.percent), d.reason, null);
  return { ok: true };
}

/** The GM says no: the request is refused with the note. */
export async function rejectBillDiscount(client: Client, session: Session, id: string, note: string): Promise<void> {
  await client.query(
    `update bill_discounts set status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3
      where id::text = $1 and status = 'pending'`, [id, session.staffId, note]);
}

/* ── Settings: the cap and the reasons ───────────────────────────── */

deskDiscount.get("/:code/discount-rules", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const { rows: [h] } = await client.query<{ cap: string; reasons: string[] }>(
      "select desk_discount_cap::text as cap, discount_reasons as reasons from hotels where code = upper($1) and is_active",
      [c.req.param("code")]);
    return h ? { cap: Number(h.cap), reasons: h.reasons } : null;
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

deskDiscount.put("/:code/discount-rules", async (c) => {
  const input = await c.req.json<{ cap?: unknown; reasons?: unknown }>().catch(() => ({}) as { cap?: unknown; reasons?: unknown });
  const cap = percentOf(input.cap);
  if (cap === null) return c.json(refuse("The cap is a percentage above 0 and at most 100."), 409);
  const reasons = Array.isArray(input.reasons)
    ? [...new Set(input.reasons.filter((r): r is string => typeof r === "string").map((r) => r.trim()).filter(Boolean))]
    : [];
  if (reasons.length === 0) return c.json(refuse("Keep at least one reason: a discount is never given without one."), 409);
  if (reasons.some((r) => r.length > 100)) return c.json(refuse("A reason is at most 100 letters."), 409);
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    await client.query("update hotels set desk_discount_cap = $2, discount_reasons = $3 where id = $1",
      [hotelId, cap, reasons]);
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result);
});
