import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { withSession } from "../auth.ts";
import {
  QR_NOT_GENUINE, QR_NOT_SET_UP, QR_UNREADABLE, readAadhaarQr, sameName, uidaiKeys, type AadhaarQr,
} from "../aadhaarQr.ts";
import { ask, newIdRulesOn, openedHere, refused, tooOften } from "./guestDoorKit.ts";
import { NO_CONSENT, consentGiven } from "./guestConsent.ts";
import { idPhotosOn, putFiles, remove, type PhotoStore } from "./idPhotos.ts";

/* ══════════════════════════════════════════════════════════════════
   VERIFY WITH AADHAAR QR (the owner's D14-2, D14-6, D14-18; migration 332)

   GET  /api/guest/:token/aadhaar-qr            ready? may a copy be kept? the kept one
   POST /api/guest/:token/aadhaar-qr            { qr, keep }: checked, then the details
   POST /api/guest/:token/aadhaar-qr/withdraw   the kept copy deleted, and when
   POST /api/hotels/:code/aadhaar-qr            the desk (who checks in): { qr } → the details, kept nowhere

   · The browser reads the QR to its text; UIDAI's signature is checked here
     (aadhaarQr.ts). No UIDAI key on the server: refused, never passed.
   · Behind the code and the notice's yes, as typed details are. Where the
     QR's name is the booking's, the details are VERIFIED: written to the
     guest's record now, without the desk's confirm (D14-6). The desk still
     sees them and marks them seen at the key handover. Another name: they
     wait for the desk like typed ones, with the QR's name beside them.
   · Only the last four digits of the Aadhaar number exist anywhere (D14-1).
   · THE KEPT COPY (D14-18), only on the guest's own tick: the signed QR and
     its details, encrypted with the hotel's ID photo password and stored
     where its ID photos are (idPhotos.ts putFiles); the words ticked and
     the time are on the row. Withdrawn, the file is deleted and the page
     says when. Kept a year, it is deleted the same way (D14-22). No tick,
     nothing beyond the register's details is kept.
   · ONLY UNDER THE HOTEL'S NEW GUEST ID RULES (the owner's D18-2, 344): off,
     the page is told it is not ready, and both checks and the kept copy are
     refused. Withdrawing a copy kept earlier always works.
   ══════════════════════════════════════════════════════════════════ */

export const aadhaarQrDoor = new Hono();
export const aadhaarQrDesk = new Hono<{ Variables: { subject: string } }>();

/** The words of the tick, naming the hotel; saved on the row as shown. */
export const keepWords = (hotel: string) =>
  `Keep a copy of my Aadhaar QR as UIDAI signed it - my name, date of birth, gender, address, `
  + `photo and the last 4 digits of my Aadhaar number - encrypted, with ${hotel}'s record of my `
  + "stay. I can withdraw this on this page at any time, and the copy is then deleted.";

export const QR_NOT_OFFERED = "This hotel does not verify an Aadhaar by its QR code. "
  + "Type your details, or show your ID at the desk.";
const QR_TOO_OFTEN = "Too many tries for now. Try again in an hour, or type your details.";
const CHECKIN_NOT_OFFERED = "This hotel does not offer online check-in. "
  + "The desk takes your details when you arrive.";

const refusal = (r: "not_set_up" | "unreadable" | "not_genuine") =>
  r === "not_set_up" ? QR_NOT_SET_UP : r === "unreadable" ? QR_UNREADABLE : QR_NOT_GENUINE;

const qrOf = (b: { qr?: unknown }) =>
  typeof b.qr === "string" && b.qr.length <= 8_000 ? b.qr.trim() : "";

type KeptState = { consented_at: string; withdrawn_at: string | null; deleted_at: string | null };
const keptOf = async (hash: string, unlock: string) => {
  const s = (await ask<KeptState>("select * from app.guest_aadhaar_state($1, $2)", [hash, unlock]))[0];
  return s ? { consentedAt: s.consented_at, withdrawnAt: s.withdrawn_at, deletedAt: s.deleted_at } : null;
};

