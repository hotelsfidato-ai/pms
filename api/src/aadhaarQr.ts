import { X509Certificate, createPublicKey, verify, type KeyObject } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "node:zlib";

/* ══════════════════════════════════════════════════════════════════
   THE AADHAAR SECURE QR - read, and UIDAI's signature checked HERE
   (the owner's D14-2, 14 December)

   The QR on an Aadhaar letter, PVC card or e-Aadhaar is one long decimal
   number. As UIDAI's Secure QR specification lays it out:

     1  the number → bytes (big-endian)
     2  the bytes are compressed (gzip): decompressed
     3  the LAST 256 BYTES are UIDAI's RSA-2048 signature, SHA-256, over
        every byte before them - checked against UIDAI's public key
     4  before it, fields each ending in the byte 255, read as ISO-8859-1:
          V2 and later:  "V2", then the sixteen below, then the mobile's
                         last four digits
          the first one: the sixteen alone
        the sixteen: email/mobile flag, reference id (the Aadhaar's LAST
        FOUR digits, then a timestamp), name, date of birth (DD-MM-YYYY),
        gender (M, F, T), care of, district, landmark, house, location,
        PIN code, post office, state, street, sub-district, village/town
     5  then the photo (JPEG 2000), and hashes of the email and mobile

   The QR never carries the whole Aadhaar number, and nothing here keeps one.

   ⚠ THE BROWSER ONLY READS THE QR TO ITS TEXT. Whether it is genuine is
   decided here and nowhere else: a page saying "verified" is not a check.

   UIDAI'S KEY is read from api/certs/uidai-offline-*.cer - every file of
   that name, because UIDAI has rotated its key and an older card is signed
   with an older one. A certificate (DER or PEM) or a PEM public key. No
   file: every QR is refused, "Aadhaar QR checking is not set up yet" -
   never passed. The files are placed by hand; nothing here downloads one.
   `AADHAAR_QR_CERTS` names another folder (the tests' own key).

   THE PHOTO IS NOT SHOWN. It is JPEG 2000, which no current browser draws,
   and decoding it would need a new library (14 December: not added).
   ══════════════════════════════════════════════════════════════════ */

export const QR_NOT_SET_UP = "Aadhaar QR checking is not set up yet. Type your details instead.";
export const QR_UNREADABLE = "That is not an Aadhaar Secure QR, or it could not be read. "
  + "Try again with the whole QR in view, or type your details instead.";
export const QR_NOT_GENUINE = "UIDAI's signature on this QR does not check out, so it cannot be "
  + "used. Type your details instead.";

export interface AadhaarQr {
  /** "legacy" for the first Secure QR, else its own mark ("V2" …). */
  version: string;
  name: string;
  /** YYYY-MM-DD, or null where the QR gives no full date. */
  dateOfBirth: string | null;
  gender: "female" | "male" | "transgender" | null;
  /** The address as one line, the district as the city. */
  addressLine: string | null;
  city: string | null;
  country: "India";
  /** The Aadhaar number's last four digits: all of it that is ever kept. */
  lastFour: string;
}

const DEFAULT_DIR = fileURLToPath(new URL("../certs/", import.meta.url));

/** UIDAI's public keys, from every api/certs/uidai-offline-*.cer. Read at
    call time, so a file placed on the server counts without a restart. */
export function uidaiKeys(dir = process.env["AADHAAR_QR_CERTS"] || DEFAULT_DIR): KeyObject[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /^uidai-offline-.+\.cer$/i.test(n));
  } catch {
    return [];
  }
  const keys: KeyObject[] = [];
  for (const name of names) {
    const bytes = readFileSync(join(dir, name));
    try {
      keys.push(new X509Certificate(bytes).publicKey);
    } catch {
      try { keys.push(createPublicKey(bytes)); } catch { /* not a key: not counted */ }
    }
  }
  return keys;
}

const FIELDS = ["flag", "reference", "name", "dob", "gender", "careOf", "district", "landmark",
  "house", "location", "pincode", "postOffice", "state", "street", "subDistrict", "vtc"] as const;
