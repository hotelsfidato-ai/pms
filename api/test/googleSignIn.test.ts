import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

/* ══════════════════════════════════════════════════════════════════
   SIGN IN WITH GOOGLE (the owner, 8 December; migration 310)

   A Google login is its own Firebase uid. The first time one arrives, the API
   joins it to the ONE active, non-test person whose email on People is the
   email Google verified - and to nobody otherwise. This suite has no
   Firebase: a stand-in decodes each "token" (as googleOnceAMinute.test.ts).
   What Firebase itself does with a Google sign-in is not proved here - see
   the lane's report (the Auth emulator was used for that).
   ══════════════════════════════════════════════════════════════════ */


vi.mock("firebase-admin/app", () => ({
  cert: () => ({}), initializeApp: () => ({}), getApps: () => [{}],
}));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => JSON.parse(Buffer.from(token, "base64url").toString()),
  }),
}));

process.env["FIREBASE_SERVICE_ACCOUNT"] = "{}";
const { app } = await import("../src/server.ts");
const { closePool } = await import("../src/db.ts");

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const RUN = Date.now();
let iat = Math.floor(RUN / 1000);
const mail = (who: string) => `gs-${who}-${RUN}@gmail.com`;
const ids: Record<string, string> = {};

/** A fresh token (its own iat, so the once-a-minute check runs for it). */
function token(uid: string, email: string, over: Record<string, unknown> = {}) {
  iat += 1;
  return Buffer.from(JSON.stringify({
    uid, iat, auth_time: iat, email, email_verified: true,
    firebase: { sign_in_provider: "google.com" }, ...over,
  })).toString("base64url");
}
const ask = async (t: string) =>
  app.request("/api/hotels", { headers: { authorization: `Bearer ${t}` } });
const joined = async (uid: string) =>
  (await sql("select staff_id::text from staff_logins where firebase_uid = $1", [uid])).rows[0]?.staff_id ?? null;

beforeAll(async () => {
  for (const who of ["clerk", "quiet", "tester", "gm"]) {
    ids[who] = (await sql(
      `insert into staff (email, full_name, is_active, test_only, firebase_uid)
       values ($1, $2, $3, $4, $5) returning id::text`,
      [mail(who), `GS ${who}`, who !== "quiet", who === "tester", `gs-pw-${who}-${RUN}`])).rows[0].id;
  }
  await sql(`insert into staff_hotels (staff_id, hotel_id, role)
             select $1, id, 'front_desk' from hotels where code = '5EL'`, [ids["clerk"]]);
  await sql(`insert into staff_hotels (staff_id, hotel_id, role)
             select $1, id, 'gm' from hotels where code = '5EL'`, [ids["gm"]]);
  /* Two-step on for the manager (D27-396): set up and confirmed. */
  await sql(`insert into staff_two_step (staff_id, secret, confirmed_at)
             values ($1, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', now())`, [ids["gm"]]);
});

afterAll(async () => {
  const all = Object.values(ids);
  await sql("delete from staff_logins where staff_id = any($1::uuid[])", [all]);
  await sql("delete from staff_two_step where staff_id = any($1::uuid[])", [all]);
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [all]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [all]);
  await closePool();
});

describe("the first Google sign-in", () => {
  it("joins the Google login to the one person with that email, and lets them in", async () => {
    const uid = `gs-google-clerk-${RUN}`;
    expect(await joined(uid)).toBeNull();
    expect((await ask(token(uid, mail("clerk").toUpperCase()))).status).toBe(200);
    expect(await joined(uid)).toBe(ids["clerk"]);
  });

  it("is them on every later sign-in, through the new table", async () => {
    const uid = `gs-google-clerk-${RUN}`;
    const res = await ask(token(uid, mail("clerk")));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { scope: { staffId: string } }).scope.staffId).toBe(ids["clerk"]);
  });

  it("refuses an email Google did not verify", async () => {
    const uid = `gs-google-unverified-${RUN}`;
    expect((await ask(token(uid, mail("clerk"), { email_verified: false }))).status).toBe(401);
    expect(await joined(uid)).toBeNull();
  });

  it("refuses a sign-in that is not Google's (a password account nobody holds)", async () => {
    const uid = `gs-password-stranger-${RUN}`;
    expect((await ask(token(uid, mail("clerk"), { firebase: { sign_in_provider: "password" } }))).status).toBe(401);
    expect(await joined(uid)).toBeNull();
  });

  it("refuses an email that is nobody's on People", async () => {
    const uid = `gs-google-nobody-${RUN}`;
    expect((await ask(token(uid, mail("nobody")))).status).toBe(401);
    expect(await joined(uid)).toBeNull();
  });

  it("refuses a switched-off person and a test-only person", async () => {
    for (const who of ["quiet", "tester"]) {
      const uid = `gs-google-${who}-${RUN}`;
      expect((await ask(token(uid, mail(who)))).status).toBe(401);
      expect(await joined(uid)).toBeNull();
    }
  });

  /* Two people with one email cannot exist: staff.email is unique (citext).
     app.join_google_login still asks for exactly one. */
});

describe("afterwards", () => {
  it("still asks a manager for the two-step code", async () => {
    const res = await ask(token(`gs-google-gm-${RUN}`, mail("gm")));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { twoStep?: string }).twoStep).toBe("code");
  });

  it("drops the Google login when the person's email changes on People", async () => {
    const uid = `gs-google-clerk-${RUN}`;
    await sql("update staff set email = $2 where id = $1", [ids["clerk"], `gs-clerk-moved-${RUN}@gmail.com`]);
    expect(await joined(uid)).toBeNull();
    /* The old email no longer joins anybody. */
    expect((await ask(token(uid, mail("clerk")))).status).toBe(401);
  });
});