aadhaarQrDoor.get("/:token/aadhaar-qr", async (c) => {
  const door = await openedHere(c);
  if (!door) return refused(c);
  const on = await newIdRulesOn(door.it.hotel_id);
  return c.json({
    ready: on && uidaiKeys().length > 0,
    canKeep: on && idPhotosOn(door.it.hotel_code),
    keepWords: keepWords(door.it.hotel_name),
    kept: await keptOf(door.hash, door.unlock),
  });
});

aadhaarQrDoor.post("/:token/aadhaar-qr", async (c) => {
  const door = await openedHere(c);
  if (!door) return refused(c);
  const on = await ask<{ on: boolean }>("select app.online_checkin_on($1::uuid) as on", [door.it.hotel_id]);
  if (on[0]?.on !== true) return c.json({ error: CHECKIN_NOT_OFFERED }, 409);
  if (!(await newIdRulesOn(door.it.hotel_id))) return c.json({ error: QR_NOT_OFFERED }, 409);
  if (!(await consentGiven(door.hash, door.unlock))) return c.json({ error: NO_CONSENT }, 409);
  if (tooOften(door.hash, "photo")) return c.json({ error: QR_TOO_OFTEN }, 429);

  const b = await c.req.json<{ qr?: unknown; keep?: unknown }>().catch(() => ({}) as { qr?: unknown });
  const qr = qrOf(b);
  const read = readAadhaarQr(qr, uidaiKeys());
  if (typeof read === "string") return c.json({ error: refusal(read) }, read === "not_set_up" ? 503 : 400);

  const skipDesk = sameName(read.name, door.it.guest_name);
  const submitted = await ask<{ id: string | null }>(
    "select app.guest_aadhaar_qr_submit($1, $2, $3::jsonb, $4) as id",
    [door.hash, door.unlock, JSON.stringify(read), skipDesk]);
  const submission = submitted[0]?.id;
  if (!submission) return refused(c);

  const kept = (b as { keep?: unknown }).keep === true
    ? await keep(door.hash, door.unlock, door.it, submission, qr, read)
    : false;
  return c.json({
    verified: skipDesk, name: read.name, lastFour: read.lastFour, kept,
    /* JPEG 2000: no browser draws it (aadhaarQr.ts). */
    photoShown: false,
  });
});

/** The kept copy (D14-18): stored first, named by a new id, then recorded -
    and deleted again if the record could not be made. Replaced copies are
    deleted at once. True when kept. */
async function keep(
  hash: string, unlock: string,
  it: { hotel_code: string; hotel_name: string; reference: string | null },
  submission: string, qr: string, read: AadhaarQr,
): Promise<boolean> {
  if (!idPhotosOn(it.hotel_code)) return false;
  const id = randomUUID();
  const stored = await putFiles({
    id, hotelCode: it.hotel_code, reference: it.reference ?? "-", guestName: read.name,
    by: "the guest, from their page", title: "A guest's Aadhaar QR, as UIDAI signed it",
  }, [
    { name: "aadhaar-qr.txt", bytes: Buffer.from(qr, "latin1") },
    { name: "details.json", bytes: Buffer.from(JSON.stringify(read, null, 2), "utf8") },
  ]);
  if (!stored) return false;
  const rows = await ask<{ r: { replaced: { id: string; store: PhotoStore; fileId: string }[] } | null }>(
    "select app.guest_aadhaar_kept($1, $2, $3, $4, $5, $6, $7, $8, $9) as r",
    [hash, unlock, id, submission, keepWords(it.hotel_name), stored.store, stored.driveFileId,
     stored.sha256, stored.bytes]);
  const r = rows[0]?.r;
  if (!r) {
    await remove(it.hotel_code, stored.driveFileId, stored.store);
    return false;
  }
  await deleteFiles(hash, unlock, it.hotel_code, r.replaced);
  return true;
}

