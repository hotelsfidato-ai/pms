import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";

/* ══════════════════════════════════════════════════════════════════
   SIGNING IN WITH THE EMAIL WHEN THE PERSON HAS A USER ID (SI-1)

   POST /api/sign-in/email finds the person by email (309), asks Firebase
   whether the password fits THAT person's one account, and only then makes
   a token for it. Google and firebase-admin are stood in for; nothing here
   reaches a real project.
   ══════════════════════════════════════════════════════════════════ */

process.env["FIREBASE_SERVICE_ACCOUNT"] = "{}";
process.env["FIREBASE_WEB_API_KEY"] = "server-web-key";

const made = vi.hoisted(() => ({ tokens: [] as string[] }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    createCustomToken: async (uid: string) => { made.tokens.push(uid); return `token-for-${uid}`; },
  }),
}));
vi.mock("../src/auth.ts", async (original) => ({
  ...(await original<typeof import("../src/auth.ts")>()),
  firebaseApp: () => ({}),
}));

const { app } = await import("../src/server.ts");
const { closePool } = await import("../src/db.ts");
const { env } = await import("../src/env.ts");
const { REFUSED, TOO_OFTEN, FLOOR_MS, forgetTriesForTests } = await import("../src/routes/signInByEmail.ts");

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const UID = "si-test-uid";
const PASSWORD = "the-right-one";

/* Google's answer: a yes, for this uid, only to the right password on the
   user ID's address. Every call is kept, to see what was sent. */
const google: Array<{ url: string; body: { email: string; password: string } }> = [];
let answerAs = UID;
const fetchStub = vi.fn(async (url: string | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as { email: string; password: string };
  google.push({ url: String(url), body });
  if (body.email === "si.test@users.fidatohotels.internal" && body.password === PASSWORD) {
    return new Response(JSON.stringify({ localId: answerAs }), { status: 200 });
  }
  return new Response(JSON.stringify({ error: { message: "INVALID_LOGIN_CREDENTIALS" } }), { status: 400 });
});

const knock = (body: unknown, ip = "10.0.0.1") => app.request("/api/sign-in/email", {
  method: "POST",
  headers: { "content-type": "application/json", "x-real-ip": ip },
  body: JSON.stringify(body),
});

beforeAll(async () => {
  await sql("delete from staff where email in ('si-test@fidato.in', 'si-noid@fidato.in')");
  await sql(`insert into staff (email, full_name, user_id, firebase_uid)
             values ('si-test@fidato.in', 'SI Test', 'si.test', $1)`, [UID]);
  await sql(`insert into staff (email, full_name, firebase_uid)
             values ('si-noid@fidato.in', 'SI No User ID', 'si-noid-uid')`);
  vi.stubGlobal("fetch", fetchStub);
  FLOOR_MS.value = 0;
});

beforeEach(() => {
  google.length = 0;
  made.tokens.length = 0;
  answerAs = UID;
  forgetTriesForTests();
  (env as { firebaseWebApiKey: string }).firebaseWebApiKey = "server-web-key";
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await sql("delete from staff where email in ('si-test@fidato.in', 'si-noid@fidato.in')");
  await closePool();
});

const refusedWith = async (res: Response, status = 401) => {
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error: status === 429 ? TOO_OFTEN : REFUSED });
  expect(made.tokens).toEqual([]);
};

describe("POST /api/sign-in/email", () => {
  it("finds the person by email, checks the password on their user ID's account, and gives a token", async () => {
    const res = await knock({ email: " SI-Test@Fidato.in ", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: `token-for-${UID}` });
    expect(google).toHaveLength(1);
    expect(google[0]!.body.email).toBe("si.test@users.fidatohotels.internal");
  });

  it("asks Google with the server's key, never one from the request", async () => {
    await knock({ email: "si-test@fidato.in", password: PASSWORD, key: "attacker-key", apiKey: "x" });
    expect(google[0]!.url).toContain("key=server-web-key");
    expect(google[0]!.url).not.toContain("attacker");
  });

  it("refuses a wrong password", async () => {
    await refusedWith(await knock({ email: "si-test@fidato.in", password: "wrong" }));
  });

  it("refuses an unknown email without asking Google", async () => {
    await refusedWith(await knock({ email: "nobody@fidato.in", password: PASSWORD }));
    expect(google).toHaveLength(0);
  });

  it("refuses when Google says yes for another account", async () => {
    answerAs = "somebody-else";
    await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }));
  });

  it("is not for a person without a user ID (their email is their Firebase address)", async () => {
    await refusedWith(await knock({ email: "si-noid@fidato.in", password: PASSWORD }));
    expect(google).toHaveLength(0);
  });

  it("refuses somebody deactivated", async () => {
    await sql("update staff set is_active = false where email = 'si-test@fidato.in'");
    try {
      await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }));
    } finally {
      await sql("update staff set is_active = true where email = 'si-test@fidato.in'");
    }
  });

  it("refuses, without asking Google, when the server has no web key", async () => {
    (env as { firebaseWebApiKey: string }).firebaseWebApiKey = "";
    await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }));
    expect(google).toHaveLength(0);
  });

  it("refuses when Google cannot be reached", async () => {
    fetchStub.mockRejectedValueOnce(new Error("offline"));
    await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }));
  });

  it("refuses what is not two strings, or too long", async () => {
    for (const body of [{}, { email: 1, password: PASSWORD }, { email: "si-test@fidato.in", password: ["x"] },
      { email: `${"a".repeat(250)}@x.in`, password: PASSWORD },
      { email: "si-test@fidato.in", password: "p".repeat(1025) }]) {
      await refusedWith(await knock(body));
    }
    expect(google).toHaveLength(0);
  });

  it("stops after ten tries for one email, and thirty from one address", async () => {
    for (let i = 0; i < 10; i++) await knock({ email: "si-test@fidato.in", password: "wrong" }, `10.1.0.${i}`);
    await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }, "10.1.1.1"), 429);

    forgetTriesForTests();
    for (let i = 0; i < 30; i++) await knock({ email: `n${i}@fidato.in`, password: "x" }, "10.2.0.1");
    await refusedWith(await knock({ email: "si-test@fidato.in", password: PASSWORD }, "10.2.0.1"), 429);
    /* Another desk is not held up by it. */
    expect((await knock({ email: "si-test@fidato.in", password: PASSWORD }, "10.3.0.1")).status).toBe(200);
  });

  it("does not answer a refusal before the floor, so a known email is not slower", async () => {
    FLOOR_MS.value = 300;
    try {
      const at = Date.now();
      await refusedWith(await knock({ email: "nobody@fidato.in", password: "x" }));
      expect(Date.now() - at).toBeGreaterThanOrEqual(290);
    } finally {
      FLOOR_MS.value = 0;
    }
  });

  it("needs no person, and the door does not leak to a path that starts the same", async () => {
    expect((await knock({ email: "si-test@fidato.in", password: PASSWORD })).status).toBe(200);
    expect((await app.request("/api/sign-ins")).status).toBe(401);
  });
});
