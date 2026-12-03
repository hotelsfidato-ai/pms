import type { Context } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import * as storage from "../../storage.ts";
import { StorageRefused } from "../../storage.ts";

/* ══════════════════════════════════════════════════════════════════
   THE PETTY CASH BOOK (the owner's D27-370, 27 October)

   A paid-out from the desk's drawer or a restaurant's tin gets a category
   and a photo of its bill. The two places keep their own routes; what they
   share is here, through finance's front door:

   EXPENSE_CATEGORIES   the five words. The database holds the same five
                        (245, the `*_category_known` checks) and refuses any
                        other; a test holds this list to them.
   categoryProblem      the refusal for a new expense without one.
   putExpensePhoto      POST .../movements/:id/photo, a form with `file`.
   serveExpensePhoto    GET  the same, the latest photo back.

   The photo has its own door, as a bar bill's has (purchasing/barBills.ts):
   reception and the restaurant hold no grant on the shared attachments
   routes. It is kept in `attachments` against the movement.

   MONEY IN, AND THE PROOF (the owner, 3 December; migration 290):
   sourceProblem        a Cash in says who gave it, one of four.
   movementInput        a movement's body: JSON, or a form with its photo in
                        the same request - how an expense reaches a hotel
                        whose switch asks for the photo.
   photoMissing         that switch's refusal, before anything is written.
   storePhoto           the photo against a movement, in its transaction.
   A Cash in's slip takes the same door as an expense's bill.
   ══════════════════════════════════════════════════════════════════ */

export const EXPENSE_CATEGORIES = ["Kitchen", "Housekeeping", "Maintenance", "Office", "Other"] as const;

/** Why a movement cannot be recorded with this category, or null. A new
    expense needs one of the five; money in or to the safe takes none. */
export function categoryProblem(kind: string, category: unknown): string | null {
  if (kind !== "expense") {
    return category === undefined || category === null || category === ""
      ? null : "Only money paid out has a category.";
  }
  return (EXPENSE_CATEGORIES as readonly string[]).includes(category as string) ? null
    : "Which kind of expense - Kitchen, Housekeeping, Maintenance, Office or Other?";
}

/** Who gave a Cash in (290): the database's four, the screens' words. */
export const MONEY_IN_SOURCES = ["owner", "office", "bank", "other"] as const;

/** Why a movement cannot be recorded with this source, or null. A new Cash
    in needs one of the four; nothing else takes one. */
export function sourceProblem(kind: string, source: unknown): string | null {
  if (kind !== "top_up") {
    return source === undefined || source === null || source === ""
      ? null : "Only money in says who gave it.";
  }
  return (MONEY_IN_SOURCES as readonly string[]).includes(source as string) ? null
    : "Who gave it - the owner, the office, a bank withdrawal, or other?";
}

type Table = "cashier_movements" | "pos_cash_movements";
type C = Context<{ Variables: { subject: string } }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (reason: string) => ({ ok: false as const, reason });

/** A file checked as a photo the store keeps, or why not. */
type Photo = { bytes: Buffer; contentType: string; filename: string };
async function readPhoto(file: File): Promise<Photo | string> {
  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType = storage.typeOf(bytes) ?? (file.type || "application/octet-stream");
  try {
    storage.checkAcceptable(contentType, bytes);
  } catch (error) {
    if (error instanceof StorageRefused) return error.message;
    throw error;
  }
  return { bytes, contentType, filename: file.name || `bill.${contentType.split("/")[1]}` };
}

/** A movement's body, as JSON or as a form carrying its photo (`file`) with
    it; the form's amount is a number like the JSON's. A file that is not a
    photo the store keeps is the refusal. */
export async function movementInput<T extends object>(
  c: C,
): Promise<{ input: Partial<T>; photo: Photo | null; problem: string | null }> {
  if (!(c.req.header("content-type") ?? "").startsWith("multipart/form-data")) {
    return { input: await c.req.json<Partial<T>>().catch(() => ({})), photo: null, problem: null };
  }
  const form = await c.req.formData().catch(() => null);
  const input: Record<string, unknown> = {};
  for (const [k, v] of form ?? []) if (typeof v === "string") input[k] = k === "amount" ? Number(v) : v;
  const file = form?.get("file");
  if (!(file instanceof File)) return { input: input as Partial<T>, photo: null, problem: null };
  const photo = await readPhoto(file);
  return typeof photo === "string"
    ? { input: input as Partial<T>, photo: null, problem: photo }
    : { input: input as Partial<T>, photo, problem: null };
}

