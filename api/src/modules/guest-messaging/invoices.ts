import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { withUser, type Client } from "../../db.ts";
import {
  askFirst, canSend, messageIdFor, recordOnly, send, NOT_CONNECTED, type Message, type SendResult,
} from "../../sending.ts";
import { inr } from "../../reportRender.ts";
import { invoiceFacts } from "../finance/index.ts";
import { invoiceBrand, invoiceFile } from "./invoiceDocument.ts";
import { isTestHotelId } from "../../testHotels.ts";
import * as storage from "../../storage.ts";
import { claimTurn, MOST_ATTEMPTS, perSweep, NOT_OWED } from "./jobs.ts";

/* ══════════════════════════════════════════════════════════════════
   THE TAX INVOICE TO THE GUEST, WITH ITS PDF (D27-252, D27-261, D27-284)

   By itself: once a hotel switches "Invoice" on (Settings → Messages), every
   tax invoice issued after that - made out to the GUEST, for a stay - goes to
   that guest by email, where there is an address, and ON WHATSAPP TOO while
   the hotel's "Tax invoice on WhatsApp" is on (291, the owner 3 December,
   reversing D27-284's email only: the Meta template tax_invoice, its PDF as
   the header; the database decides each way, `app.guest_invoices_owed`). One
   made out to an OTA, an agent or a company is not sent by itself (Q5;
   D27-313 (2): the function asks who the invoice is made out to, not the
   bill's bill_to alone), and a credit note never (Q6). One message, sent once, three tries (app.guest_invoices_owed,
   migration "messages and reports").

   POST /api/hotels/:code/invoices/:number/send - the desk's "Send invoice":
   that one invoice each way not delivered yet, under the clerk's name;
   whether the hotel's switch is on or not, and a company's too (Q5). Never a
   credit note. A person's press is not held to the three tries: a FAILED one
   (three tries gone) goes again when pressed (3 December).

   DELIVERY (3 December, lane EQ): the workflow answers only after its email
   or WhatsApp step (sending.ts, `delivery`), so a `sent` row is the mail
   server's or Meta's yes. Each invoice's state each way - Queued, Retrying,
   Delivered, Failed - is `invoiceStates` below, read by Guest messages and
   the daily report email; never twice once delivered (the message id, and
   the owed question asked again under the turn).

   THE SWEEP SENDS AS THE CLERK WHO ISSUED IT: the invoice's facts are read
   under that person's own session (finance's `invoiceFacts`, the screen's
   own query), so nothing is read that its issuer could not read.
   ponytail: an invoice with no issuer is not sent by itself - the button
   sends it.
   ══════════════════════════════════════════════════════════════════ */

export interface OwedInvoice {
  invoiceId: string; number: string; channel: "whatsapp" | "email"; issuedBy: string | null;
  hotel: { id: string; code: string; name: string; phone: string | null };
  reservationId: string; reference: string;
  guest: { name: string; phone: string | null; email: string | null };
}

export async function invoicesOwed(
  client: Client, hotelId: string | null, invoiceId: string | null = null, mostAttempts = MOST_ATTEMPTS,
): Promise<OwedInvoice[]> {
  const { rows } = await client.query<Record<string, string>>(
    `select invoice_id::text, number, channel, issued_by::text, hotel_id::text, hotel_code,
            hotel_name, hotel_phone, reservation_id::text, reference, guest_name, guest_phone, guest_email
       from app.guest_invoices_owed($1, $2::uuid, $3::uuid)
      where app.hotel_is_open(hotel_id) /* a hidden hotel (285) sends nothing */`,
    [mostAttempts, hotelId, invoiceId]);
  return rows.map((r) => ({
    invoiceId: r["invoice_id"]!, number: r["number"]!, channel: r["channel"] as "whatsapp" | "email",
    issuedBy: r["issued_by"] ?? null,
    hotel: { id: r["hotel_id"]!, code: r["hotel_code"]!, name: r["hotel_name"]!, phone: r["hotel_phone"] ?? null },
    reservationId: r["reservation_id"]!, reference: r["reference"]!,
    guest: { name: r["guest_name"]!, phone: r["guest_phone"] ?? null, email: r["guest_email"] ?? null },
  }));
}

