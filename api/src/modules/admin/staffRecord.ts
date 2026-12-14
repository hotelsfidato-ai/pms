import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { withSession } from "../../auth.ts";
import type { PoolClient as Client } from "pg";
import { dateProblem, phoneProblem } from "../../validate.ts";
import {
  MAX_UPLOAD, get as getPhotos, idPhotosOn, photosFrom, put as putPhotos,
  remove as removePhotos, type PhotoStore,
} from "../../routes/idPhotos.ts";

/* ══════════════════════════════════════════════════════════════════
   A PERSON'S OWN RECORD (the owner, 6 December 2026; migration 304)

   Photo, date of birth, address, designation, joining date, emergency
   contact, and their ID: its type, its number and a photo of it.

   WHO, asked twice - here, so the answer is a sentence, and by the row
   policies on staff_records, so no other route can get round it:
     read    the person themselves, or whoever manages them
     write   whoever manages them (app.manages_person, 133): the owner
             anybody; a property's GM, owner or Admin the people of their
             own property only
   A person reads their own page and changes nothing on it.

   ⚠ AADHAAR: THE LAST FOUR DIGITS. Whatever is typed, only the last four
   digits are written, and 304's check refuses a row holding more.

   THE PHOTOS are kept as a guest's ID photo is (idPhotos.ts): encrypted
   with the password of a hotel the person works at, stored through the
   same workflow, never on this server; read back into one request's
   memory and sent with no-store. Where none of their hotels has that set
   up, the photos are not offered. Every view of the ID photo is a row in
   staff_id_photo_views (340, D14-30 ST-2), as a guest's is.
   ══════════════════════════════════════════════════════════════════ */

export const staffRecord = new Hono<{ Variables: { subject: string } }>();

const A_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ID_TYPES = ["aadhaar", "pan", "passport", "driving_licence", "voter", "other"] as const;

const READ_REFUSED = "A person's record is seen by them, by the manager of the property "
  + "they work at, and by the owner.";
const EDIT_REFUSED = "A person's record is changed by the manager of the property they "
  + "work at, or by the owner.";
const NO_PERSON = "No such person.";
const PHOTOS_OFF = "Photos cannot be kept for this person: none of the properties they "
  + "work at has its ID photo password and store set up on the server.";

type Slot = "photo" | "id_photo";
interface Kept { hotel: string; file: string; store: PhotoStore; sha256: string; sides?: string[] }

/** Whether the signed-in person may read, and may change, this person's
    record - the same two questions the row policies ask. Somebody the
    caller cannot see at all (row security on staff) is neither, and gets
    the same refusal as anybody else: it says nothing about who exists. */
async function access(client: Client, id: string) {
  const { rows } = await client.query<{ name: string; self: boolean; manages: boolean }>(
    `select s.full_name as name, s.id = app.current_user_id() as self,
            app.manages_person(s.id) as manages
       from staff s where s.id = $1`, [id]);
  return rows[0] ?? { name: "", self: false, manages: false };
}

/** The first property they work at whose photos can be kept, or null. */
async function photoHotel(client: Client, id: string): Promise<string | null> {
  const { rows } = await client.query<{ code: string }>(
    `select h.code from staff_hotels sh join hotels h on h.id = sh.hotel_id
      where sh.staff_id = $1 order by h.code`, [id]);
  return rows.map((r) => r.code).find(idPhotosOn) ?? null;
}

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

staffRecord.get("/admin/staff/:id/record", async (c) => {
  const id = c.req.param("id");
  if (!A_UUID.test(id)) return c.json({ error: NO_PERSON }, 404);
  const body = await withSession(c.get("subject"), async (client) => {
    const who = await access(client, id);
    if (!who.self && !who.manages) return 403 as const;
    const { rows } = await client.query<{
      date_of_birth: string | null; address: string | null; designation: string | null;
      joining_date: string | null; emergency_name: string | null; emergency_relation: string | null;
      emergency_phone: string | null; id_type: string | null; id_number: string | null;
      photo: Kept | null; id_photo: Kept | null;
    }>(
      `select date_of_birth::text, address, designation, joining_date::text, emergency_name,
              emergency_relation, emergency_phone, id_type, id_number, photo, id_photo
         from staff_records where id = $1`, [id]);
    const r = rows[0];
    return {
      id, name: who.name, mayEdit: who.manages,
      photosOffered: (await photoHotel(client, id)) !== null,
      record: {
        dateOfBirth: r?.date_of_birth ?? null, address: r?.address ?? null,
        designation: r?.designation ?? null, joiningDate: r?.joining_date ?? null,
        emergencyName: r?.emergency_name ?? null, emergencyRelation: r?.emergency_relation ?? null,
        emergencyPhone: r?.emergency_phone ?? null,
        idType: r?.id_type ?? null, idNumber: r?.id_number ?? null,
        hasPhoto: Boolean(r?.photo), idPhotoSides: r?.id_photo?.sides ?? null,
      },
    };
  });
  if (body === 403) return c.json({ error: READ_REFUSED }, 403);
  return c.json(body);
});

