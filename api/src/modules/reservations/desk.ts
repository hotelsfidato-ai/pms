import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { folioFor } from "../../folio.ts";
import { gstinProblem } from "../../validate.ts";
import { BTC_TYPES, COMP_ROLES, holdsRoleAt } from "./book.ts";

/* ══════════════════════════════════════════════════════════════════
   THE NEW BOOKING SCREEN'S TWO LISTS, AND CONFIRMING A WAITING BOOKING
   (Phase 1, D27-33)

     sales people      one list for the group (D27-37); a booking keeps the
                       NAME, so "Other" can still be typed
     room promotions   per hotel; a discount over 10% is only one of these
                       (D27-36)
     confirm           Waiting for the hotel -> confirmed; then the voucher
                       may go (the owner, 27 September)

   Each list is saved WHOLE, as the tax card's slabs are: the dialog shows
   the list and sends it back. A name left out is switched off, never
   deleted - a booking that used it still points at it. Kept by the owner,
   an administrator or the GM (the owner, 27 September), asked here; the
   gate lets every role through to this answer (roleGate: own).
   ══════════════════════════════════════════════════════════════════ */

export const desk = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const KEEPERS_ONLY =
  "This list is kept by the owner, an administrator or the general manager.";

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = $1", [code.toUpperCase()]);
  return rows[0]?.id ?? null;
}

/** Trimmed, non-empty, at most 80 characters, each once (case aside). */
function cleanNames(names: unknown): string[] | null {
  if (!Array.isArray(names) || names.length > 200) return null;
  const seen = new Map<string, string>();
  for (const n of names) {
    if (typeof n !== "string" || !n.trim() || n.trim().length > 80) return null;
    seen.set(n.trim().toLowerCase(), n.trim());
  }
  return [...seen.values()];
}

/* ── Sales people ─────────────────────────────────────────────────── */