/** The message: named facts for the template and the email, and the PDF. */
export async function invoiceMessage(client: Client, owed: OwedInvoice): Promise<Message | null> {
  const facts = await invoiceFacts(client, owed.hotel.id, owed.number);
  if (!facts) return null;
  return {
    id: messageIdFor("invoice", owed.invoiceId, owed.channel),
    channel: owed.channel,
    kind: "invoice",
    hotel: owed.hotel,
    to: { name: owed.guest.name, phone: owed.guest.phone, email: owed.guest.email },
    data: {
      guestName: owed.guest.name,
      hotelName: owed.hotel.name,
      invoiceNumber: owed.number,
      invoiceDate: (facts.issuedAt ?? "").split(",")[0] || "-",
      total: `INR ${inr(facts.total)}`,
      reference: owed.reference,
      /* The WhatsApp template's last field (291): a dash where none is typed. */
      hotelPhone: owed.hotel.phone?.trim() || "-",
    },
    /* D27-296: never sent from a test hotel (sending.ts refuses), and its
       PDF is marked even so. */
    file: await invoiceFile(facts, await isTestHotelId(client, owed.hotel.id), await invoiceBrand(client, owed.hotel.id)),
    about: { kind: "invoice", id: owed.invoiceId },
    sentBy: null,
  };
}

/** THE COPY WE KEPT (2 December, api/src/keptCopies.ts): an invoice or a
    credit note drawn as the guest's PDF is, for finance to keep when it
    issues one. Null for a test hotel's, which is not a valid invoice and is
    not kept. */
export async function invoiceToKeep(client: Client, hotelId: string, number: string) {
  if (await isTestHotelId(client, hotelId)) return null;
  const facts = await invoiceFacts(client, hotelId, number);
  return facts ? invoiceFile(facts, false, await invoiceBrand(client, hotelId)) : null;
}

/** A person's press is not counted against the sweep's three tries. */
const NO_CAP = 2_147_483_647;

/** One invoice, one way: the turn, the question again, then the one door out. */
async function sendOne(
  client: Client, owed: OwedInvoice, sentBy: { id: string; name: string } | null, anyway = false,
): Promise<SendResult> {
  await claimTurn(client, "invoice", `${owed.invoiceId}:${owed.channel}`);
  const still = (await invoicesOwed(client, owed.hotel.id, owed.invoiceId, sentBy ? NO_CAP : MOST_ATTEMPTS))
    .some((o) => o.channel === owed.channel);
  if (!still) return { ok: false, reason: NOT_OWED };
  const message = await invoiceMessage(client, owed);
  if (!message) return { ok: false, reason: "That invoice could not be read." };
  return send(client, { ...message, sentBy, ...(anyway ? { anyway } : {}) });
}

export interface InvoiceSweep { due: number; sent: number }

/** What the sweep sends by itself - not for a booking saved as record only
    (288): Send invoice asks first. */
async function owedByItself(client: Client, hotelId: string | null): Promise<OwedInvoice[]> {
  const all = await invoicesOwed(client, hotelId);
  if (!all.length) return all;
  const { rows } = await client.query<{ id: string }>(
    "select id::text from unnest($1::uuid[]) id where app.messages_off('reservation', id::text)",
    [all.map((o) => o.reservationId)]);
  const off = new Set(rows.map((r) => r.id));
  return all.filter((o) => !off.has(o.reservationId));
}

/* ── EACH INVOICE'S STATE, EACH WAY (3 December, lane EQ) ──────────
     queued     owed by itself, not tried yet (the next sweep, at the pace)
     retrying   tried and failed, fewer than three times: the sweep tries again
     delivered  the mail server (or WhatsApp) took it; never sent again
     failed     not delivered and not tried again by itself - three tries
                gone, or the desk's one press failed: Send invoice sends it again
   Read under the reader's own session (messages_sent and invoices are
   row-secured), so it is only their hotels'. The invoices with a try in the
   last 30 days, and every one still queued; given a business date, only the
   invoices of that day (the daily report email). */
