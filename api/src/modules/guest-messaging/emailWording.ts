import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import {
  canSend, recordOnly, send, DEMO_KINDS, NOT_CONNECTED, RECORD_ONLY, type Message,
} from "../../sending.ts";
import { NOTHING_SENT } from "../../testHotels.ts";
import { claimTurn, linkFromDatabase, messageFor, sendVoucher, withVoucher, KIND, NO_VOUCHER, type Due } from "./jobs.ts";
import { money, voucherFigures, type VoucherExtra, type VoucherRoom } from "./voucherDocument.ts";
import { fieldsNotKnown, fill, withLink, FIELDS, TEMPLATES, type TemplateKind, type Wording } from "./emailTemplates.ts";

/* ══════════════════════════════════════════════════════════════════
   THE HOTEL'S OWN EMAIL WORDING, AND SEND EMAIL ON THE BOOKING
   (the owner's D22D-11, 22 December; migration 350)

     GET    /:code/email-templates            the switch, the five emails as
                                              they read now, and the fields
     PUT    /:code/email-templates            the switch, on or off
     PUT    /:code/email-templates/:kind      this hotel's words for one
     DELETE /:code/email-templates/:kind      back to the standard wording
     POST   /:code/email-templates/:kind/preview   the words as typed, filled
                                              in from a real booking; sends
                                              and saves nothing
     GET    /:code/stays/:id/emails           the emails that fit this booking,
                                              finished, and why none can go
     POST   /:code/stays/:id/emails/:kind     send one, in the words posted

   OFF AT EVERY HOTEL UNTIL IT IS SWITCHED ON (hotels.own_email_wording). Off,
   nothing here is read by any email and every write but the switch is refused.

   NOTHING NEW GOES BY ITSELF. The two emails that go by themselves today - the
   voucher email and the hold reminder - go in the hotel's words where it wrote
   some (`ownWording`, asked where each is made); the cancellation, the hold and
   the thank you go only when a person presses Send.
   ══════════════════════════════════════════════════════════════════ */

export const emailWording = new Hono<{ Variables: { subject: string } }>();

export const WORDING_OFF =
  "Our own email wording is off at this hotel. The owner, an Admin or the GM switches it on in Settings > Messages > Email wording.";
const NO_SUCH = { error: "No such property, or it is not yours to set up." };
const NO_EMAIL = "This booking has no email address, so there is nowhere to send it.";
const refuse = (reason: string) => ({ ok: false as const, reason });

/* ── A booking's own values ─────────────────────────────────────── */

interface Facts {
  reference: string; status: string; guestName: string; email: string | null; phone: string | null;
  checkIn: string; checkOut: string; heldUntil: string | null;
  hotel: { id: string; code: string; name: string; phone: string | null; address: string | null };
  rooms: VoucherRoom[] | null; extras: VoucherExtra[] | null; received: number;
  bill: { total: number; paid: number; balance: number } | null;
}

async function factsOf(client: Client, id: string): Promise<Facts | null> {
  const { rows } = await client.query<{ facts: Facts | null }>("select app.email_facts($1::uuid) as facts", [id]);
  return rows[0]?.facts ?? null;
}

const asWritten = (iso: string) => iso.split("-").reverse().join("/");

/** "Superior"; for a group, "2 x Superior, 1 x Deluxe". */
function roomTypes(rooms: VoucherRoom[]): string | null {
  if (rooms.length < 2) return rooms[0]?.roomType ?? null;
  const count = new Map<string, number>();
  for (const r of rooms) count.set(r.roomType, (count.get(r.roomType) ?? 0) + 1);
  return [...count].map(([type, n]) => `${n} x ${type}`).join(", ");
}

/** Each field's value for one booking, by the field's name; a value the system
    does not hold is left out, and prints a dash (`fill`). */
export function valuesOf(f: Facts): Record<string, string | null> {
  const over = f.status === "checked_out" || f.status === "cancelled";
  /* The voucher's own arithmetic, so an email and its voucher agree. */
  const total = over ? f.bill?.total ?? null : voucherFigures(f.rooms ?? [], f.extras ?? []).total;
  const paid = over ? f.bill?.paid ?? null : f.received;
  const balance = over ? f.bill?.balance ?? null : total === null ? null : Math.max(0, total - f.received);
  return {
    "Guest name": f.guestName,
    "Booking number": f.reference,
    "Arrival": asWritten(f.checkIn),
    "Departure": asWritten(f.checkOut),
    "Room type": roomTypes(f.rooms ?? []),
    "Hotel name": f.hotel.name,
    "Hotel phone": f.hotel.phone,
    "Hotel address": f.hotel.address,
    "Total": money(total),
    "Paid": money(paid),
    "Balance": money(balance),
    "Held until": f.heldUntil,
  };
}

