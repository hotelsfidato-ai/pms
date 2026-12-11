import { Hono } from "hono";
import { withSession } from "../../auth.ts";

/* ══════════════════════════════════════════════════════════════════
   THE ADVANCE RECEIPT (release 42, lane FIN item 1; migration 315)

   Money taken on a booking or a guest in house gets a receipt number from
   its own series (ADV/5EL/2026-27/0001) when it is taken (postings.ts, the
   payment route). This reads one receipt to print, by any of its payment
   lines: a payment taken in several ways is one receipt with a line each.
   A plain receipt of money - no tax is worked out on it; whether a GST
   receipt voucher (rule 50) is needed for an advance on a room is the CA's.
   Whoever may read bills (roleGate), as the refund receipt.
   ══════════════════════════════════════════════════════════════════ */

export const receipts = new Hono<{ Variables: { subject: string } }>();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

receipts.get("/:code/stays/:id/receipts/:postingId", async (c) => {
  const stayId = c.req.param("id");
  const postingId = c.req.param("postingId");
  const result = await withSession(c.get("subject"), async (client) => {
    const { rows: [hotel] } = await client.query<{ id: string }>(
      "select id::text from hotels where code = upper($1) and is_active", [c.req.param("code")]);
    if (!hotel) return null;
    if (!UUID.test(stayId) || !/^\d+$/.test(postingId)) return { receipt: null };
    /* The receipt this line belongs to: its own, or its payment's first line's. */
    const { rows: [r] } = await client.query<Record<string, string | null>>(
      `with line as (
         select p.posting_id, p.receipt_id from payments p
           join folio_postings fp on fp.id = p.posting_id
           join folios f on f.id = fp.folio_id
          where fp.hotel_id = $1 and f.reservation_id = $2::uuid and fp.id = $3::bigint)
       select ar.id::text, ar.number, ar.posting_id::text as first, fp.business_date::text as date,
              to_char(ar.issued_at at time zone h.timezone, 'YYYY-MM-DD"T"HH24:MI') as at,
              app.posted_by_name(ar.posting_id) as taken_by,
              g.full_name as guest, res.reference as booking, app.stay_room(res.id) as room,
              to_char(res.check_in, 'YYYY-MM-DD') as check_in, to_char(res.check_out, 'YYYY-MM-DD') as check_out,
              h.name as hotel, h.address_line as address, h.city, h.state, h.phone, h.gstin,
              nullif(btrim(h.legal_name), '') as legal_name
         from line
         join payments p0 on p0.posting_id = line.posting_id
         join advance_receipts ar
           on ar.posting_id = line.posting_id
           or (line.receipt_id is not null
               and ar.posting_id = (select min(p2.posting_id) from payments p2 where p2.receipt_id = line.receipt_id))
         join folio_postings fp on fp.id = ar.posting_id
         join reservations res on res.id = ar.reservation_id
         join guests g on g.id = res.guest_id
         join hotels h on h.id = ar.hotel_id
        limit 1`,
      [hotel.id, stayId, postingId]);
    if (!r) return { receipt: null };
    const { rows: lines } = await client.query<{
      id: string; method: string; amount: string; reference: string | null; round_off: string; taken_back: boolean;
    }>(
      `select p.posting_id::text as id, coalesce(p.method_label, p.method) as method, p.amount::text,
              p.reference, p.round_off::text,
              exists (select 1 from folio_postings v where v.reverses_id = p.posting_id) as taken_back
         from payments p
        where p.method <> 'city_ledger'
          and (p.posting_id = $1::bigint
               or p.receipt_id = (select receipt_id from payments where posting_id = $1::bigint))
        order by p.posting_id`, [r["first"]]);
    const paise = lines.reduce((t, l) => t + Math.round(Number(l.amount) * 100), 0);
    return {
      receipt: {
        number: r["number"], date: r["date"], at: r["at"], takenBy: r["taken_by"],
        guest: r["guest"], booking: r["booking"], room: r["room"],
        checkIn: r["check_in"], checkOut: r["check_out"],
        amount: paise / 100,
        lines: lines.map((l) => ({
          method: l.method, amount: Number(l.amount), reference: l.reference,
          roundOff: Number(l.round_off), takenBack: l.taken_back,
        })),
        takenBack: lines.some((l) => l.taken_back),
        hotel: { name: r["hotel"], address: r["address"], city: r["city"], state: r["state"],
                 phone: r["phone"], gstin: r["gstin"], legalName: r["legal_name"] },
      },
    };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (!result.receipt) return c.json({ error: "This payment has no advance receipt." }, 404);
  return c.json(result.receipt);
});