/** The hotel's switch (290): an expense without its photo is refused. Read
    before anything is written (MEMORY 243). */
export async function photoMissing(
  client: Client, hotelId: string, kind: string, photo: Photo | null,
): Promise<string | null> {
  if (kind !== "expense" || photo) return null;
  return await photoRequired(client, hotelId)
    ? "This hotel asks for a photo of the bill with every expense. Take it, then record." : null;
}

/** Whether this hotel asks for the photo, for the screens. */
export async function photoRequired(client: Client, hotelId: string): Promise<boolean> {
  const { rows } = await client.query<{ on: boolean }>(
    "select expense_photo_required as on from hotels where id = $1", [hotelId]);
  return Boolean(rows[0]?.on);
}

/** The photo against a movement, in the caller's transaction. A second copy
    of the same photo is the refusal; anything else throws, and the bytes
    already stored are removed either way. */
export async function storePhoto(
  client: Client, hotelId: string, table: Table, id: string, photo: Photo, staffId: string,
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const stored = await storage.put(hotelId, photo.contentType, photo.bytes);
  try {
    const { rows: [att] } = await client.query<{ id: string }>(
      `insert into attachments
         (hotel_id, subject_table, subject_id, filename, content_type,
          byte_size, sha256, storage_backend, storage_key, uploaded_by)
       values ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10)
       returning id::text`,
      [hotelId, table, id, photo.filename, photo.contentType,
       stored.byteSize, stored.sha256, stored.backend, stored.key, staffId]);
    return { ok: true, id: att!.id };
  } catch (error) {
    /* The bytes are already on disk: removed, or nothing points at them. */
    await storage.remove(stored.key);
    if ((error as { code?: string }).code === "23505") return refuse("That photo is already on this expense.");
    throw error;
  }
}

/** The expense or Cash in this photo is of, at this hotel: its hotel's id, or null. */
const EXPENSE = (table: Table) =>
  `select m.hotel_id::text as hotel from ${table} m join hotels h on h.id = m.hotel_id
    where h.code = upper($1) and m.id = $2::uuid and m.kind in ('expense', 'top_up')`;

export async function putExpensePhoto(c: C, table: Table): Promise<Response> {
  const id = c.req.param("id") ?? "";
  if (!UUID.test(id)) return c.json(refuse("Which expense is this photo of?"), 409);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json(refuse("No file was sent."), 409);
  const photo = await readPhoto(file);
  if (typeof photo === "string") return c.json(refuse(photo), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const { rows } = await client.query<{ hotel: string }>(EXPENSE(table), [c.req.param("code"), id]);
    if (!rows[0]) return refuse("No such expense here.");
    return storePhoto(client, rows[0].hotel, table, id, photo, session.staffId);
  });
  return c.json(result, result.ok ? 200 : 409);
}

export async function serveExpensePhoto(c: C, table: Table): Promise<Response> {
  const id = c.req.param("id") ?? "";
  if (!UUID.test(id)) return c.json({ error: "No such file." }, 404);
  const found = await withSession(c.get("subject"), async (client) => {
    const { rows } = await client.query<{
      filename: string; content_type: string; storage_key: string; storage_backend: string;
    }>(
      `select a.filename, a.content_type, a.storage_key, a.storage_backend
         from attachments a join hotels h on h.id = a.hotel_id
        where h.code = upper($1) and a.subject_table = $2 and a.subject_id = $3::uuid
        order by a.uploaded_at desc limit 1`, [c.req.param("code"), table, id]);
    return rows[0] ?? null;
  });
  /* Not found, not yours and not allowed are one answer (attachments.ts). */
  if (!found || found.storage_backend !== "disk") return c.json({ error: "No such file." }, 404);
  try {
    const bytes = await storage.get(found.storage_key);
    c.header("Content-Type", found.content_type);
    c.header("Content-Disposition", `inline; filename="${found.filename.replace(/["\\\r\n]/g, "")}"`);
    c.header("Cache-Control", "private, max-age=300");
    /* SEC-37: as the guest's logo and gallery. The app opens it from a blob,
       which these do not reach; a direct visit runs nothing. */
    c.header("Content-Security-Policy", "default-src 'none'; sandbox");
    c.header("X-Content-Type-Options", "nosniff");
    return c.body(bytes as unknown as ArrayBuffer);
  } catch {
    return c.json({ error: "The record is here but the file is missing from the store." }, 410);
  }
}