/* ── The words of an email that goes by itself ──────────────────── */

/** The message with this hotel's own finished words, where it switched them on
    and wrote some for this email; otherwise the message exactly as it came. */
export async function ownWording(client: Client, message: Message): Promise<Message> {
  if (message.channel !== "email" || !message.about) return message;
  const { rows: [mine] } = await client.query<Wording>(
    "select subject, body from app.own_email_wording($1::uuid, $2)", [message.hotel.id, message.kind]);
  const facts = mine && await factsOf(client, message.about.id);
  if (!facts) return message;
  const values = valuesOf(facts);
  return { ...message, wording: {
    subject: fill(mine.subject, values),
    body: withLink(fill(mine.body, values), message.data?.["link"]),
  } };
}

/* ── Settings ───────────────────────────────────────────────────── */

async function hotelManaged(client: Client, code: string): Promise<{ id: string; on: boolean } | null> {
  const { rows } = await client.query<{ id: string; may: boolean; on: boolean }>(
    "select id::text, app.manages_hotel(id) as may, own_email_wording as on from hotels where code = upper($1)", [code]);
  return rows[0]?.may ? rows[0] : null;
}

const isKind = (k: string): k is TemplateKind => Object.hasOwn(TEMPLATES, k);

/** What is wrong with these words, in a sentence, or null. */
function problemWith(w: { subject?: unknown; body?: unknown }): string | null {
  if (typeof w.subject !== "string" || !w.subject.trim()) return "The subject is empty.";
  if (typeof w.body !== "string" || !w.body.trim()) return "The message is empty.";
  if (/[\p{Cc}\u2028\u2029]/u.test(w.subject)) return "The subject is one line, with no line break in it.";
  if (w.subject.trim().length > 200) return "The subject is at most 200 characters.";
  if (w.body.trim().length > 5000) return "The message is at most 5,000 characters.";
  return null;
}
function templateProblem(w: { subject?: unknown; body?: unknown }): string | null {
  const wrong = problemWith(w);
  if (wrong) return wrong;
  const unknown = fieldsNotKnown(`${w.subject as string}\n${w.body as string}`);
  return unknown.length
    ? `There is no field called ${unknown.map((u) => `{${u}}`).join(" or ")}. Pick the field from the list.` : null;
}
const wordsIn = async (c: { req: { json: <T>() => Promise<T> } }) =>
  (await c.req.json<{ subject?: unknown; body?: unknown; reference?: unknown }>().catch(() => null)) ?? {};
const trimmed = (w: { subject?: unknown; body?: unknown }): Wording =>
  ({ subject: (w.subject as string).trim(), body: (w.body as string).replace(/\r\n?/g, "\n").trim() });

/** This hotel's words where it wrote some, else the standard ones. */
async function wordsHere(client: Client, hotelId: string) {
  const { rows } = await client.query<Wording & { kind: string; by: string | null; at: string }>(
    `select t.kind, t.subject, t.body, p.full_name as by, t.changed_at::text as at
       from email_templates t left join staff p on p.id = t.changed_by where t.hotel_id = $1`, [hotelId]);
  return new Map(rows.map((r) => [r.kind, r]));
}

emailWording.get("/:code/email-templates", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelManaged(client, c.req.param("code"));
    if (!hotel) return null;
    const saved = await wordsHere(client, hotel.id);
    return {
      isOn: hotel.on,
      notConnected: canSend() ? null : NOT_CONNECTED,
      fields: FIELDS,
      templates: Object.entries(TEMPLATES).map(([kind, t]) => {
        const s = saved.get(kind);
        return { kind, label: t.label, when: t.when, subject: s?.subject ?? t.subject, body: s?.body ?? t.body,
          isOurs: !!s, changedBy: s?.by ?? null, changedAt: s?.at ?? null };
      }),
    };
  });
  return body ? c.json(body) : c.json(NO_SUCH, 404);
});