export interface InvoiceState {
  number: string; channel: "email" | "whatsapp"; state: "queued" | "retrying" | "delivered" | "failed";
  guest: string | null; to: string | null; tries: number; at: string | null; detail: string | null;
  issuedOn: string;
}

export async function invoiceStates(
  client: Client, hotelId: string, issuedOn: string | null = null,
): Promise<InvoiceState[]> {
  const owed = new Map((await owedByItself(client, hotelId)).map((o) => [`${o.invoiceId}:${o.channel}`, o]));
  const [ids, ways] = [[...owed.values()].map((o) => o.invoiceId), [...owed.values()].map((o) => o.channel)];
  const { rows } = await client.query<{
    id: string; number: string; channel: "email" | "whatsapp"; delivered: boolean; tries: number;
    guest: string | null; to: string | null; at: string | null; detail: string | null; issued_on: string;
  }>(
    `with tried as (
       select m.about_id, m.channel, bool_or(m.status = 'sent') as delivered,
              count(*) filter (where m.status = 'failed')::int as tries
         from messages_sent m
        where m.hotel_id = $1 and m.about_kind = 'invoice'
          and m.about_id in (select about_id from messages_sent
                              where hotel_id = $1 and about_kind = 'invoice' and sent_at > now() - interval '30 days')
        group by 1, 2
       union all
       select o.id, o.channel, false, 0 from unnest($2::text[], $3::text[]) o(id, channel)
        where not exists (select 1 from messages_sent m where m.hotel_id = $1 and m.about_kind = 'invoice'
                           and m.about_id = o.id and m.channel = o.channel)
     )
     select i.id::text, i.number, t.channel, t.delivered, t.tries,
            last.to_name as guest, case when t.channel = 'email' then last.to_email else last.to_phone end as "to",
            app.hotel_clock($1, last.sent_at)::text as at, last.detail,
            coalesce(i.business_date, app.hotel_day($1, i.issued_at))::text as issued_on
       from tried t
       join invoices i on i.id::text = t.about_id and i.hotel_id = $1
       left join lateral (select m.to_name, m.to_email, m.to_phone, m.sent_at, m.detail from messages_sent m
                           where m.hotel_id = $1 and m.about_kind = 'invoice' and m.about_id = t.about_id
                             and m.channel = t.channel order by m.sent_at desc, m.id desc limit 1) last on true
      where $4::date is null or coalesce(i.business_date, app.hotel_day($1, i.issued_at)) = $4::date
      order by i.issued_at desc, t.channel`,
    [hotelId, ids, ways, issuedOn]);
  return rows.map((r) => {
    const o = owed.get(`${r.id}:${r.channel}`);
    return {
      number: r.number, channel: r.channel,
      state: r.delivered ? "delivered" : o ? (r.tries ? "retrying" : "queued") : "failed",
      guest: r.guest ?? o?.guest.name ?? null,
      to: r.to ?? (r.channel === "email" ? o?.guest.email : o?.guest.phone) ?? null,
      tries: r.tries, at: r.at, detail: r.detail, issuedOn: r.issued_on,
    };
  });
}

/** The sweep's pass: the invoices owed by themselves, each sent as its issuer. */
export async function runInvoices(
  asNobody: <T>(fn: (c: Client) => Promise<T>) => Promise<T> = (fn) => withUser("", fn),
  asPerson: <T>(staffId: string, fn: (c: Client) => Promise<T>) => Promise<T> = (id, fn) => withUser(id, fn),
): Promise<InvoiceSweep> {
  const result: InvoiceSweep = { due: 0, sent: 0 };
  const pace = perSweep();
  if (!canSend() || pace === null) return result;
  const owed = await asNobody((c) => owedByItself(c, null));
  result.due = owed.length;
  for (const o of owed.filter((x) => x.issuedBy).slice(0, pace)) {
    try {
      const answer = await asPerson(o.issuedBy!, (c) => sendOne(c, o, null));
      if (answer.ok) result.sent += 1;
    } catch (error) {
      console.error("[guest-messaging] could not send invoice", o.number,
        error instanceof Error ? error.message : error);
    }
  }
  return result;
}