type Field = (typeof FIELDS)[number];

const MAX_DIGITS = 8_000;
const MAX_DATA = 64 * 1024;
const SIGNATURE = 256;

/** The QR's text → its details, or why not. `keys`: UIDAI's (uidaiKeys). */
export function readAadhaarQr(
  text: string, keys: readonly KeyObject[],
): AadhaarQr | "not_set_up" | "unreadable" | "not_genuine" {
  if (keys.length === 0) return "not_set_up";
  const digits = text.trim();
  if (!/^\d+$/.test(digits) || digits.length > MAX_DIGITS) return "unreadable";

  let hex = BigInt(digits).toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let data: Buffer;
  try {
    data = unzipSync(Buffer.from(hex, "hex"), { maxOutputLength: MAX_DATA });
  } catch {
    return "unreadable";
  }
  if (data.length <= SIGNATURE) return "unreadable";

  const signed = data.subarray(0, data.length - SIGNATURE);
  const signature = data.subarray(data.length - SIGNATURE);
  const genuine = keys.some((key) => {
    try { return verify("sha256", signed, key, signature); } catch { return false; }
  });
  if (!genuine) return "not_genuine";

  /* Only as many fields as there are names: the photo after them may hold
     the byte 255 itself. */
  const parts: string[] = [];
  let at = 0;
  const take = () => {
    const end = signed.indexOf(0xff, at);
    if (end < 0) return null;
    const part = signed.subarray(at, end).toString("latin1").trim();
    at = end + 1;
    return part;
  };
  const first = take();
  if (first === null) return "unreadable";
  const version = /^V\d+$/.test(first) ? first : "legacy";
  if (version === "legacy") parts.push(first);
  while (parts.length < FIELDS.length) {
    const part = take();
    if (part === null) return "unreadable";
    parts.push(part);
  }
  const f = Object.fromEntries(FIELDS.map((k, i) => [k, parts[i]!])) as Record<Field, string>;

  /* Signed by UIDAI, and still read as a person's details or not at all: a
     layout this file does not know must not fill the register with the
     wrong boxes. */
  const four = /^(\d{4})\d*$/.exec(f.reference)?.[1];
  if (!four || !f.name) return "unreadable";

  return {
    version,
    name: f.name,
    dateOfBirth: isoDate(f.dob),
    gender: ({ M: "male", F: "female", T: "transgender" } as const)[f.gender.toUpperCase() as "M"] ?? null,
    addressLine: line([f.house, f.street, f.landmark, f.location, f.vtc, f.postOffice, f.subDistrict,
      f.state && f.pincode ? `${f.state} ${f.pincode}` : f.state || f.pincode]),
    city: f.district || f.vtc || null,
    country: "India",
    lastFour: four,
  };
}

/** DD-MM-YYYY or DD/MM/YYYY (or YYYY-MM-DD) as YYYY-MM-DD; a year alone is no date. */
function isoDate(v: string): string | null {
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(v);
  const iso = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  return iso && !Number.isNaN(Date.parse(iso)) ? iso : null;
}

/** The parts present, each once in a row, as one line. */
function line(parts: readonly string[]): string | null {
  const kept = parts.map((p) => p.trim()).filter((p, i, all) => p && p !== all[i - 1]);
  return kept.length ? kept.join(", ").slice(0, 300) : null;
}

/** Is the QR's name the booking's? Letters only, case and order of words
    aside, and a title (Mr, Mrs …) ignored: every word of the shorter name is
    in the longer one. "Rahul Sharma" is "Rahul Kumar Sharma"; "R Sharma" is
    not. Not the same: the details wait for the desk as typed ones do. */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "shri", "smt", "kumari", "master"]);
  const words = (s: string | null | undefined) => (s ?? "").toLowerCase()
    .replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w && !TITLES.has(w));
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length) as [string[], string[]];
  return x.length > 0 && x.every((w) => y.includes(w));
}
