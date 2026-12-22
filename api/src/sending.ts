import { createHash, randomUUID } from "node:crypto";
import type { Client } from "./db.ts";
import { NOTHING_SENT } from "./testHotels.ts";
import { isInternalAddress } from "./identity.ts";

/* ══════════════════════════════════════════════════════════════════
   THE ONE DOOR OUT OF THE PMS

   Every message the hotel sends a guest — a bill, a voucher, a booking
   confirmation, a review request, an offer — leaves through this file
   and through nothing else. Three services are built on it (guest
   messaging, reviews, marketing) and none of them may call n8n itself:
   a second caller is a second set of rules about what may be sent, a
   second place the secret lives, and a second record of what went.

   THE SHAPE, and it is the owner's (D17-87): the PMS sends the DATA as
   JSON and n8n writes the message. The wording, the mailbox, the
   signature and the WhatsApp template all live in n8n, where the owner
   changes them without a deploy. This file knows nothing about them.

   THE DOCUMENT GOES WITH IT (D18-20, 18 September): the exact A4 the
   desk prints, base64 inside the same POST. Not a link — a link would
   need a public address for a private document and a token to expire,
   which is a second guest door built for a machine that is already
   sitting on this server. One POST carries it.

   THE SECRET. The webhook address is open to the internet, because that
   is what a webhook is. Every call carries `x-fidato-secret` and each
   workflow's webhook refuses anything without it (deploy/n8n/IMPORT.md).
   Each workflow has its own. They live ONLY in the server's settings -
   never in the repository, a screen, a test file or a chat.

   UNTIL THE OWNER HAS BUILT THE WORKFLOW, nothing sends. `canSend()` is
   false, every screen says so plainly rather than offering a button that
   fails, and NO ROW IS WRITTEN: a record of what was never attempted is
   a log of the system's own unfinished state, not of anything anybody
   did.
   ══════════════════════════════════════════════════════════════════ */

/* ── ONE SENDER (D27-186, 30 September) ─────────────────────────────
   The PMS runs no n8n of its own for guests. It decides what and when,
   as before; the sending is done by ONE new workflow in the CRS's n8n
   (deploy/n8n/pms-send-crs.json): the voucher, every email, and on
   WhatsApp the check-in code, the check-in link, the stay reminder and
   the review request.

   It sends from the ONE Fidato WhatsApp number (D27-101), a setting here
   and not in the workflow's file: WHATSAPP_PHONE_NUMBER_ID travels in
   every WhatsApp message as `from.phoneNumberId`.

   THE MARKET-TO-REVENUE APP'S WORKFLOW IS NOT USED FOR NOW. It sent the
   other WhatsApp messages until 30 September (D27-98); the owner keeps
   that app separate, and the PMS only shows its leads. One job of it is
   kept for the day its two settings are filled in: telling the sales
   inbox that a guest is booked (D27-104, `send` below). Without them that
   step is skipped - not tried, and not written down as failed.

   Read at CALL time, not at import. `api/src/env.ts` reads once and
   freezes, which is right for everything that must be true at boot -
   but these are allowed to be absent, and the tests start a fake
   receiver on a random port and point them at it. */
function target(urlName: string, secretName: string): { url: string; secret: string } | null {
  const url = process.env[urlName];
  const secret = process.env[secretName];
  return url && secret ? { url, secret } : null;
}
const crsTarget = () => target("CRS_N8N_URL", "CRS_N8N_SECRET");
const m2rTarget = () => target("M2R_N8N_URL", "M2R_N8N_SECRET");

const whatsappNumberId = () => process.env["WHATSAPP_PHONE_NUMBER_ID"] || null;

/** Whether anything can be sent at all: the CRS's workflow and the
    number. One answer for every screen - half a setup would send the
    emails and not the check-in code, which nobody could explain at the
    desk. A screen asks this BEFORE it offers to send, so nobody presses a
    button that was never going to work. */
export const canSend = (): boolean => crsTarget() !== null && whatsappNumberId() !== null;

/** A message id that is the same every time it is worked out from the
    same parts - the sweep's third try at one booking's confirmation is
    the SAME message as its first. The workflow drops an id it has sent
    already, so a retry after a timeout (sent, but the answer was lost)
    never reaches the guest twice. */
