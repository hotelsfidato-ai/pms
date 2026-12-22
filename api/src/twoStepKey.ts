import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/* ══════════════════════════════════════════════════════════════════
   A TWO-STEP KEY, ENCRYPTED WHERE IT IS KEPT (audit 18 Dec; migration 352)

   An authenticator's key (staff_two_step.secret) cannot be a hash: the code is
   worked out from it. Anybody who read the database, or a backup of it, could
   make everybody's codes. With TWO_STEP_KEY in the server's settings it is
   AES-256-GCM, kept as `v1:<which key>:<base64 of nonce, tag, text>`:

     v1          how it was encrypted, so another way can follow
     which key   the first 8 hex of the key's sha256: says which key it needs
                 (Connection health counts them) and nothing about the key
     the person  is tied in (GCM's additional data): one person's row copied
                 over another's does not open

   NO KEY SET, or one that is not a key: everything works as before and keys
   are kept plain; Connection health says so. THE KEY LOST or changed: codes
   cannot be checked (`KeyUnreadable`), recovery codes still work, and two-step
   can still be switched off. docs/go-live/two-step-key.md has the owner's
   steps and the way back in. Read when asked, never kept or printed.
   ══════════════════════════════════════════════════════════════════ */

/** 32 bytes as `openssl rand -base64 32` prints them. */
export function twoStepKey(): { key: Buffer; id: string } | "none" | "bad" {
  const text = process.env["TWO_STEP_KEY"]?.trim();
  if (!text) return "none";
  const key = Buffer.from(text, "base64");
  if (key.length !== 32 || key.toString("base64") !== text) return "bad";
  return { key, id: createHash("sha256").update(key).digest("hex").slice(0, 8) };
}

export class KeyUnreadable extends Error {}

export const isSealed = (stored: string): boolean => stored.startsWith("v1:");

/** How this person's key is kept: encrypted, or as it is with no key set. */
export function seal(secret: string, staffId: string): string {
  const k = twoStepKey();
  if (typeof k === "string") return secret;
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k.key, nonce).setAAD(Buffer.from(staffId));
  const text = Buffer.concat([c.update(secret, "utf8"), c.final()]);
  return `v1:${k.id}:${Buffer.concat([nonce, c.getAuthTag(), text]).toString("base64")}`;
}

/** The key itself, from either form. Throws KeyUnreadable. */
export function unseal(stored: string, staffId: string): string {
  if (!isSealed(stored)) return stored;
  const [, id, body] = stored.split(":") as [string, string, string];
  const k = twoStepKey();
  if (typeof k === "string" || k.id !== id) throw new KeyUnreadable();
  const b = Buffer.from(body, "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", k.key, b.subarray(0, 12), { authTagLength: 16 })
      .setAAD(Buffer.from(staffId)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new KeyUnreadable();
  }
}
