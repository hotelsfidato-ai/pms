import { Hono, type Context } from "hono";
import { getAuth } from "firebase-admin/auth";
import { firebaseApp } from "../auth.ts";
import { pool } from "../db.ts";
import { env } from "../env.ts";
import { addressForUserId } from "../identity.ts";

/* ══════════════════════════════════════════════════════════════════
   SIGNING IN WITH THE EMAIL WHEN THE PERSON HAS A USER ID (SI-1, the
   owner, 8 December: "when they enter via mail or user ID, both work")

   A person given a user ID (287) has ONE Firebase account, at the user
   ID's internal address. Their email is on staff.email and no Firebase
   account has it, so the sign-in page's own try with the email fails. It
   then asks here, with NO session (a door with no person, server.ts):

     POST /api/sign-in/email  {email, password}  ->  {token} | 401 | 429

   The person is found by email (309, active, with a user ID AND an
   account); the password is checked by Firebase on THAT account, and only
   a yes for that very account (`localId`) counts; then a custom token for
   it, which the page signs in with. One account, one password: the two-step
   and "set your own password" follow the account as they always did.

   ⚠ ONE REFUSAL FOR EVERYTHING - unknown email, wrong password, disabled,
   no web key, Google unreachable - so nobody learns which emails are staff.
   Refusals are not answered before FLOOR_MS, so a known email (a trip to
   Google) does not answer slower than an unknown one. Never logged: the
   body, the password.

   ⚠ THE WEB KEY IS THE SERVER'S (env), NEVER THE REQUEST'S: a key the caller
   chose would let another Firebase project say "yes".
   ══════════════════════════════════════════════════════════════════ */

export const signInByEmail = new Hono();

export const REFUSED = "That user ID or email and that password do not match.";
export const TOO_OFTEN = "Too many tries. Wait a few minutes and try again.";

/* ── How often (per email, per address) ───────────────────────────
   Every try counts, before anything is looked up, so the limit says nothing
   about whether the email is staff. Per address is looser: a hotel's desks
   share one. nginx's X-Real-IP, as guestDoorByRoom.ts.
   ponytail: in this process only, like guestDoorKit's; a second API
   process would double it. */
const WINDOW_MS = 10 * 60_000;
const PER_EMAIL = 10;
const PER_ADDRESS = 30;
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

const addressOf = (c: Context) =>
  c.req.header("x-real-ip")?.trim()
  || c.req.header("x-forwarded-for")?.split(",")[0]?.trim()
  || "direct";

export const FLOOR_MS = { value: 1_500 };

let warned = false;

/** Does Firebase take this password on this account? Only its own yes counts.
    Also asked by the forced "Set your own password" box (admin.ts, D18-9). */
export async function passwordFits(address: string, firebaseUid: string, password: string): Promise<boolean> {
  if (!env.firebaseWebApiKey) {
    if (!warned) {
      console.error("[sign-in] FIREBASE_WEB_API_KEY is not set: signing in with an email "
        + "for a person with a user ID is refused. Their user ID still works.");
      warned = true;
    }
    return false;
  }
  try {
    const res = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="
        + encodeURIComponent(env.firebaseWebApiKey),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: address, password, returnSecureToken: true }),
        signal: AbortSignal.timeout(10_000),
      });
    if (res.status !== 200) return false;
    const body = await res.json() as { localId?: unknown };
    return body.localId === firebaseUid;
  } catch {
    return false;
  }
}

signInByEmail.post("/email", async (c) => {
  const started = Date.now();
  const refuse = async (status: 401 | 429 = 401) => {
    const wait = started + FLOOR_MS.value - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    return c.json({ error: status === 429 ? TOO_OFTEN : REFUSED }, status);
  };

  const b = await c.req.json<{ email?: unknown; password?: unknown }>()
    .catch(() => ({}) as { email?: unknown; password?: unknown });
  const { email, password } = b;
  if (typeof email !== "string" || typeof password !== "string"
      || email.trim() === "" || password === ""
      || email.length > 254 || password.length > 1024) return refuse();

  const typed = email.trim().toLowerCase();
  /* Both counted, whichever is over. */
  const overEmail = tooOften(`email:${typed}`, PER_EMAIL);
  const overAddress = tooOften(`address:${addressOf(c)}`, PER_ADDRESS);
  if (overEmail || overAddress) return refuse(429);

  try {
    const { rows } = await pool.query<{ user_id: string; firebase_uid: string }>(
      "select user_id, firebase_uid from app.sign_in_by_email($1)", [typed]);
    const who = rows.length === 1 ? rows[0]! : null;
    if (!who || !(await passwordFits(addressForUserId(who.user_id), who.firebase_uid, password))) return refuse();
    const token = await getAuth(firebaseApp()).createCustomToken(who.firebase_uid);
    return c.json({ token });
  } catch (error) {
    /* Our failure (the database, the service account), logged without the
       request; the caller reads the same refusal. */
    console.error("[sign-in] by email failed:", error instanceof Error ? error.message : "unknown");
    return refuse();
  }
});