export function messageIdFor(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join(":"), "utf8").digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** The sentence every screen shows where it cannot send. One wording, so
    the desk reads the same thing wherever it meets this. */
export const NOT_CONNECTED =
  "Sending is not set up yet. Bills and vouchers print and download as usual; "
  + "nothing goes by WhatsApp or email until the sending workflow's address, its "
  + "secret and the WhatsApp number are in the server's settings.";

export interface SendableFile {
  /** What the guest sees the attachment called. */
  name: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface Message {
  /** The same on every try of the same message (`messageIdFor`), so the
      workflow sends it once. Absent: a new message, a new id. */
  id?: string;
  /** The PMS decides per message; n8n branches on the same word. */
  channel: "whatsapp" | "email";
  /** bill, voucher, confirmation, review, offer… a word, not an enum:
      a new kind of message is not a migration. */
  kind: string;
  hotel: { id: string; code: string; name: string; phone?: string | null };
  to: { name?: string | null; phone?: string | null; email?: string | null };
  /** Everything n8n needs to write the message, as the owner asked. */
  document?: {
    number?: string | null;
    date?: string | null;
    total?: string | null;
    currency?: string | null;
    lines?: Array<{ label: string; amount: string }>;
  } | null;
  /** The A4 the desk prints (D18-20). */
  file?: SendableFile | null;
  /** Several documents in one email (D27-371: the daily reports, a PDF
      each), posted as `files`; the first also goes as `file`, so a
      workflow that reads only `file` still attaches one. */
  files?: SendableFile[] | null;
  /** Values this KIND of message needs and a document does not — the guest
      link's six-digit code is the first, read in n8n as `{{$json.data.code}}`.
      Kept as plain named strings rather than a second shape per kind: the
      wording lives in n8n, and a new kind of message should not be a change
      to this file. */
  data?: Record<string, string> | undefined;
  /** The hotel's own finished words for this email (D22D-11), beside the
      facts above: the workflow writes the email from them when they are here,
      and in its own words when not (D17-87, as before). Plain text; the
      workflow escapes it. Email only: Meta approves a WhatsApp template. */
  wording?: { subject: string; body: string } | null;
  /** What it is about, so the desk can answer "was it sent?" */
  about?: { kind: string; id: string } | null;
  /** In place of `about`, one email about several things (D27-371): one
      row each, each with the file at the same place in `files`, all sent
      or failed together. */
  abouts?: Array<{ kind: string; id: string }>;
  /** Null where the system sent it by itself. */
  sentBy?: { id: string; name: string } | null;
  /** A desk press on a record-only booking, after the clerk's one explicit
      yes ("Send anyway?", 289). Never set by a sweep. */
  anyway?: boolean;
}

export type SendResult =
  | { ok: true; id: string; note?: string }
  | { ok: false; reason: string };

/** The receiver gets twenty seconds. Beyond that a clerk is standing at a
    desk watching a spinner, and n8n taking longer than that means it is
    not going to answer at all. */
const TIMEOUT_MS = 20_000;

/** A guest without the address for the way it is going cannot be sent to.
    Said plainly, because the answer is to fill it in on the booking. */
function addressFor(message: Message): string | null {
  const to = message.channel === "whatsapp" ? message.to.phone : message.to.email;
  /* A user ID's sign-in address is nobody's mailbox (287): never sent to. */
  if (message.channel === "email" && isInternalAddress(to)) return null;
  return to?.trim() || null;
}

/** One POST to one workflow, and what to write down about it. */
async function post(
  to: { url: string; secret: string }, body: unknown, timeoutMs: number, inWords: string,
): Promise<{ ok: boolean; detail: string; ownWords?: boolean }> {
  try {
    const answer = await fetch(to.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-fidato-secret": to.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    /* THE RECEIVER'S ANSWER IS SHOWN TO A CLERK, so it is trimmed to a
       sentence rather than pasted whole. It is also UNTRUSTED: it goes
       into a text column and is never executed. */
    const text = (await answer.text().catch(() => "")).slice(0, 2000);
    if (!answer.ok) {
      return { ok: false, detail: `The receiver refused it (${answer.status}). ${text.slice(0, 200).trim()}` };
    }
    return delivery(text, answer.status);
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error && error.name === "TimeoutError"
        ? `The receiver did not answer within ${inWords} seconds. ${MAY_HAVE_GONE}`
        : `Could not reach the receiver. ${(error as Error)?.message ?? ""} ${MAY_HAVE_GONE}`.replace(/\s+/g, " ").trim(),
    };
  }
}

/** Said where no answer came: the next try carries the same message id, and
    the workflow never sends an id twice (`messageIdFor`). */
export const MAY_HAVE_GONE = "It may have gone: it is tried again with the same message id, which is never sent twice.";

/* ── WHAT THE ANSWER MEANS (3 December, lane EQ) ───────────────────
   The CRS's workflow answers only AFTER its email or WhatsApp step - an
   error from that step answers 502 - so a 2xx is the mail server's (or
   Meta's) own yes, not n8n's hand-over. Since the 3 December paste it also
   says what that server answered (`mail`, or `whatsapp` with Meta's id), and
   `duplicate` for a retry it had sent already. A 2xx that says `ok: false`
   is not taken as sent. An older workflow answers `{ ok: true }`, which still
   came after its send. */
function delivery(text: string, status: number): { ok: boolean; detail: string; ownWords?: boolean } {
  let said: { ok?: unknown; duplicate?: unknown; mail?: unknown; whatsapp?: unknown; error?: unknown; wording?: unknown } = {};
  try { said = JSON.parse(text) ?? {}; } catch { /* a plain-text answer: the status is all */ }
  return { ...taken(said, status), ownWords: said.wording === true || said.duplicate === true };
}

function taken(
  said: { ok?: unknown; duplicate?: unknown; mail?: unknown; whatsapp?: unknown; error?: unknown }, status: number,
): { ok: boolean; detail: string } {
  const words = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").slice(0, 200).trim() : "");
  if (said.ok === false) {
    return { ok: false, detail: `The receiver answered ${status} but said it was not sent. ${words(said.error)}`.trim() };
  }
  if (said.duplicate === true) return { ok: true, detail: "Delivered on an earlier try: the workflow had sent it already." };
  if (words(said.mail)) return { ok: true, detail: `Delivered to the mail server, which answered: ${words(said.mail)}` };
  if (words(said.whatsapp)) return { ok: true, detail: `Delivered to WhatsApp (${words(said.whatsapp)}).` };
  return { ok: true, detail: `The receiver took it (${status}).` };
}

/** The email went, but from a workflow older than D22D-11's paste: it wrote its
    own words and never read the hotel's (deploy/n8n/OWNER-STEPS.md, part 8).
    Recorded, and said to the clerk. */
export const NOT_IN_OUR_WORDS =
  "The email went in the standard wording, not these words: the sending workflow has not been updated yet. "
  + "Tell the owner.";

/** One line, whatever was typed: a line break in a subject starts a new mail header. */
const oneLine = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replace(/ {2,}/g, " ").trim();

/** The inbox is told first, and briefly: a guest who replies at once finds
    themselves already a booked guest. Ten seconds, because a clerk is
    waiting on the voucher behind it. */
const MARK_TIMEOUT_MS = 10_000;

export async function send(client: Client, message: Message): Promise<SendResult> {
  /* ⚠ D27-296: NOTHING LEAVES A TEST HOTEL - asked first, whatever is set up.
     Written down as the attempt's outcome (failed, in these words), so a
     sweep that counts its tries stops at its limit and the desk reads why.
     ONE EXCEPTION (288, the owner, 2 December): the training hotel sends a
     booking's own messages, each marked DEMO (`demoBody` below). */
  const { rows: [hotel] } = await client.query<{ test: boolean; training: boolean }>(
    "select app.is_test_hotel($1::uuid) as test, app.is_training_hotel($1::uuid) as training",
    [message.hotel.id]);
  const demo = hotel?.training === true && DEMO_KINDS.has(message.kind);
  if (hotel?.test && !demo) {
    await record(client, message, "failed", NOTHING_SENT);
    return { ok: false, reason: NOTHING_SENT };
  }
  /* The training hotel's sign-in code goes by email, where it is marked DEMO:
     WhatsApp's authentication template holds the code alone (audit 12). */
  if (demo && message.kind === "guest-link-code" && message.channel === "whatsapp") {
    await record(client, message, "failed", TRAINING_CODE_BY_EMAIL);
    return { ok: false, reason: TRAINING_CODE_BY_EMAIL };
  }

  /* RECORD ONLY (288): a booking saved to send nothing is sent nothing, unless
     a clerk said yes to "Send anyway?". Not attempted, so not written down;
     the sweeps never ask for one (jobs.ts, invoices.ts). The guest's own
     sign-in code is the guest asking, and goes. */
  if (!message.anyway && message.kind !== "guest-link-code" && await recordOnly(client, message)) {
    return { ok: false, reason: RECORD_ONLY };
  }

  if (!canSend()) return { ok: false, reason: NOT_CONNECTED };
  const crs = crsTarget()!;

  const to = addressFor(message);
  if (!to) {
    return {
      ok: false,
      reason: message.channel === "whatsapp"
        ? "This booking has no telephone number, so there is nowhere to send it."
        : "This booking has no email address, so there is nowhere to send it.",
    };
  }

  const firstFile = message.file ?? message.files?.[0] ?? null;
  const body = {
    messageId: message.id ?? randomUUID(),
    /* The CRS workflow reads no action; "mark" is the sales inbox being
       told about a guest, below. */
    action: "send" as "send" | "mark",
    channel: message.channel,
    kind: message.kind,
    ...(message.channel === "whatsapp" ? { from: { phoneNumberId: whatsappNumberId() } } : {}),
    hotel: {
      code: message.hotel.code, name: message.hotel.name,
      phone: message.hotel.phone ?? null,
    },
    to: {
      name: message.to.name ?? null,
      phone: message.to.phone ?? null,
      email: message.to.email ?? null,
    },
    document: message.document ?? null,
    ...(message.data ? { data: message.data } : {}),
    ...(message.wording && message.channel === "email"
      ? { wording: { subject: oneLine(message.wording.subject), body: message.wording.body } } : {}),
    /* base64, and named, so the workflow forwards it without knowing what
       is in it. Absent rather than null when there is no document, so a
       workflow can branch on its presence. */
    ...(firstFile ? { file: posted(firstFile) } : {}),
    ...(message.files?.length ? { files: message.files.map(posted) } : {}),
    sentBy: message.sentBy?.name ?? null,
  };
  if (demo) demoBody(body);

  /* A WHATSAPP STILL REACHES THE SALES INBOX when the guest replies - one
     number for both apps (D27-101) - so that inbox is told first that this
     is a booked guest, or their reply starts the greeting bot (D27-104).
     Without the document: the inbox needs the guest, not the PDF. A failed
     mark does not stop the message; it is written down.

     ONLY WHERE THE INBOX'S WORKFLOW IS SET UP (D27-186). It is not, for
     now: then nothing is asked of it, and nothing is written about it. */
  let marked = "";
  const inbox = m2rTarget();
  if (inbox && message.channel === "whatsapp") {
    const { file: _file, files: _files, ...rest } = body as typeof body & { file?: unknown; files?: unknown };
    const mark = await post(inbox, { ...rest, action: "mark" }, MARK_TIMEOUT_MS, "ten");
    if (!mark.ok) marked = ` The sales inbox was not told the guest is booked: ${mark.detail}`;
  }

  const answer = await post(crs, body, TIMEOUT_MS, "twenty");
  const status: "sent" | "failed" = answer.ok ? "sent" : "failed";
  const note = answer.ok && body.wording && !answer.ownWords ? NOT_IN_OUR_WORDS : null;
  const detail = answer.detail + marked + (note ? ` ${note}` : "");

  const id = await record(client, message, status, detail.slice(0, 500));

  return status === "sent"
    ? { ok: true, id, ...(note ? { note } : {}) }
    : { ok: false, reason: detail };
}

/* ══════════════════════════════════════════════════════════════════
   DEMO (288): what the training hotel may send, and how it is marked

   A booking's own messages only - the voucher both ways (the sweep, Send
   voucher, Send check-in link), the guest's sign-in code and the invoice
   email. Never a report, an alert or a review request: those stay refused
   as every test hotel's are. Only to an address or number somebody typed on
   that DEMO booking - the demo's own guests carry none (load-demo.ts).

     email     `demo` in the POST: the workflow puts "[DEMO] " before the
               subject and DEMO_LINE at the top and the foot of the letter
               (deploy/n8n/pms-send-crs.json, its "Mark DEMO" node: a wrapper
               at send time around whatever body the email has)
     WhatsApp  every message is a Meta template with no free text, so DEMO
               goes into its first variable: the guest's name, which is the
               voucher template's {{name_1}}
     the PDF   TEST · NOT VALID as a test hotel's always is, named "DEMO-..."
   ══════════════════════════════════════════════════════════════════ */
export const DEMO_KINDS: ReadonlySet<string> =
  new Set(["booking-confirmation", "booking-voucher", "guest-link-code", "invoice"]);
export const DEMO_SUBJECT = "[DEMO] ";
export const DEMO_LINE = "This is a demo message from Fidato Training Hotel. It is not a real booking.";
export const DEMO_WHATSAPP = "DEMO · not a real booking — ";
/** The training hotel's code on WhatsApp, refused (audit 12): the guest's page sends it by email. */
export const TRAINING_CODE_BY_EMAIL =
  "The training hotel sends the sign-in code by email only, marked DEMO: WhatsApp's code message cannot carry the mark.";

type Posted = { name: string; contentType: string; base64: string };
function demoBody(body: {
  channel: string; data?: Record<string, string>; file?: Posted; files?: Posted[];
} & Record<string, unknown>): void {
  body["demo"] = { subject: DEMO_SUBJECT, line: DEMO_LINE };
  if (body.channel === "whatsapp") {
    body.data = { ...body.data, guestName: `${DEMO_WHATSAPP}${body.data?.["guestName"] ?? ""}` };
  }
  const named = (f: Posted) => ({ ...f, name: `DEMO-${f.name}` });
  if (body.file) body.file = named(body.file);
  if (body.files) body.files = body.files.map(named);
}

/** Said where a record-only booking is refused a message (288). */
export const RECORD_ONLY = "This booking was saved as record only, so nothing is sent to the guest.";

/** A desk press on a record-only booking: the question, answered 409 with
    `recordOnly`, and the screen sends again with `anyway: true` on a yes. */
export const ASK_FIRST = "This booking was saved as record only. Send anyway?";
export const askFirst = () => ({ ok: false as const, reason: ASK_FIRST, recordOnly: true as const });

/** Is what this message is about a record-only booking (288)? */
export async function recordOnly(client: Client, message: Pick<Message, "about" | "abouts">): Promise<boolean> {
  const about = message.about ?? message.abouts?.[0] ?? null;
  if (!about) return false;
  const { rows } = await client.query<{ off: boolean }>(
    "select app.messages_off($1, $2) as off", [about.kind, about.id]);
  return rows[0]?.off === true;
}

const posted = (f: SendableFile) =>
  ({ name: f.name, contentType: f.contentType, base64: Buffer.from(f.bytes).toString("base64") });

/* ⚠ THROUGH THE DEFINER FUNCTION, NOT A BARE INSERT (migration 117).
   `messages_sent` is FORCE row-secured and scoped to
   `app.auth_hotel_ids()`, which answers for a signed-in member of
   staff — and most messages have no staff behind them at all. The
   guest's own door was the first caller and was refused outright; the
   confirmation the CRS triggers, the reminder the day before and the
   review request after check-out would all have been refused the same
   way. Found by this file's own test, 19 September.

   The hotel is named by a caller that already reached the booking
   legitimately. Reading what was sent is still governed by the
   policy on the table, unchanged.

   ONE ROW PER THING IT IS ABOUT (D27-371): the daily reports go in one
   email, and each report is still written down for its address on its own,
   with its own PDF - so a report is never sent twice and a failed email is
   tried again for every report in it. The first row's id is the answer. */
async function record(
  client: Client, message: Message, status: "sent" | "failed", detail: string,
): Promise<string> {
  const files = message.files ?? [message.file ?? null];
  let first = "";
  for (const [i, about] of (message.abouts ?? [message.about ?? null]).entries()) {
    const file = files[i] ?? null;
    const { rows } = await client.query<{ id: string }>(
      `select app.record_message_sent(
         $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::integer, $11, $12, $13::uuid
       )::text as id`,
      [message.hotel.id, message.channel, message.kind,
       message.to.name ?? null, message.to.phone ?? null, message.to.email ?? null,
       about?.kind ?? null, about?.id ?? null,
       file?.name ?? null, file?.bytes.byteLength ?? null,
       status, detail, message.sentBy?.id ?? null]);
    first ||= rows[0]!.id;
  }
  return first;
}