export const invoiceSends = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });

invoiceSends.post("/:code/invoices/:number{.+}/send", async (c) => {
  if (!canSend()) return c.json(refuse(NOT_CONNECTED), 503);
  const anyway = (await c.req.json<{ anyway?: unknown }>().catch(() => ({}) as { anyway?: unknown })).anyway === true;
  const result = await withSession(c.get("subject"), async (client, session) => {
    const { rows } = await client.query<{ id: string; hotel_id: string; is_note: boolean }>(
      `select i.id::text, i.hotel_id::text, i.credits_id is not null as is_note
         from invoices i join hotels h on h.id = i.hotel_id
        where h.code = upper($1) and i.number = $2`,
      [c.req.param("code"), c.req.param("number")]);
    const invoice = rows[0];
    if (!invoice) return null;
    if (invoice.is_note) return refuse("A credit note is not sent to the guest.");
    const owed = await invoicesOwed(client, invoice.hotel_id, invoice.id, NO_CAP);
    if (owed.length === 0) {
      return refuse("It has been delivered to the guest already, or the guest has no email address.");
    }
    /* RECORD ONLY (288): one explicit yes, then it goes. */
    if (!anyway && await recordOnly(client, { about: { kind: "invoice", id: invoice.id } })) return askFirst();
    const failed: string[] = [];
    for (const o of owed) {
      const answer = await sendOne(client, o, { id: session.staffId, name: session.fullName }, anyway);
      if (!answer.ok) failed.push(answer.reason);
    }
    return failed.length ? refuse(failed.join(" ")) : { ok: true as const };
  });
  if (!result) return c.json({ error: "No such invoice." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── SAVE PDF (the owner, 3 December): the PDF the guest is emailed ─
   GET /api/hotels/:code/invoice-pdf/:number - the copy kept when it was
   issued (api/src/keptCopies.ts), byte for byte; for one issued before copies
   were kept, drawn now by the same renderer (invoiceDocument.ts) from the
   invoice's own stored figures - one layout everywhere. A credit note too.
   Whoever may open the invoice (the role gate's bills). A test hotel's is
   marked TEST · NOT VALID, as its print is. */
invoiceSends.get("/:code/invoice-pdf/:number{.+}", async (c) => {
  const file = await withSession(c.get("subject"), async (client) => {
    const { rows: [invoice] } = await client.query<{ id: string; hotel_id: string; number: string }>(
      `select i.id::text, i.hotel_id::text, i.number from invoices i join hotels h on h.id = i.hotel_id
        where h.code = upper($1) and i.number = $2`, [c.req.param("code"), c.req.param("number")]);
    if (!invoice) return null;
    /* Only a copy the server kept (keptCopies.ts writes under `kept/`), never
       simply the newest file attached (audit 18 Dec, item 3). */
    const { rows: [kept] } = await client.query<{ storage_key: string }>(
      `select storage_key from attachments
        where hotel_id = $1 and subject_table = 'invoices' and subject_id = $2::uuid
          and content_type = 'application/pdf' and storage_backend = 'disk'
          and storage_key like $1::text || '/kept/%'
        order by uploaded_at desc limit 1`, [invoice.hotel_id, invoice.id]);
    const name = `Tax-invoice-${invoice.number.replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;
    if (kept) {
      try { return { name, bytes: new Uint8Array(await storage.get(kept.storage_key)) }; } catch { /* drawn below */ }
    }
    const facts = await invoiceFacts(client, invoice.hotel_id, invoice.number);
    if (!facts) return null;
    const drawn = await invoiceFile(facts, await isTestHotelId(client, invoice.hotel_id),
      await invoiceBrand(client, invoice.hotel_id));
    return { name, bytes: drawn.bytes };
  });
  if (!file) return c.json({ error: "No such invoice." }, 404);
  return c.body(file.bytes as unknown as ArrayBuffer, 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${file.name}"`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
});
