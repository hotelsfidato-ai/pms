import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { askFirst, canSend, recordOnly, NOT_CONNECTED } from "../../sending.ts";
import {
  channelFor, claimTurn, dueFromDatabase, linkFromDatabase, messageFor, sendVoucher, withVoucher, KIND, LIMITS,
  NO_VOUCHER, type Due,
} from "./jobs.ts";
import type { Client } from "../../db.ts";
import { voucherFile, voucherPdf, type VoucherFacts } from "./voucherDocument.ts";
import { voucherEmail } from "./voucherEmail.ts";

/* ══════════════════════════════════════════════════════════════════
   SEND VOUCHER - the booking confirmation, now, from the desk (D27-35)

   Since D27-264 the voucher IS the confirmation: every way it is still owed
   - the voucher email and the CRS's voucher on WhatsApp, each with the PDF
   printing the guest's check-in link - each its own message, recorded once.
   A way already sent is not sent again; one that fails is said, and the
   others still go.

   The owner, 27 September: ONE voucher goes, the same one whoever sends it,
   recorded so it never goes twice. So this is not a second message: it is
   the sweep's own booking confirmation (jobs.ts - the same due row, the same
   link, the same `messageFor`) sent at once, with the clerk's name on it
   instead of the system's. What went, when and by whom is read back from
   `GET /:code/guest-messages?reservation=` as every other message is.

   Refused, and nothing written, when: sending is switched off; the booking
   is Waiting for the hotel (a waiting booking sends nothing); it is not
   confirmed; it was sent already, by anybody; there is nowhere to send it.
   The turn (`claimTurn`) is taken FIRST, so the sweep cannot be half-way
   through sending the same confirmation.
   ══════════════════════════════════════════════════════════════════ */

export const voucher = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });

/** Online check-in switched off at this hotel (migration 281): no link to send. */
export const CHECKIN_OFF = "Online check-in is off at this hotel, so there is no check-in link. "
  + "The owner or the GM switches it on in Settings > Property > Online check-in.";

/** The clerk's yes to "Send anyway?" for a record-only booking (288). */
const saidAnyway = async (c: { req: { json: <T>() => Promise<T> } }) =>
  (await c.req.json<{ anyway?: unknown }>().catch(() => ({}) as { anyway?: unknown })).anyway === true;

