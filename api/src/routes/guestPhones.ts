import { Hono } from "hono";
import { randomBytes } from "node:crypto";
import { withSession } from "../auth.ts";
import { A_UUID, DESK_REFUSED, deskAt, sha256 } from "./guestDoorKit.ts";
import { CONSENT_VERSION } from "./guestConsent.ts";

/* ══════════════════════════════════════════════════════════════════
   TWO PHONES PER BOOKING (the owner's D7-3, 7 December; migration 302)

   The guest's page opens only on a phone that answered the code (or
   Google, or DigiLocker), and on at most TWO phones per booking.

   · A PHONE IS A DEVICE SECRET: 32 random bytes the page keeps on the
     phone beside the unlock (localStorage, the door's existing way, rule 3)
     and sends with every answer to the code. Only its sha256 reaches the
     database. Every way in answers and binds in ONE statement
     (`app.guest_code_answer_on` and its two siblings): the database counts
     the stay's live phones and refuses a third, deleting the unlock it
     just made. The raw answers are no longer the door's to call.
   · A link opened on a new phone always needs the code: the device secret
     never opens anything by itself - it only says which phone this is.
   · THE DESK'S "Reset phones" (DESK_ROLES, as online check-in) ends both
     phones: their unlocks stop answering at once, and the next phone to
     answer the code is the first of two again.

     GET  /api/hotels/:code/stays/:id/guest-page          consent and phones
     POST /api/hotels/:code/stays/:id/guest-phones/reset  sign out both
   ══════════════════════════════════════════════════════════════════ */

export const PHONES_FULL = "This page is already open on two phones. Ask the desk to reset it.";

/** This phone's device secret as the page sent it, or a new one - and its
    hash. Only a secret of the shape the door makes is kept; anything else
    is a phone the door has not seen. */
export function deviceFrom(body: { device?: unknown }): { device: string; hash: string } {
  const sent = typeof body.device === "string" && /^[A-Za-z0-9_-]{43}$/.test(body.device)
    ? body.device : null;
  const device = sent ?? randomBytes(32).toString("base64url");
  return { device, hash: sha256(device) };
}

export const phonesDesk = new Hono<{ Variables: { subject: string } }>();

/* The stay's guest page as the desk sees it (the stay panel): whether the
   guest agreed to the notice as it is now, and on how many phones the page
   is open. Under the clerk's own session: another hotel's stay is not there. */
phonesDesk.get("/:code/stays/:id/guest-page", async (c) => {
  const stay = c.req.param("id");
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await deskAt(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!A_UUID.test(stay)) return { consent: null, phones: 0 };
    const { rows: [it] } = await client.query<{ agreed_at: string | null; way: string | null; phones: number }>(
      `select (select c.agreed_at from guest_consents c
                where c.reservation_id = $1 and c.hotel_id = $2 and c.notice_version = $3
                order by c.agreed_at desc limit 1) as agreed_at,
              (select c.way from guest_consents c
                where c.reservation_id = $1 and c.hotel_id = $2 and c.notice_version = $3
                order by c.agreed_at desc limit 1) as way,
              (select count(*)::int from guest_devices d
                where d.reservation_id = $1 and d.hotel_id = $2 and d.reset_at is null) as phones`,
      [stay, hotelId, CONSENT_VERSION]);
    return {
      consent: it?.agreed_at ? { at: it.agreed_at, way: it.way } : null,
      phones: it?.phones ?? 0,
    };
  });
  if (!body) return c.json({ error: DESK_REFUSED }, 403);
  return c.json(body);
});

phonesDesk.post("/:code/stays/:id/guest-phones/reset", async (c) => {
  const stay = c.req.param("id");
  const result = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await deskAt(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!A_UUID.test(stay)) return 0;
    const { rowCount } = await client.query(
      `update guest_devices set reset_at = now(), reset_by = $3
        where reservation_id = $1 and hotel_id = $2 and reset_at is null`,
      [stay, hotelId, session.staffId]);
    return rowCount ?? 0;
  });
  if (result === null) return c.json({ error: DESK_REFUSED }, 403);
  return c.json({ reset: result });
});