async function deleteFiles(
  hash: string, unlock: string, hotelCode: string,
  files: readonly { id: string; store: PhotoStore; fileId: string }[],
): Promise<void> {
  for (const f of files) {
    const ok = await remove(hotelCode, f.fileId, f.store);
    await ask("select app.guest_aadhaar_deleted($1, $2, $3, $4)", [hash, unlock, f.id, ok]);
  }
}

/* WITHDRAWN (D14-18): consent ends now, the file is deleted, and the page
   says when. A delete that failed is tried again by the next press. */
aadhaarQrDoor.post("/:token/aadhaar-qr/withdraw", async (c) => {
  const door = await openedHere(c);
  if (!door) return refused(c);
  const files = await ask<{ id: string; store: PhotoStore; file_id: string }>(
    "select * from app.guest_aadhaar_withdraw($1, $2)", [door.hash, door.unlock]);
  await deleteFiles(door.hash, door.unlock, door.it.hotel_code,
    files.map((f) => ({ id: f.id, store: f.store, fileId: f.file_id })));
  return c.json({ kept: await keptOf(door.hash, door.unlock) });
});

/* KEPT A YEAR, THEN DELETED (D14-22, migration 335): every record kept a
   year since the guest's consent is withdrawn, 'kept a year', and every
   withdrawn record whose file is not yet deleted - by the guest, replaced,
   or this - has its file deleted and the row says when. Run by the API's
   hourly timer (admin/ownerReset.ts jobs), never under the tests.

   THE ID PHOTOS TOO (K-9, the owner's D14-30; migration 338), in the same
   hour: every ID photo a year and a day after its stay's departure is
   removed, 'kept a year after the stay', and its file deleted; a removed
   photo whose delete failed is tried again. The register line stays. */
export async function deleteKeptAfterAYear(): Promise<{ deleted: number; notDeleted: number }> {
  let deleted = 0;
  let notDeleted = 0;
  for (const [sweep, swept] of [
    ["app.guest_aadhaar_year_sweep", "app.guest_aadhaar_swept"],
    ["app.id_photo_year_sweep", "app.id_photo_swept"],
  ] as const) {
    const files = await ask<{ id: string; hotel_code: string; store: PhotoStore; file_id: string }>(
      `select * from ${sweep}()`, []);
    for (const f of files) {
      const ok = await remove(f.hotel_code, f.file_id, f.store);
      await ask(`select ${swept}($1, $2)`, [f.id, ok]);
      if (ok) deleted += 1;
      else notDeleted += 1;
    }
  }
  return { deleted, notDeleted };
}

/* THE DESK'S IDENTITY CAPTURE: the same check, the details back to fill the
   form, and nothing kept here - the check-in saves what the clerk accepts. */
aadhaarQrDesk.post("/:code/aadhaar-qr", async (c) => {
  /* Who: whoever may check a guest in (roleGate's CHECK_IN); here, only that
     they are rostered at this hotel. */
  const here = await withSession(c.get("subject"), async (client) => (await client.query<{ on: boolean }>(
    `select app.new_guest_id_rules_on(id) as on from hotels
      where code = upper($1) and id in (select app.auth_hotel_ids())`,
    [c.req.param("code")])).rows[0]);
  if (!here) return c.json({ error: "No such property." }, 404);
  /* D18-2: only under the hotel's new guest ID rules (344). */
  if (!here.on) return c.json({ error: "This hotel's new guest ID rules are off: the Aadhaar QR is not used." }, 409);
  const b = await c.req.json<{ qr?: unknown }>().catch(() => ({}) as { qr?: unknown });
  const read = readAadhaarQr(qrOf(b), uidaiKeys());
  if (typeof read === "string") {
    const why = read === "not_set_up" ? "Aadhaar QR checking is not set up yet."
      : read === "unreadable" ? "That is not an Aadhaar Secure QR, or it could not be read."
      : "UIDAI's signature on this QR does not check out. Do not accept it.";
    return c.json({ error: why }, read === "not_set_up" ? 503 : 400);
  }
  return c.json({ ...read, idNumber: `xxxxxxxx${read.lastFour}`, photoShown: false });
});