emailWording.put("/:code/email-templates", async (c) => {
  const input = await c.req.json<{ isOn?: unknown }>().catch(() => ({}) as { isOn?: unknown });
  if (typeof input?.isOn !== "boolean") return c.json({ error: "Say whether it is on or off." }, 400);
  const done = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelManaged(client, c.req.param("code"));
    if (!hotel) return false;
    await client.query("update hotels set own_email_wording = $2 where id = $1", [hotel.id, input.isOn]);
    return true;
  });
  return done ? c.json({ ok: true }) : c.json(NO_SUCH, 404);
});

emailWording.put("/:code/email-templates/:kind", async (c) => {
  const kind = c.req.param("kind");
  if (!isKind(kind)) return c.json({ error: "No such email." }, 404);
  const input = await wordsIn(c);
  const done = await withSession(c.get("subject"), async (client, session) => {
    const hotel = await hotelManaged(client, c.req.param("code"));
    if (!hotel) return null;
    if (!hotel.on) return refuse(WORDING_OFF);
    const wrong = templateProblem(input);
    if (wrong) return refuse(wrong);
    const w = trimmed(input);
    await client.query(
      `insert into email_templates (hotel_id, kind, subject, body, changed_by) values ($1, $2, $3, $4, $5)
       on conflict (hotel_id, kind) do update set subject = excluded.subject, body = excluded.body,
         changed_by = excluded.changed_by, changed_at = now()
       where (email_templates.subject, email_templates.body) is distinct from (excluded.subject, excluded.body)`,
      [hotel.id, kind, w.subject, w.body, session.staffId]);
    return { ok: true as const };
  });
  return done ? c.json(done, done.ok ? 200 : 409) : c.json(NO_SUCH, 404);
});

emailWording.delete("/:code/email-templates/:kind", async (c) => {
  const kind = c.req.param("kind");
  if (!isKind(kind)) return c.json({ error: "No such email." }, 404);
  const done = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelManaged(client, c.req.param("code"));
    if (!hotel) return null;
    if (!hotel.on) return refuse(WORDING_OFF);
    await client.query("delete from email_templates where hotel_id = $1 and kind = $2", [hotel.id, kind]);
    return { ok: true as const };
  });
  return done ? c.json(done, done.ok ? 200 : 409) : c.json(NO_SUCH, 404);
});

emailWording.post("/:code/email-templates/:kind/preview", async (c) => {
  const kind = c.req.param("kind");
  if (!isKind(kind)) return c.json({ error: "No such email." }, 404);
  const input = await wordsIn(c);
  const reference = typeof input.reference === "string" ? input.reference.trim() : "";
  const done = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelManaged(client, c.req.param("code"));
    if (!hotel) return null;
    if (!hotel.on) return refuse(WORDING_OFF);
    const wrong = templateProblem(input);
    if (wrong) return refuse(wrong);
    /* The booking typed, or the newest one this email is for. */
    const { rows: [r] } = await client.query<{ id: string }>(
      reference
        ? "select id::text from reservations where hotel_id = $1 and upper(reference) = upper($2)"
        : "select id::text from reservations where hotel_id = $1 and status = $2 order by created_at desc, id limit 1",
      [hotel.id, reference || TEMPLATES[kind].status]);
    const facts = r && await factsOf(client, r.id);
    if (!facts) {
      return refuse(reference ? `No booking ${reference} at this hotel.`
        : "No booking of this kind at this hotel yet. Type a booking number.");
    }
    const values = valuesOf(facts);
    const w = trimmed(input);
    return { ok: true as const, reference: facts.reference, subject: fill(w.subject, values), body: fill(w.body, values) };
  });
  return done ? c.json(done, done.ok ? 200 : 409) : c.json(NO_SUCH, 404);
});

/* ── Send email on the booking ──────────────────────────────────── */

const AN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The booking, read under the clerk's own session. The confirmation is the
    whole group's, about its first room, as the voucher is (D22-41). */
async function bookingHere(client: Client, code: string, id: string) {
  if (!AN_ID.test(id)) return null;
  const { rows: [b] } = await client.query<{ hotel_id: string; on: boolean; status: string; about: string; test: boolean; training: boolean }>(
    `select h.id::text as hotel_id, h.own_email_wording as on, r.status,
            (case when r.status = 'confirmed' then coalesce(app.group_lead(r.group_id), r.id) else r.id end)::text as about,
            app.is_test_hotel(h.id) as test, app.is_training_hotel(h.id) as training
       from reservations r join hotels h on h.id = r.hotel_id
      where r.id = $1 and h.code = upper($2)`, [id, code]);
  const facts = b && await factsOf(client, b.about);
  return b && facts ? { ...b, facts } : null;
}
type Booking = NonNullable<Awaited<ReturnType<typeof bookingHere>>>;

