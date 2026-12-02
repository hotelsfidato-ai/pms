import type { Client } from "./db.ts";
import type { SendableFile } from "./sending.ts";
import * as storage from "./storage.ts";

/* ══════════════════════════════════════════════════════════════════
   THE COPY WE KEPT (the owner, 2 December)

   Every tax invoice and credit note when it is issued, and every booking
   voucher when it is sent, is drawn ONCE by the renderer the guest's own
   copy comes from (guest-messaging's invoiceDocument.ts, voucherDocument.ts)
   and kept in the file store (storage.ts, UPLOAD_DIR), under the hotel's
   `kept/` folder, recorded in `attachments` (077) against the invoice or the
   booking with its sha256 and when. The screen's "Download the copy we kept"
   reads it back through the attachments routes, under row security.

   NEVER WRITTEN OVER. A new key for every copy (storage.ts writes `wx`); an
   invoice re-issued after a credit note is another invoice, another file; a
   copy byte for byte the same as one already kept is not kept twice
   (attachments_no_duplicate) and its file is taken back.

   NO DELETION. No route deletes a kept copy: an invoice is kept at least 72
   months (CGST s.36(1), Rule 56). Only the owner's full reset takes them,
   with the invoices and bookings themselves (migration 282, ownerReset.ts).

   NEVER IN THE WAY. Keeping is inside the issuing transaction, under a
   savepoint: a copy that could not be drawn or written is a line in the log
   (the document's table and id, nothing of the guest), and the invoice is
   issued and the voucher sent all the same.
   ponytail: a transaction rolled back AFTER this leaves one orphan file;
   the store's nightly copy is append-only anyway, so it is never served.
   ══════════════════════════════════════════════════════════════════ */

export type KeptFor = { table: "invoices" | "reservations"; id: string };

export async function keepCopy(
  client: Client, hotelId: string, subject: KeptFor,
  draw: () => Promise<SendableFile | null>, by: string | null = null,
): Promise<boolean> {
  let key: string | null = null;
  try {
    /* Inside the try (release 27's gates, 2 December): outside a transaction
       the savepoint itself is refused, and that must cost the copy only,
       never the invoice it was for. */
    await client.query("savepoint kept_copy");
    const file = await draw();
    if (!file) {
      await client.query("release savepoint kept_copy");
      return false;
    }
    const bytes = Buffer.from(file.bytes);
    const stored = await storage.put(hotelId, file.contentType, bytes, "kept");
    key = stored.key;
    /* Through app.keep_copy (release 29): the sweep has nobody signed in,
       and row security refused its insert into `attachments`. The function
       writes only for an invoice or booking of this hotel. */
    const { rows } = await client.query<{ kept: boolean }>(
      `select app.keep_copy($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10::uuid) as kept`,
      [hotelId, subject.table, subject.id, file.name, file.contentType,
       stored.byteSize, stored.sha256, stored.backend, stored.key, by]);
    const kept = rows[0]?.kept === true;
    /* The same bytes already kept: that copy stands, this file goes. */
    if (!kept) await storage.remove(stored.key);
    await client.query("release savepoint kept_copy");
    return kept;
  } catch (error) {
    await client.query("rollback to savepoint kept_copy").catch(() => {});
    if (key) await storage.remove(key);
    console.error(`[kept-copy] not kept: ${subject.table} ${subject.id}:`,
      error instanceof Error ? error.message : error);
    return false;
  }
}