staffRecord.put("/admin/staff/:id/record", async (c) => {
  const id = c.req.param("id");
  if (!A_UUID.test(id)) return c.json({ ok: false, reason: NO_PERSON }, 404);
  const input = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);

  const dob = text(input["dateOfBirth"]);
  const joined = text(input["joiningDate"]);
  const phone = text(input["emergencyPhone"]);
  const idType = text(input["idType"]);
  let idNumber = text(input["idNumber"]);
  const problem =
    (dob && dateProblem(dob)) || (joined && dateProblem(joined)) || phoneProblem(phone ?? undefined)
    || (idType && !(ID_TYPES as readonly string[]).includes(idType) ? "Choose the kind of ID from the list." : null)
    || (idNumber && !idType ? "Which kind of ID is that number from?" : null);
  if (problem) return c.json({ ok: false, reason: problem }, 409);
  /* ⚠ AADHAAR: the last four digits are all that is ever kept. */
  if (idType === "aadhaar" && idNumber) {
    const digits = idNumber.replace(/\D/g, "");
    if (digits.length < 4) {
      return c.json({ ok: false, reason: "For Aadhaar, type the last 4 digits of the number." }, 409);
    }
    idNumber = digits.slice(-4);
  }
  const fields = [
    dob, text(input["address"]), text(input["designation"]), joined,
    text(input["emergencyName"]), text(input["emergencyRelation"]), phone, idType, idNumber,
  ];
  /* The lengths are 304's check, answered below in a sentence. */
  const result = await withSession(c.get("subject"), async (client, session) => {
    const who = await access(client, id);
    if (!who.manages) return 403 as const;
    await client.query(
      `insert into staff_records (id, date_of_birth, address, designation, joining_date,
         emergency_name, emergency_relation, emergency_phone, id_type, id_number, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       on conflict (id) do update set
         date_of_birth = excluded.date_of_birth, address = excluded.address,
         designation = excluded.designation, joining_date = excluded.joining_date,
         emergency_name = excluded.emergency_name, emergency_relation = excluded.emergency_relation,
         emergency_phone = excluded.emergency_phone, id_type = excluded.id_type,
         id_number = excluded.id_number, updated_by = excluded.updated_by, updated_at = now()`,
      [id, ...fields, session.staffId]);
    return 200 as const;
  }).catch((e: { code?: string }) => {
    if (e.code === "23514") return 400 as const;
    throw e;
  });
  if (result === 400) return c.json({ ok: false, reason: "One of those is too long. Shorten it." }, 409);
  if (result === 403) return c.json({ ok: false, reason: EDIT_REFUSED }, 403);
  return c.json({ ok: true });
});

/* ── The two photos ─────────────────────────────────────────────────
   /photo is the person; /id-photo their ID, front and (if it has one)
   back - a scan as a PDF too, as the desk takes a guest's. */
const slotOf = (kind: string): Slot | null =>
  kind === "photo" ? "photo" : kind === "id-photo" ? "id_photo" : null;