/** The emails that fit a booking as it stands: never "cancelled" to a guest who
    is expected. A reminder of a release needs a release. */
const fitting = (b: Booking) => (Object.keys(TEMPLATES) as TemplateKind[]).filter((k) =>
  TEMPLATES[k].status === b.status && (k !== "hold-reminder" || b.facts.heldUntil !== null));

/** Why nothing can go to this booking, in a sentence, or null. `send` refuses
    each of these again. */
async function whyNot(client: Client, b: Booking, kind: TemplateKind | undefined): Promise<string | null> {
  if (!kind) return `No email fits a booking that is ${b.status === "checked_in" ? "in house" : b.status.replace("_", " ")}.`;
  if (b.test && !(b.training && DEMO_KINDS.has(kind))) return NOTHING_SENT;
  if (await recordOnly(client, { about: { kind: "reservation", id: b.about } })) return RECORD_ONLY;
  if (!canSend()) return NOT_CONNECTED;
  return b.facts.email ? null : NO_EMAIL;
}

emailWording.get("/:code/stays/:id/emails", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const b = await bookingHere(client, c.req.param("code"), c.req.param("id"));
    if (!b) return null;
    if (!b.on) return refuse(WORDING_OFF);
    const kinds = fitting(b);
    const saved = await wordsHere(client, b.hotel_id);
    const values = valuesOf(b.facts);
    return {
      ok: true as const, email: b.facts.email, whyNot: await whyNot(client, b, kinds[0]),
      emails: kinds.map((kind) => {
        const w = saved.get(kind) ?? TEMPLATES[kind];
        return { kind, label: TEMPLATES[kind].label, adds: TEMPLATES[kind].adds ?? null,
          subject: fill(w.subject, values), body: fill(w.body, values) };
      }),
    };
  });
  if (!body) return c.json({ error: "No such booking." }, 404);
  return c.json(body, body.ok ? 200 : 409);
});

emailWording.post("/:code/stays/:id/emails/:kind", async (c) => {
  const kind = c.req.param("kind");
  if (!isKind(kind)) return c.json({ error: "No such email." }, 404);
  const input = await wordsIn(c);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const b = await bookingHere(client, c.req.param("code"), c.req.param("id"));
    if (!b) return null;
    if (!b.on) return refuse(WORDING_OFF);
    if (!fitting(b).includes(kind)) {
      return refuse(`"${TEMPLATES[kind].label}" does not fit this booking as it stands now. Open it again.`);
    }
    const no = await whyNot(client, b, kind);
    if (no) return refuse(no);
    const wrong = problemWith(input);
    if (wrong) return refuse(wrong);
    /* Finished words only: a field typed here would reach the guest as typed. */
    const words = trimmed(input);
    const left = /\{[^{}\n]+\}/.exec(`${words.subject}\n${words.body}`);
    if (left) return refuse(`Write out ${left[0]} first: a field is filled in only in the template.`);

    const f = b.facts;
    const due: Due = {
      kind: KIND.confirmation, channel: "email", reservationId: b.about, reference: f.reference,
      hotel: f.hotel, guest: { name: f.guestName, phone: f.phone, email: f.email },
      whatsappAgreed: false, checkIn: f.checkIn, checkOut: f.checkOut,
      nights: Math.round((Date.parse(f.checkOut) - Date.parse(f.checkIn)) / 86_400_000), held: false,
    };
    const confirming = kind === KIND.confirmation;
    /* The sweep must not be half-way through the same confirmation (D27-35). */
    if (confirming) await claimTurn(client, KIND.confirmation, b.about);
    const link = confirming ? await linkFromDatabase(client, due) : "";
    /* Not the once-only id: a press is a new message, as Send check-in link's. */
    const { id: _once, ...fresh } = messageFor(due, link)!;
    const message = confirming ? await withVoucher(client, fresh) : { ...fresh, kind };
    if (confirming && !message?.file) return refuse(NO_VOUCHER);
    const answer = await (confirming ? sendVoucher : send)(client, {
      ...message!, wording: { subject: words.subject, body: withLink(words.body, link) },
      sentBy: { id: session.staffId, name: session.fullName },
    });
    return answer.ok ? { ok: true as const, note: answer.note ?? null } : refuse(answer.reason);
  });
  if (!result) return c.json({ error: "No such booking." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});
