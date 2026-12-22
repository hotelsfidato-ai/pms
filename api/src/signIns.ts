import { withUser } from "./db.ts";

/* ══════════════════════════════════════════════════════════════════
   THE SIGN-IN HISTORY (D27-243 5.4)

   Called by `auth.ts` each time a token is verified. A sign-in is one
   Firebase `auth_time`; its tokens are refreshed hourly and sent with
   every request, so this keeps the ones already written and writes each
   sign-in once (`app.note_sign_in` also ignores a repeat). It never
   throws into the request: a history that cannot be written is a line
   in the server's log, not a refused sign-in.
   ══════════════════════════════════════════════════════════════════ */

const seen = new Set<string>();

/* ── One device signed out (P7, D27-255) ──────────────────────────
   Firebase can only revoke ALL of a person's sessions, so one sign-in is
   refused here, by (uid, auth_time). The list is the database's
   (app.signed_out_sign_ins), read once per process - the API is one
   process (deploy/fidato-api.service) - and added to when a device is
   signed out through this server. */
let signedOut: Promise<Set<string>> | null = null;
const keyOf = (uid: string, authTime: number) => `${uid}:${authTime}`;

function loadSignedOut(): Promise<Set<string>> {
  signedOut ??= withUser("", async (client) => new Set(
    (await client.query<{ firebase_uid: string; t: string }>(
      "select firebase_uid, extract(epoch from auth_time)::bigint::text as t from app.signed_out_sign_ins()",
    )).rows.map((r) => keyOf(r.firebase_uid, Number(r.t)))))
    .catch((error: unknown) => {
      signedOut = null; // asked again on the next request
      throw error;
    });
  return signedOut;
}

/** Is this sign-in one somebody signed out? Called by auth.ts on every token. */
export async function isSignedOut(uid: string, authTime: number | undefined): Promise<boolean> {
  if (!authTime) return false;
  /* A list that cannot be read is not a reason to sign everybody out (a 401
     sends the page to sign-in): the request meets the same database next. */
  const list = await loadSignedOut().catch((error: unknown) => {
    console.warn("[sign-ins] signed-out list not read:", error instanceof Error ? error.message : error);
    return null;
  });
  return list?.has(keyOf(uid, authTime)) ?? false;
}

/** A device was just signed out here: refuse it from the next request. */
export async function markSignedOut(uid: string, authTime: number): Promise<void> {
  (await loadSignedOut()).add(keyOf(uid, authTime));
}

/** A fresh process, for the test that the list survives a restart. */
export function forgetSignedOutForTests(): void {
  signedOut = null;
}

export function noteSignIn(uid: string, authTime: number | undefined, headers: Headers): Promise<void> {
  if (!authTime) return Promise.resolve();
  const key = `${uid}:${authTime}`;
  if (seen.has(key)) return Promise.resolve();
  /* ponytail: a cap, not an LRU; the database ignores a repeat anyway. */
  if (seen.size > 10_000) seen.clear();
  seen.add(key);

  const device = headers.get("user-agent")?.slice(0, 300) ?? null;
  /* SEC-13: nginx sets X-Real-IP to the address it saw. X-Forwarded-For's
     first entry is whatever the caller wrote, so it is not read. */
  const address = headers.get("x-real-ip")?.trim() || null;
  return withUser("", (client) => client.query(
    "select app.note_sign_in($1, to_timestamp($2), $3, $4)", [uid, authTime, device, address]))
    .then(() => undefined, (error: unknown) => {
      seen.delete(key);
      console.warn("[sign-ins] not recorded:", error instanceof Error ? error.message : error);
    });
}

/* ── A sign-in that failed (audit 18 Dec, migration 352) ──────────
   Kept so that repeated ones reach the owner and the Admins: on the bell
   (routes/notifications.ts) and by the alert email (connections-health/
   alerts.ts). The doors: the email sign-in (routes/signInByEmail.ts), a wrong
   two-step code, and a token refused as nobody's here. A password refused by
   Google itself never reaches this server.

   Like the history above it never throws into the request, and keeps no email,
   password or code: the database finds whose account it was and forgets the
   rest. `once`: a token's sign-in, so an open screen asking again and again
   counts as the one refusal it is. */
const TOKENS_AN_ADDRESS = 30;
export function noteSignInFailure(
  door: "email" | "code" | "token", headers: Headers,
  who: { email?: string; subject?: string; once?: string } = {},
): Promise<void> {
  const address = headers.get("x-real-ip")?.trim() || null;
  if (who.once) {
    if (seen.has(`failed:${who.once}`)) return Promise.resolve();
    if (seen.size > 10_000) seen.clear();
    seen.add(`failed:${who.once}`);
  } else if (door === "token" && tooOften(`token:${address}`, TOKENS_AN_ADDRESS)) {
    return Promise.resolve(); // counted enough to be told; made-up tokens must not fill the table
  }
  return withUser(who.subject ?? "", (client) => client.query(
    "select app.note_sign_in_failure($1, $2, $3)", [door, who.email ?? null, address]))
    .then(() => undefined, (error: unknown) => {
      console.warn("[sign-ins] a failure not recorded:", error instanceof Error ? error.message : error);
    });
}

/* ── How often something was tried ────────────────────────────────
   ponytail: in this process only, like guestDoorKit's; a second API
   process would double it. */
const WINDOW_MS = 10 * 60_000;
const tries = new Map<string, { since: number; n: number }>();

export function tooOften(key: string, limit: number): boolean {
  const now = Date.now();
  if (tries.size > 10_000) {
    for (const [k, t] of tries) if (now - t.since > WINDOW_MS) tries.delete(k);
  }
  const t = tries.get(key);
  if (!t || now - t.since > WINDOW_MS) {
    tries.set(key, { since: now, n: 1 });
    return false;
  }
  t.n += 1;
  return t.n > limit;
}

export const forgetTriesForTests = () => tries.clear();
