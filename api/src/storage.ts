import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, writeFile, readFile, rm, statfs, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { env } from "./env.ts";

/* ══════════════════════════════════════════════════════════════════
   WHERE A BILL ACTUALLY LIVES

   The first bytes this system has ever kept. `guest_documents` holds a
   passport number and an expiry date; it has never held an image.

   ONE INTERFACE, SO THE STORE IS A CONFIG CHANGE.

   The owner asked for bills in Google Drive through n8n. The argument
   made back was that the PMS should own the record and Drive should be
   a MIRROR — a folder anybody can drag to the bin is not where a GST
   invoice should exist only once, and if n8n is down at the moment a
   bill is uploaded the purchase cannot be completed at all.

   That argument does not have to be settled before this is written.
   `put`/`get`/`remove` is the whole surface, `disk` is the backend that
   works today, and Oracle Object Storage is another file implementing
   the same three functions. The row in `attachments` records WHICH
   backend holds it, so the two can coexist while files move.

   WHAT IS REFUSED, AND WHY EACH ONE.

   A store that accepts anything is a store that will be asked to serve
   it back, and serving back whatever somebody uploaded is how a file
   store becomes a way to host a script on your own domain.
   ══════════════════════════════════════════════════════════════════ */

/** A bill is a photograph or a scan. Nothing here executes anywhere. */
const ALLOWED = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/heic", "heic"],
  ["application/pdf", "pdf"],
]);

/** A phone photograph of an invoice is 2–6 MB. Nine, because nginx stops
    any request at 10 MB and the form around the file needs room (audit,
    10 Nov, item 11: it was 20, so 10-20 MB met nginx's page, not this). */
const MAX_BYTES = 9 * 1024 * 1024;

/**
 * What the file IS, from its first bytes, whatever the browser called it
 * (audit, 10 Nov): a name ending .jpg says nothing about what is inside,
 * and this store will one day hand files back from a bucket by their type.
 */
export function typeOf(bytes: Buffer): string | null {
  const at = (offset: number, text: string) =>
    bytes.subarray(offset, offset + text.length).toString("latin1") === text;
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (at(0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(4, "ftyp") && ["heic", "heix", "hevc", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]
    .some((brand) => at(8, brand))) return "image/heic";
  /* A PDF may carry a few bytes before its header; readers look in the first 1 KB. */
  if (bytes.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  return null;
}

export interface Stored {
  key: string;
  backend: string;
  sha256: string;
  byteSize: number;
}

export class StorageRefused extends Error {}

/** The directory bytes land in. Beside the app by default so a
    development machine needs no configuration; set explicitly on the
    box, where it must NOT be inside the git checkout — a deploy that
    re-clones would take the hotel's bills with it. */
const ROOT = resolve(
  /* `||`, not `??`: .env.example ships "UPLOAD_DIR=" empty, and an empty
     string put uploads straight into the working folder (round F, 29 Sep). */
  process.env["UPLOAD_DIR"] || join(process.cwd(), ".uploads"),
);

export function checkAcceptable(contentType: string, bytes: Buffer): void {
  const byteSize = bytes.byteLength;
  if (!ALLOWED.has(contentType)) {
    throw new StorageRefused(
      `A bill is a photo or a PDF. ${contentType || "That file"} is not one - ` +
      `JPEG, PNG, WebP, HEIC or PDF.`,
    );
  }
  if (byteSize <= 0) {
    throw new StorageRefused("That file is empty.");
  }
  if (byteSize > MAX_BYTES) {
    throw new StorageRefused(
      `That file is ${(byteSize / 1024 / 1024).toFixed(1)} MB. ` +
      `The limit is ${MAX_BYTES / 1024 / 1024} MB - photograph the bill ` +
      `rather than scanning it at full resolution.`,
    );
  }
  if (typeOf(bytes) !== contentType) {
    throw new StorageRefused(
      "That file is not the photo or PDF its name says. Open it on the phone or " +
      "computer, save it again as a photo or PDF, and attach that.",
    );
  }
}

/**
 * Write bytes and say where they went.
 *
 * ⚠ THE KEY IS GENERATED, NEVER THE FILENAME. A filename off a phone can
 * be `../../etc/passwd`, can collide with another hotel's, and can
 * contain characters a filesystem will not take. The person's name for
 * the file is kept in the database for display and never touches a path.
 *
 * Sharded by hotel so one property's files can be moved, counted or
 * removed on their own. `kept`: the copies of the documents this system
 * issued (keptCopies.ts), in their own folder so a full reset can take
 * them as one.
 */
export async function put(
  hotelId: string, contentType: string, bytes: Buffer, folder?: "kept",
): Promise<Stored> {
  checkAcceptable(contentType, bytes);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const ext = ALLOWED.get(contentType)!;
  const key = `${hotelId}/${folder ? `${folder}/` : ""}${randomUUID()}.${ext}`;
  await putAt(key, bytes);

  return { key, backend: "disk", sha256, byteSize: bytes.byteLength };
}

/** Bytes under a key, NEVER over a file already there (`wx`): a name is
    written once, which the nightly copy off the box relies on
    (db/uploads-backup.sh). `put` above for anything a person uploads; this
    directly only for the ID photo store's encrypted bundles (idPhotos.ts),
    whose key is the row's own id. */
export async function putAt(key: string, bytes: Buffer): Promise<void> {
  const path = safePath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: "wx" });
}

