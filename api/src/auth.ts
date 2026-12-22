import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { env } from "./env.ts";
import { withUser, type Client } from "./db.ts";
import { noteSignIn, noteSignInFailure, isSignedOut } from "./signIns.ts";

/* ══════════════════════════════════════════════════════════════════
   AUTHENTICATION

   Firebase answers *who are you*. Postgres answers *what may you do*.
   Nothing in this file decides a permission — it resolves an identity
   and hands it to `withUser`, and RLS does the rest.

   The subject that goes into `app.user_id` is the raw Firebase uid.
   `app.current_user_id()` accepts either a staff uuid or a 28-character
   uid and resolves the latter through `staff.firebase_uid` or a Google
   login joined to the person (`staff_logins`, 310), so there
   is no lookup here that could run outside a policy.
   ══════════════════════════════════════════════════════════════════ */

let cached: App | null = null;

/* ⚠ EXPORTED, so `identity.ts` uses the SAME app rather than calling
   `initializeApp` a second time. Two initialisations against one
   project is the kind of thing that works in development and throws
   "The default Firebase app already exists" the first time both code
   paths run in one process. */
export function firebaseApp(): App {
  if (cached) return cached;
  if (!env.firebaseServiceAccount) {
    throw new Error("[auth] No service account configured.");
  }
  cached =
    getApps()[0] ??
    initializeApp({ credential: cert(JSON.parse(env.firebaseServiceAccount)) });
  return cached;
}

export interface Session {
  /** Whatever `app.user_id` was set to — a Firebase uid, or a staff uuid in dev. */
  subject: string;
  staffId: string;
  /** Null for somebody who signs in with a user ID and gave no email (287). */
  email: string | null;
  userId: string | null;
  fullName: string;
  isGroupAdmin: boolean;
}

export class Unauthenticated extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Unauthenticated";
  }
}

/* GOOGLE IS ASKED ONCE A MINUTE (the owner's D27-387, the load test). Asking on
   every request cost every click about 280 ms, and a slow moment at Google
   slowed the whole system. The token's signature and expiry are checked here on
   every request, without Google; whether it was revoked is asked at most once a
   minute. So a sign-in cancelled at Google can work for up to a minute more.
   Removing somebody in the PMS still acts at once: withSession reads the staff
   row on every request.

   Per token, not per uid: one device's check must not stand in for another's,
   or a cancelled device could ride on a good one for the rest of its hour. */
const ASK_GOOGLE_EVERY_MS = 60_000;
const askedGoogle = new Map<string, number>();

async function verified(app: App, token: string) {
  const auth = getAuth(app);
  const decoded = await auth.verifyIdToken(token);
  const key = `${decoded.uid}:${decoded.iat}`;
  if (Date.now() - (askedGoogle.get(key) ?? 0) >= ASK_GOOGLE_EVERY_MS) {
    await auth.verifyIdToken(token, true);
    await joinGoogle(decoded);
    if (askedGoogle.size >= 10_000) askedGoogle.clear(); // tokens last an hour; the next ask fills it again
    askedGoogle.set(key, Date.now());
  }
  return decoded;
}

/* SIGN IN WITH GOOGLE (the owner, 8 December; migration 310). A Google login
   is its own Firebase uid. The first time one arrives it is joined to the ONE
   active, non-test person whose email on People is the email Google verified
   (app.join_google_login); anything else joins nothing, and the uid resolves
   to nobody - a 401, as for any stranger. Asked with the once-a-minute check
   above, so before the first request of a token is answered. A join that
   cannot be written is a line in the log: the person is refused, never let in. */
export async function joinGoogle(decoded: {
  uid: string; email?: string; email_verified?: boolean;
  firebase?: { sign_in_provider?: string };
}): Promise<void> {
  if (decoded.firebase?.sign_in_provider !== "google.com") return;
  if (decoded.email_verified !== true || !decoded.email) return;
  await withUser("", (client) =>
    client.query("select app.join_google_login($1, $2)", [decoded.uid, decoded.email]))
    .catch((error: unknown) => {
      console.warn("[auth] Google login not joined:", error instanceof Error ? error.message : error);
    });
}

/**
 * Turns an incoming request's headers into a subject and its sign-in
 * (Firebase's `auth_time`, which the two-step check asks about: D27-396).
 * Throws `Unauthenticated` rather than returning null so a caller cannot
 * forget to check.
 */
export async function signInFor(headers: Headers): Promise<{ subject: string; authTime: number }> {
  /* Development only. `env.ts` refuses to start the process with this
     on in production, so this branch cannot exist on a deployed box.
     A test names its sign-in with x-dev-sign-in (two-step, D27-396). */
  if (env.allowDevAuth) {
    const dev = headers.get("x-dev-staff-id");
    if (dev) return { subject: dev, authTime: Number(headers.get("x-dev-sign-in")) || 0 };
  }

  const header = headers.get("authorization");
  if (!header?.startsWith("Bearer ")) {
    throw new Unauthenticated("No bearer token.");
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) throw new Unauthenticated("Empty bearer token.");

  /* Resolve the app OUTSIDE the try. A missing or malformed service
     account is a fault in the deployment, not in the caller's token, and
     inside the catch below it came back as "Token rejected." — sending an
     operator to debug a perfectly good credential while the real problem
     was that the process had never been given one. It is logged loudly and
     answered as a 500, because it is our failure and not theirs. */
  let app: App;
  try {
    app = firebaseApp();
  } catch (error) {
    console.error("[auth] cannot verify tokens:",
      error instanceof Error ? error.message : error);
    throw error;
  }

  try {
    const decoded = await verified(app, token);
    void noteSignIn(decoded.uid, decoded.auth_time, headers); // D27-243 5.4: the sign-in history
    if (await isSignedOut(decoded.uid, decoded.auth_time)) throw new Unauthenticated("Signed out on this device."); // D27-255
    return { subject: decoded.uid, authTime: decoded.auth_time };
  } catch (error) {
    /* Never echo the library's message back to the CALLER — it
       distinguishes "expired" from "wrong project" from "revoked",
       which is a probing aid and tells a legitimate user nothing
       they can act on beyond "sign in again".

       It goes to the server log, though. A rejection nobody can see the
       reason for is a rejection nobody can fix. */
    console.warn("[auth] token rejected:",
      error instanceof Error ? error.message : error);
    /* Not a token of ours at all (audit 18 Dec). One that expired, was signed
       out or could not be asked about at Google is somebody's own: not a try. */
    if ((error as { code?: string }).code === "auth/argument-error") void noteSignInFailure("token", headers);
    throw new Unauthenticated("Token rejected.");
  }
}

/**
 * Opens the session transaction and reads the caller's own staff row
 * through the `staff_self` policy. A subject that resolves to nothing —
 * a uid with no staff row, or a deactivated one — comes back empty,
 * and that is a 401 rather than an empty page.
 */
export async function withSession<T>(
  subject: string,
  fn: (client: Client, session: Session) => Promise<T>,
): Promise<T> {
  return withUser(subject, async (client) => {
    const { rows } = await client.query<{
      id: string;
      email: string | null;
      user_id: string | null;
      full_name: string;
      is_group_admin: boolean;
    }>(
      `select id, email, user_id, full_name, is_group_admin
         from staff
        where id = app.current_user_id()`,
    );

    const row = rows[0];
    if (!row) {
      throw new Unauthenticated("No active staff record for this account.");
    }

    return fn(client, {
      subject,
      staffId: row.id,
      email: row.email,
      userId: row.user_id,
      fullName: row.full_name,
      isGroupAdmin: row.is_group_admin,
    });
  });
}