staffRecord.post("/admin/staff/:id/record/:kind", async (c) => {
  const id = c.req.param("id");
  const slot = slotOf(c.req.param("kind"));
  if (!A_UUID.test(id) || !slot) return c.json({ ok: false, reason: NO_PERSON }, 404);

  /* Who, and where it can be kept, before a byte of the body is read. */
  const who = await withSession(c.get("subject"), async (client) => {
    const w = await access(client, id);
    if (!w.manages) return 403 as const;
    const { rows } = await client.query<{ id_type: string | null }>(
      "select id_type from staff_records where id = $1", [id]);
    return { name: w.name, hotel: await photoHotel(client, id), idType: rows[0]?.id_type ?? null };
  });
  if (who === 403) return c.json({ ok: false, reason: EDIT_REFUSED }, 403);
  if (!who.hotel) return c.json({ ok: false, reason: PHOTOS_OFF }, 409);

  const length = Number(c.req.header("content-length"));
  if (!Number.isFinite(length) || length <= 0 || length > MAX_UPLOAD) {
    return c.json({ ok: false, reason: "That is too large. Send a photo under 4 MB." }, 413);
  }
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ ok: false, reason: "Send the photo as a form upload." }, 400);
  /* An Aadhaar card is kept masked only: the first eight digits covered. */
  if (slot === "id_photo" && who.idType === "aadhaar" && form.get("masked") !== "yes") {
    return c.json({ ok: false, reason: "Tick that the first 8 digits of the Aadhaar number are "
      + "covered in the photo. Only a masked Aadhaar is kept." }, 400);
  }
  const photos = await photosFrom(form, slot === "id_photo");
  if (typeof photos === "string") return c.json({ ok: false, reason: photos }, 400);
  if (slot === "photo" && photos.length > 1) {
    return c.json({ ok: false, reason: "One photo of them is enough." }, 400);
  }

  const file = randomUUID();
  const stored = await putPhotos({
    id: file, hotelCode: who.hotel, reference: "Staff record", guestName: who.name,
    by: "People", title: slot === "photo" ? "A member of staff's photo" : "A member of staff's ID",
  }, photos);
  if (!stored) {
    return c.json({ ok: false, reason: "The photo could not be stored just now, and nothing "
      + "was kept. Try again shortly." }, 503);
  }
  const kept: Kept = {
    hotel: who.hotel, file: stored.driveFileId, store: stored.store, sha256: stored.sha256,
    ...(slot === "id_photo" ? { sides: photos.map((p) => p.side) } : {}),
  };
  /* The row names the new file; the old one, if any, is deleted after. A
     refusal here (row security) leaves the new file unnamed: deleted too. */
  let old: Kept | null = null;
  try {
    old = await withSession(c.get("subject"), async (client, session) => {
      const before = await client.query<{ k: Kept | null }>(
        `select ${slot} as k from staff_records where id = $1`, [id]);
      await client.query(
        `insert into staff_records (id, ${slot}, updated_by) values ($1, $2, $3)
         on conflict (id) do update set ${slot} = excluded.${slot},
           updated_by = excluded.updated_by, updated_at = now()`,
        [id, kept, session.staffId]);
      return before.rows[0]?.k ?? null;
    });
  } catch (e) {
    await removePhotos(kept.hotel, kept.file, kept.store);
    throw e;
  }
  if (old) await removePhotos(old.hotel, old.file, old.store);
  return c.json({ ok: true });
});

staffRecord.get("/admin/staff/:id/record/:kind", async (c) => {
  const id = c.req.param("id");
  const slot = slotOf(c.req.param("kind"));
  if (!A_UUID.test(id) || !slot) return c.json({ error: NO_PERSON }, 404);
  const kept = await withSession(c.get("subject"), async (client, session) => {
    const who = await access(client, id);
    if (!who.self && !who.manages) return 403 as const;
    const { rows } = await client.query<{ k: Kept | null }>(
      `select ${slot} as k from staff_records where id = $1`, [id]);
    const k = rows[0]?.k;
    if (!k) return 404 as const;
    /* ST-2 (340): every view of an ID photo is written down, as a guest's is. */
    if (slot === "id_photo") {
      await client.query("insert into staff_id_photo_views (person_id, viewed_by) values ($1, $2)",
        [id, session.staffId]);
    }
    return k;
  });
  if (kept === 404) return c.json({ error: "No photo kept." }, 404);
  if (kept === 403) return c.json({ error: READ_REFUSED }, 403);

  const photos = await getPhotos({
    hotelCode: kept.hotel, driveFileId: kept.file, sha256: kept.sha256, store: kept.store,
  });
  c.header("Cache-Control", "no-store");
  if (photos === "unreachable") {
    return c.json({ error: "The photo cannot be fetched right now. Try again in a few minutes." }, 503);
  }
  if (photos === "unreadable") {
    return c.json({ error: "The photo could not be opened: it is not what was stored, or "
      + "the hotel's password has changed since. Tell the owner." }, 409);
  }
  return c.json({
    photos: photos.map((p) => ({ side: p.side, image: `data:${p.type};base64,${p.bytes.toString("base64")}` })),
  });
});