/** THE OWNER'S FULL RESET, AFTER ITS CLEAR HAS COMMITTED: the hotel's kept
    copies of its invoices and vouchers, all of them - the clear has removed
    every invoice and booking they were kept for, and their rows with them
    (migration 282). The only deletion of a kept copy there is. */
export async function removeKept(hotelId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(hotelId)) throw new StorageRefused("That is not a hotel.");
  await rm(safePath(`${hotelId}/kept`), { recursive: true, force: true });
}

export async function get(key: string): Promise<Buffer> {
  return readFile(safePath(key));
}

export async function remove(key: string): Promise<void> {
  await unlink(safePath(key)).catch(() => {
    /* Already gone is the state wanted. */
  });
}

/**
 * ⚠ THE ONE PLACE A KEY BECOMES A PATH, so there is one place to get it
 * wrong. Keys are generated here, but they come back from the DATABASE
 * on the way out, and a row is data — treating a stored value as safe
 * because this file wrote it is how path traversal survives a review.
 */
function safePath(key: string): string {
  const full = resolve(join(ROOT, key));
  if (full !== ROOT && !full.startsWith(ROOT + sep)) {
    throw new StorageRefused("That file is not in the store.");
  }
  return full;
}

/** For the health check and the preflight: where files are going, and
    whether that is somewhere a deploy will not delete. */
export function storageRoot(): { root: string; insideCheckout: boolean } {
  const cwd = resolve(process.cwd());
  return {
    root: ROOT,
    insideCheckout: ROOT === cwd || ROOT.startsWith(cwd + sep),
  };
}

export interface StoreFacts {
  root: string;
  /** Null when the folder is there and this process may write in it. */
  problem: string | null;
  /** The disk the folder is on, as `df` counts it; null where unreadable. */
  usedBytes: number | null;
  freeBytes: number | null;
}

/** THE STORE'S OWN CHECK, at start-up and on Connection health: the folder
    UPLOAD_DIR names (whatever it is today) is there, this process may write
    in it, and how much room its disk has. Nothing here knows of any one
    disk: the 100 GB volume is optional (the owner, 2 December), and where
    it is mounted its mount point is root's, so a volume that did not mount
    reads "may not write", never bills quietly landing on the boot disk
    (deploy/STORAGE-VOLUME.md). */
export async function storeFacts(): Promise<StoreFacts> {
  const { root } = storageRoot();
  let problem: string | null = null;
  try {
    await mkdir(root, { recursive: true });
    await access(root, constants.W_OK);
  } catch {
    problem = `The file store's folder (${root}) is missing or this server may not write in it.`;
  }
  try {
    const s = await statfs(root);
    return { root, problem, usedBytes: (s.blocks - s.bfree) * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch {
    return { root, problem, usedBytes: null, freeBytes: null };
  }
}

/** Configured mirror. Null when nothing is set, and null is not a
    failure — it means the file lives only in the PMS, which is a
    complete and correct state. */
export const mirrorWebhook: string | null =
  (process.env["N8N_ATTACHMENT_WEBHOOK"] ?? "").trim() || null;

export { env };