voucher.post("/:code/stays/:id/confirmation", async (c) => {
  /* Asked before any session: nothing is looked up, nothing recorded. */
  if (!canSend()) return c.json(refuse(NOT_CONNECTED), 503);
  const anyway = await saidAnyway(c);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const { rows: stay } = await client.query<{
      hotel_id: string; status: string; lead: string;
    }>(
      `select r.hotel_id::text, r.status,
              coalesce(app.group_lead(r.group_id), r.id)::text as lead
         from reservations r join hotels h on h.id = r.hotel_id
        where r.id = $1 and h.code = $2`,
      [c.req.param("id"), c.req.param("code").toUpperCase()]);
    const booking = stay[0];
    if (!booking) return null;
    if (booking.status === "tentative") {
      return refuse(
        "This booking is waiting for the hotel, so nothing is sent to the guest. "
        + "Confirm it first.");
    }
    if (booking.status !== "confirmed") {
      return refuse(`This booking is ${booking.status.replace("_", " ")}, so no voucher goes.`);
    }

    if (!anyway && await recordOnly(client, { about: { kind: "reservation", id: booking.lead } })) return askFirst();
    await claimTurn(client, KIND.confirmation, booking.lead);
    await claimTurn(client, KIND.voucher, booking.lead);
    /* Every way the voucher is still owed (D27-235, D27-264) - in the
       database's order. */
    const owed = (await dueFromDatabase(client, LIMITS, booking.hotel_id))
      .filter((d) => (d.kind === KIND.confirmation || d.kind === KIND.voucher)
        && d.reservationId === booking.lead);
    if (owed.length === 0) {
      /* Not owed: sent already (by anybody), three tries failed, or the stay
         has begun - app.guest_messages_due's three reasons (131) - or is over
         (release 29: a past stay entered afterwards). */
      return refuse(
        "The voucher for this booking has gone already, three tries to send "
        + "it failed, or the stay is over. It is sent once, and not again from here.");
    }
    if (owed.every((d) => !d.channel)) {
      return refuse(
        "There is nowhere to send it: no email address, and no telephone number "
        + "the guest agreed to WhatsApp on.");
    }
    const failed: string[] = [];
    for (const due of owed.filter((d) => d.channel)) {
      const link = await linkFromDatabase(client, due);
      const message = await withVoucher(client, messageFor(due, link)!);
      if (!message) { failed.push(NO_VOUCHER); continue; }
      const answer = await sendVoucher(client, {
        ...message, sentBy: { id: session.staffId, name: session.fullName }, ...(anyway ? { anyway } : {}),
      });
      if (!answer.ok) failed.push(answer.reason);
    }
    return failed.length ? refuse(failed.join(" ")) : { ok: true as const };
  });

  if (!result) return c.json({ error: "No such booking." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ══════════════════════════════════════════════════════════════════
   SEND CHECK-IN LINK - the voucher again, which carries the link (D27-105,
   D27-264)

   The clerk presses it when a guest asks. Since D27-264 there is no
   check-in-link message: it RESENDS THE VOUCHER, every way the guest can be
   reached (WhatsApp on the tick and a number, as `channelFor` says; email
   where there is an address), its PDF printing a fresh page for THIS
   booking - a room of a group has its own guest and its own page. Each
   press is a new message with a new id: a clerk who sends it again means it.
   ══════════════════════════════════════════════════════════════════ */
voucher.post("/:code/stays/:id/checkin-link", async (c) => {
  if (!canSend()) return c.json(refuse(NOT_CONNECTED), 503);
  const anyway = await saidAnyway(c);

  const result = await withSession(c.get("subject"), async (client, session) => {
    /* Read under the clerk's own session: a clerk who may not see this
       booking cannot send its page. */
    const { rows } = await client.query<{
      id: string; reference: string; status: string; check_in: string; check_out: string;
      nights: number; whatsapp_agreed: boolean; guest_name: string; phone: string | null;
      email: string | null; hotel_id: string; hotel_code: string; hotel_name: string;
      hotel_phone: string | null;
    }>(
      `select r.id::text, r.reference, r.status, r.check_in::text, r.check_out::text,
              (r.check_out - r.check_in)::int as nights, r.whatsapp_agreed,
              g.full_name as guest_name, g.phone, g.email,
              h.id::text as hotel_id, h.code as hotel_code, h.name as hotel_name,
              h.phone as hotel_phone
         from reservations r
         join guests g on g.id = r.guest_id
         join hotels h on h.id = r.hotel_id
        where r.id = $1 and h.code = $2`,
      [c.req.param("id"), c.req.param("code").toUpperCase()]);
    const b = rows[0];
    if (!b) return null;
    if (b.status !== "confirmed") {
      return refuse(b.status === "tentative"
        ? "This booking is waiting for the hotel, so nothing is sent to the guest. Confirm it first."
        : `This booking is ${b.status.replace("_", " ")}, so no check-in link goes.`);
    }
    /* The owner, 2 December (migration 281): off unless the hotel switched it
       on. The desk hides the button; this is the guard. */
    const { rows: on } = await client.query<{ on: boolean }>(
      "select app.online_checkin_on($1::uuid) as on", [b.hotel_id]);
    if (!on[0]?.on) return refuse(CHECKIN_OFF);
    if (!anyway && await recordOnly(client, { about: { kind: "reservation", id: b.id } })) return askFirst();

    const due: Due = {
      kind: KIND.voucher, channel: null, reservationId: b.id, reference: b.reference,
      hotel: { id: b.hotel_id, code: b.hotel_code, name: b.hotel_name, phone: b.hotel_phone },
      guest: { name: b.guest_name, phone: b.phone, email: b.email },
      whatsappAgreed: b.whatsapp_agreed, checkIn: b.check_in, checkOut: b.check_out,
      nights: b.nights, held: false,
    };
    const ways = [
      channelFor(due) === "whatsapp" ? "whatsapp" as const : null,
      b.email?.trim() ? "email" as const : null,
    ].filter((way) => way !== null);
    if (ways.length === 0) {
      return refuse(
        "There is nowhere to send it: no email address, and no telephone number "
        + "the guest agreed to WhatsApp on.");
    }
    const failed: string[] = [];
    for (const channel of ways) {
      const way: Due = { ...due, channel, kind: channel === "whatsapp" ? KIND.voucher : KIND.confirmation };
      const link = await linkFromDatabase(client, way);
      /* Not the sweep's once-only id: a new press is a new message. */
      const { id: _once, ...fresh } = messageFor(way, link)!;
      const message = await withVoucher(client, fresh);
      if (!message) { failed.push(NO_VOUCHER); continue; }
      const answer = await sendVoucher(client, {
        ...message, sentBy: { id: session.staffId, name: session.fullName }, ...(anyway ? { anyway } : {}),
      });
      if (!answer.ok) failed.push(answer.reason);
    }
    return failed.length ? refuse(failed.join(" ")) : { ok: true as const };
  });

  if (!result) return c.json({ error: "No such booking." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ══════════════════════════════════════════════════════════════════
   VIEW VOUCHER - the same PDF, to look at, print or save (D27-187)

   The one the confirmation carries (voucherFile), about the group's lead as
   Send voucher's is, and it sends nothing. Read under the clerk's session
   first: the voucher's facts come through a definer (158), so a booking this
   person cannot see is "No such booking." before it is ever drawn. Only a
   confirmed booking has a voucher (app.guest_voucher).
   ══════════════════════════════════════════════════════════════════ */
const AN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

voucher.get("/:code/stays/:id/voucher.pdf", async (c) => {
  if (!AN_ID.test(c.req.param("id"))) return c.json({ error: "No such booking." }, 404);
  const file = await withSession(c.get("subject"), async (client) => {
    const { rows } = await client.query<{ lead: string }>(
      `select coalesce(app.group_lead(r.group_id), r.id)::text as lead
         from reservations r join hotels h on h.id = r.hotel_id
        where r.id = $1 and h.code = $2`,
      [c.req.param("id"), c.req.param("code").toUpperCase()]);
    if (!rows[0]) return null;
    return (await voucherFile(client, rows[0].lead)) ?? ("none" as const);
  });
  if (!file) return c.json({ error: "No such booking." }, 404);
  if (file === "none") {
    return c.json({ error: "Only a confirmed booking has a voucher." }, 409);
  }
  return c.body(file.bytes, 200, {
    "content-type": file.contentType,
    "content-disposition": `inline; filename="${file.name}"`,
  });
});

/* A SAMPLE VOUCHER (the owner's D27-344, D27-348): Settings › Documents
   prints it to see the look and test the printer. The hotel's own name,
   address, times, house policies and room type, its own GST rule on the
   room; a made-up guest, stay and figures, marked SAMPLE · NOT VALID and
   with no GSTIN. Nothing is booked, kept or sent. */
async function sampleFacts(client: Client, code: string): Promise<VoucherFacts | null> {
  const { rows } = await client.query<{
    name: string; address: string | null; city: string | null; state: string | null;
    phone: string | null; email: string | null; check_in: string | null; check_out: string | null;
    policies: string[] | null; today: string; arrive: string; leave: string;
    room_type: string | null; gst: string | null;
  }>(
    `select h.name, nullif(concat_ws(', ', h.address_line, h.address_line_2), '') as address,
            h.city, h.state, h.phone, h.email,
            to_char(h.check_in_time, 'HH24:MI') as check_in, to_char(h.check_out_time, 'HH24:MI') as check_out,
            h.house_policies as policies,
            to_char(h.business_date, 'YYYY-MM-DD') as today,
            to_char(h.business_date + 7, 'YYYY-MM-DD') as arrive,
            to_char(h.business_date + 9, 'YYYY-MM-DD') as leave,
            (select rt.name from room_types rt where rt.hotel_id = h.id order by rt.name limit 1) as room_type,
            app.gst_rate_or_null(h.id, 'room', 3000)::text as gst
       from hotels h where h.code = $1`,
    [code.toUpperCase()]);
  const h = rows[0];
  if (!h) return null;
  return {
    reference: "SAMPLE", bookedOn: h.today, checkIn: h.arrive, checkOut: h.leave, nights: 2,
    hotel: { name: h.name, address: h.address, city: h.city, state: h.state, phone: h.phone, email: h.email,
             gstin: null, checkInTime: h.check_in, checkOutTime: h.check_out },
    groupName: null, logoPng: null,
    guest: { name: "A. Sample Guest", email: "guest@example.com", phone: null },
    company: null,
    rooms: [{ roomType: h.room_type ?? "Room", adults: 2, children: 0, nights: 2, mealPlan: "CP · Room + breakfast",
              rate: 3000, complimentary: false, gstRate: h.gst === null ? null : Number(h.gst) }],
    terms: { name: null, freeUntilHours: null, cancelBasis: null, cancelPercent: null, cancelAmount: null,
             noShowBasis: null, noShowPercent: null, noShowAmount: null },
    confirmedBy: "Sample", confirmedAt: null,
    payment: { received: 1000, billTo: "guest" },
    housePolicies: h.policies ?? [],
    arrivalTime: "14:00", specialRequest: "A quiet room, away from the lift",
    extras: [{ name: "Airport pickup", quantity: 1, rate: null, gstRate: null }],
    sample: true,
  };
}

voucher.get("/:code/documents/sample-voucher.pdf", async (c) => {
  const bytes = await withSession(c.get("subject"), async (client) => {
    const facts = await sampleFacts(client, c.req.param("code"));
    return facts ? voucherPdf(facts) : null;
  });
  if (!bytes) return c.json({ error: "No such property." }, 404);
  return c.body(bytes, 200, {
    "content-type": "application/pdf",
    "content-disposition": `inline; filename="Sample-voucher.pdf"`,
  });
});

/* THE CONFIRMATION EMAIL, PREVIEWED (the owner, 2 December): the body the
   guest gets with the voucher, for the same sample booking - so the owner
   sees it before any guest does. Nothing is sent. Shown in a sandboxed frame;
   this answer forbids scripts again. */
voucher.get("/:code/documents/sample-email.html", async (c) => {
  const facts = await withSession(c.get("subject"), (client) => sampleFacts(client, c.req.param("code")));
  if (!facts) return c.json({ error: "No such property." }, 404);
  return c.body(voucherEmail(facts).html, 200, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; sandbox",
    "x-content-type-options": "nosniff",
  });
});