desk.get("/:code/sales-people", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    if (!(await hotelFor(client, c.req.param("code")))) return null;
    const { rows } = await client.query<{ id: string; name: string }>(
      "select id::text, name from sales_people where is_active order by lower(name)");
    return rows;
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

desk.put("/:code/sales-people", async (c) => {
  const input = await c.req.json<{ names?: unknown }>().catch(() => ({}) as { names?: unknown });
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!(await holdsRoleAt(client, hotelId, COMP_ROLES))) return { forbidden: KEEPERS_ONLY };
    const names = cleanNames(input.names);
    if (!names) return refuse("Each name is written out, at most 80 characters.");

    await client.query(
      `update sales_people set is_active = false
        where is_active and lower(btrim(name)) <> all($1::text[])`,
      [names.map((n) => n.toLowerCase())]);
    await client.query(
      `insert into sales_people (name) select unnest($1::text[])
       on conflict ((lower(btrim(name)))) do update
         set is_active = true, name = excluded.name`,
      [names]);
    return { ok: true as const, count: names.length };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("forbidden" in result) return c.json(refuse(result.forbidden), 403);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Room promotions ──────────────────────────────────────────────── */

desk.get("/:code/room-promotions", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    /* % or ₹ off each night (191); kept on Money › Discounts. */
    const { rows } = await client.query<{ id: string; name: string; percent: number | null; amount: number | null }>(
      `select id::text, name, percent::float8 as percent, amount::float8 as amount
         from room_promotions
        where hotel_id = $1 and is_active order by lower(name)`, [hotelId]);
    return rows;
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

/* ── A GSTIN the group already knows (lane Q, the owner's 2 December) ──
   Typed on New booking or Quick booking: the name and address it was last
   kept with - Companies and agents first, else the latest booking that
   carried it as the guest's company, at any hotel this clerk may see (row
   security on reservations). Nothing is written; an invalid GSTIN finds
   nothing. The desk then checks it on the GST portal itself. */
desk.get("/:code/known-gstin", async (c) => {
  const gstin = (c.req.query("gstin") ?? "").trim().toUpperCase();
  if (gstin.length !== 15 || gstinProblem(gstin)) return c.json({ found: null });
  const body = await withSession(c.get("subject"), async (client) => {
    if (!(await hotelFor(client, c.req.param("code")))) return null;
    const { rows } = await client.query<{ name: string; address: string | null; from: "company" | "booking" }>(
      `select name, address, "from" from (
         (select co.name, nullif(concat_ws(', ', nullif(co.address_line, ''), nullif(co.city, ''),
                 nullif(co.state, ''), nullif(co.pincode, '')), '') as address,
                 'company' as "from", 0 as rank
            from companies co where co.is_active and upper(co.gstin) = $1
           order by lower(co.name) limit 1)
         union all
         (select r.guest_company_name, nullif(r.guest_company_address, ''), 'booking', 1
            from reservations r
           where upper(r.guest_company_gstin) = $1 and nullif(r.guest_company_name, '') is not null
           order by r.created_at desc limit 1)
       ) known order by rank limit 1`, [gstin]);
    return { found: rows[0] ?? null };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

/* ── Confirming a booking that was waiting for the hotel ──────────────
   The whole booking: every room of its group that is still waiting, as it
   was made together. Anybody who may make a booking may confirm one (the
   owner, 27 September; the gate asks). Nothing is sent here - the voucher
   is its own act. */
desk.post("/:code/stays/:id/confirm", async (c) => {
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows } = await client.query<{ reference: string; status: string }>(
      "select reference, status from reservations where id = $1 and hotel_id = $2",
      [c.req.param("id"), hotelId]);
    const stay = rows[0];
    if (!stay) return refuse("No such booking.");
    if (stay.status !== "tentative") {
      return refuse(`${stay.reference} is not waiting for the hotel, so there is nothing to confirm.`);
    }
    const { rowCount } = await client.query(
      `update reservations set status = 'confirmed'
        where hotel_id = $2 and status = 'tentative'
          and (id = $1 or group_id = (select group_id from reservations where id = $1))`,
      [c.req.param("id"), hotelId]);
    return { ok: true as const, rooms: rowCount ?? 0, reference: stay.reference };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── The guest's company on one stay, after booking (D27-371) ────────
   Company name, GSTIN and address, all optional; a blank clears. The stay's
   tax invoice not yet issued is addressed by them (finance's issuing route);
   one already issued keeps what it printed. For whoever may change a
   booking (the gate). Refused in words before the write. */
const A_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

desk.put("/:code/stays/:id/guest-company", async (c) => {
  const input = await c.req.json<{ name?: unknown; gstin?: unknown; address?: unknown }>()
    .catch(() => ({}) as { name?: unknown; gstin?: unknown; address?: unknown });
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const name = text(input.name);
  const gstin = text(input.gstin)?.toUpperCase() ?? null;
  const address = text(input.address);
  const wrong = (!A_UUID.test(c.req.param("id")) ? "No such booking." : null)
    ?? gstinProblem(gstin)
    ?? ((name?.length ?? 0) > 200 ? "A company's name is at most 200 characters." : null)
    ?? ((address?.length ?? 0) > 500 ? "A company's address is at most 500 characters." : null);
  if (wrong) return c.json(refuse(wrong), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rowCount } = await client.query(
      `update reservations set guest_company_name = $3, guest_company_gstin = $4,
              guest_company_address = $5
        where id = $1::uuid and hotel_id = $2`,
      [c.req.param("id"), hotelId, name, gstin, address]);
    return rowCount ? { ok: true as const, name, gstin, address } : refuse("No such booking.");
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Bill to company, changed on a booking (292, the owner 3 December) ──
   Edit booking's company and its way - Room + taxes, Room + taxes + travel,
   Entire bill - or none (the guest pays). BEFORE CHECK-IN ONLY: once the
   guest is in, charges are on the bills, and the desk moves a line between
   them on the Bill tab instead. Not a booking site's booking: it is billed
   as the site arranged. The rate stays as booked (Change rate changes it).
   app.btc_set opens and drops the empty bills to match (292). */
desk.put("/:code/stays/:id/bill-to", async (c) => {
  const input = await c.req.json<{ companyId?: unknown; btcType?: unknown }>()
    .catch(() => ({}) as { companyId?: unknown; btcType?: unknown });
  const companyId = typeof input.companyId === "string" && input.companyId ? input.companyId : null;
  const btcType = typeof input.btcType === "string" && input.btcType ? input.btcType : null;
  const wrong = (!A_UUID.test(c.req.param("id")) ? "No such booking." : null)
    ?? (companyId !== null && !A_UUID.test(companyId) ? "That company is not on the list." : null)
    ?? (btcType !== null && !(BTC_TYPES as readonly string[]).includes(btcType)
      ? "Bill to company is Room + taxes, Room + taxes + travel or Entire bill." : null)
    ?? ((companyId === null) !== (btcType === null)
      ? (companyId ? "Choose what the company pays." : "Choose the company the bill goes to.") : null);
  if (wrong) return c.json(refuse(wrong), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [stay] } = await client.query<{ status: string; guest: string; site: boolean }>(
      `select r.status, g.full_name as guest, coalesce(bs.kind = 'ota', false) as site
         from reservations r join guests g on g.id = r.guest_id
         left join booking_sources bs on bs.id = r.booking_source_id
        where r.id = $1::uuid and r.hotel_id = $2`, [c.req.param("id"), hotelId]);
    if (!stay) return refuse("No such booking.");
    if (stay.site) return refuse("A booking site's booking is billed as the site arranged.");
    if (stay.status === "checked_in") {
      return refuse(`${stay.guest} is in the house, so the bills are already running. `
        + "Move a line between the guest's bill and the company's on the Bill tab instead.");
    }
    if (!["confirmed", "tentative"].includes(stay.status)) {
      return refuse("Only a booking still to arrive changes who pays.");
    }
    if (companyId) {
      const { rows } = await client.query("select 1 from companies where id = $1 and is_active", [companyId]);
      if (!rows.length) return refuse("That company is not on the list any more.");
    }
    try {
      await client.query("select app.btc_set($1, $2::uuid, $3::uuid, $4)",
        [hotelId, c.req.param("id"), companyId, btcType]);
    } catch (error) {
      const e = error as { code?: string; message?: string };
      if (e.code === "P0001" && e.message) return refuse(e.message);
      throw error;
    }
    return { ok: true as const, companyId, btcType };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── Cancelling a booking that was waiting for the hotel (D27-64) ─────
   The owner, 27 September: "cancel it directly". It was never confirmed,
   so NO CHARGE (the terms are not applied) and nothing is sent; the room
   it held on the grid is free the moment the status changes (044 counts
   no cancelled booking), and any room given to it is released by 073's
   trigger. The whole booking, as Confirm does, with a short reason kept
   on it. For the people who may cancel a booking (the gate: reservation
   cancel). A CONFIRMED booking goes to cancelConfirmed, below (BK-1). */
desk.post("/:code/stays/:id/cancel", async (c) => {
  const input = await c.req.json<{ reason?: unknown; waive?: unknown; dryRun?: unknown }>()
    .catch(() => ({}) as { reason?: unknown; waive?: unknown; dryRun?: unknown });
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  /* dryRun: what the terms would charge, written nowhere - the dialog shows
     it before the clerk confirms (BK-1). */
  const dryRun = input.dryRun === true;
  if (!reason && !dryRun) {
    return c.json(refuse("Why is it cancelled? It stays on the booking, e.g. “Hotel full that week”."), 409);
  }

  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    return cancelBooking(client, hotelId, c.req.param("id"), session.staffId,
      { reason, dryRun, waive: input.waive === true });
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/** Cancel a booking, as `staffId`: the route, and a guest in house once the
    front desk's check-in is undone in the same transaction (D27-397,
    front-desk/afterCheckIn.ts) - which is a confirmed booking by then, so its
    terms apply, the owner, an Admin or the GM may waive them, as today. */
export async function cancelBooking(
  client: Client, hotelId: string, stayId: string, staffId: string,
  ask: { reason: string; dryRun: boolean; waive: boolean },
) {
    const { reason, dryRun } = ask;
    const { rows } = await client.query<{
      reference: string; status: string; terms: string | null; basis: string | null;
      retention: string | null; free: boolean | null; nightly: string;
    }>(
      /* THE TERMS FROZEN ON THE BOOKING (036, 037), and whether now is still
         inside their free window: free until N hours before the hotel's
         check-in time on the arrival day, on the hotel's clock. No window
         (N null) means the charge applies from the moment of booking. */
      `select r.reference, r.status, r.cancel_terms as terms, r.cancel_basis as basis,
              app.retention_for(r.id, 'cancel')::text as retention,
              now() < app.hotel_moment(r.hotel_id,
                        r.check_in::text || 'T' || to_char(h.check_in_time, 'HH24:MI'))
                      - make_interval(hours => r.cancel_free_until_hours) as free,
              r.agreed_rate::text as nightly
         from reservations r join hotels h on h.id = r.hotel_id
        where r.id = $1 and r.hotel_id = $2`,
      [stayId, hotelId]);
    const stay = rows[0];
    if (!stay) return refuse("No such booking.");
    if (stay.status === "confirmed") {
      return cancelConfirmed(client, hotelId, stayId, stay,
        { reason, dryRun, waive: ask.waive, staffId });
    }
    if (stay.status !== "tentative") {
      const why: Record<string, string> = {
        checked_in: "has arrived. Check them out instead.", checked_out: "has checked out.",
        cancelled: "is already cancelled.", void: "was voided.", no_show: "was marked a no-show.",
      };
      return refuse(`${stay.reference} ${why[stay.status] ?? "cannot be cancelled."}`);
    }
    if (dryRun) return { ok: true as const, preview: { terms: null, charge: 0 } };
    const { rowCount } = await client.query(
      `update reservations
          set status = 'cancelled', cancelled_at = now(), cancelled_by = $3,
              cancel_reason = $4
        where hotel_id = $2 and status = 'tentative'
          and (id = $1 or group_id = (select group_id from reservations where id = $1))`,
      [stayId, hotelId, staffId, reason]);
    return { ok: true as const, rooms: rowCount ?? 0, reference: stay.reference };
}

/* ── Cancelling a CONFIRMED booking (BK-1; the owner, 28 September) ────
   Until now a confirmed booking could only be voided, and the Void dialog
   itself says "use Cancel if the guest cancelled": a guest's cancellation
   and its fee could not be recorded. The owner's answers:

     · the terms frozen on the booking decide (036, 037): inside the free
       window nothing; outside it, what the terms retain - posted on the
       guest's bill as the night audit posts a no-show's, category misc at
       the ROOM's slab (circular 178/10/2022, as nightAudit.ts says)
     · no terms on the booking: no charge, and the dialog says so
     · the owner, an administrator or the GM may waive it, with the reason
     · THIS ROOM ONLY - a family of nine rooms losing one keeps eight
     · an advance already paid stays on the bill; more than the fee shows
       as owed back, on the refunds due, and nothing is refunded here

   Every refusal above the first write (MEMORY 243). */
async function cancelConfirmed(
  client: Client, hotelId: string, stayId: string,
  stay: { reference: string; terms: string | null; basis: string | null;
          retention: string | null; free: boolean | null; nightly: string },
  ask: { reason: string; dryRun: boolean; waive: boolean; staffId: string },
) {
  const charge = stay.basis === null ? null            // no terms recorded
    : stay.free === true ? 0                           // inside the free window
    : Number(stay.retention ?? 0);
  const preview = { terms: stay.terms, charge };
  if (ask.dryRun) return { ok: true as const, preview };

  const owed = charge !== null && charge > 0;
  const waive = owed && ask.waive;
  if (waive && !(await holdsRoleAt(client, hotelId, COMP_ROLES))) {
    return refuse("A cancellation charge is waived by the owner, an administrator or the general manager.");
  }
  if (owed && !waive) {
    /* app.gst_rate RAISES on a property with no rule; asked politely first
       (finance's postCharge does the same). */
    const { rows: rate } = await client.query<{ rate: string | null }>(
      "select app.gst_rate_or_null($1, 'room', $2::numeric)::text as rate", [hotelId, stay.nightly]);
    if (rate[0]?.rate === null || rate[0]?.rate === undefined) {
      return refuse("This property has no GST rule for rooms, so the cancellation charge cannot be billed. "
        + "Set it in the GST card under Settings → Taxes and billing.");
    }
  }

  if (owed && !waive) {
    const folioId = await folioFor(client, hotelId, stayId);
    if (!folioId) return refuse("Could not open a bill for this booking.");
    await client.query(
      `insert into folio_postings
         (hotel_id, folio_id, business_date, category, description,
          amount, tax_rate, tax_amount, source_type, posted_by)
       select $1::uuid, $2::uuid, app.business_date($1), 'misc', $3::text, $4::numeric,
              t.rate, round($4::numeric * t.rate / 100.0, 2), 'front_desk', $5::uuid
         from (select app.gst_rate($1, 'room', $6::numeric) as rate) t`,
      [hotelId, folioId, `Retention - cancellation${stay.terms ? ` (${stay.terms})` : ""}`,
       charge, ask.staffId, stay.nightly]);
  }

  await client.query(
    `update reservations
        set status = 'cancelled', cancelled_at = now(), cancelled_by = $3, cancel_reason = $4
      where hotel_id = $2 and id = $1 and status = 'confirmed'`,
    [stayId, hotelId, ask.staffId,
     waive ? `${ask.reason} (the ₹${charge!.toFixed(2)} charge waived)` : ask.reason]);
  return {
    ok: true as const, rooms: 1, reference: stay.reference,
    charged: owed && !waive ? charge : 0, waived: waive,
  };
}
