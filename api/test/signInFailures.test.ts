import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";

/* ══════════════════════════════════════════════════════════════════
   REPEATED FAILED SIGN-INS REACH THE OWNER AND THE ADMINS (audit 18 Dec, 352)

   The three doors this server sees: the email sign-in, a wrong two-step code,
   a token refused as nobody's. Five for one account or twenty from one address
   within a quarter of an hour. On the bell with the account's name, by email
   with none. Google and Firebase are stood in for; nothing leaves this PC.
   ══════════════════════════════════════════════════════════════════ */

process.env["FIREBASE_SERVICE_ACCOUNT"] = "{}";
process.env["FIREBASE_WEB_API_KEY"] = "server-web-key";
const REFUSE: Record<string, string> = {
  forged: "auth/argument-error", expired: "auth/id-token-expired", revoked: "auth/id-token-revoked",
};
vi.mock("firebase-admin/app", () => ({ cert: () => ({}), initializeApp: () => ({}), getApps: () => [{}] }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    /* "<uid>|<sign-in>", or one of the refusals above. */
    verifyIdToken: async (token: string) => {
      if (REFUSE[token]) throw Object.assign(new Error(token), { code: REFUSE[token] });
      const [uid, at] = token.split("|");
      return { uid, iat: Number(at), auth_time: Number(at) };
    },
  }),
}));

const { app } = await import("../src/server.ts");
const { closePool } = await import("../src/db.ts");
const { FLOOR_MS, forgetTriesForTests } = await import("../src/routes/signInByEmail.ts");
const { runOnce, signInFailures, signInsRow } = await import("../src/modules/connections-health/alerts.ts");

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const RUN = Date.now();
const ids: Record<string, string> = {};
const EMAIL = `sf-clerk-${RUN}@fidato.in`;
const posted: Array<Record<string, unknown>> = [];

beforeAll(async () => {
  FLOOR_MS.value = 0;
  ids["owner"] = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0].id;
  for (const [who, hotel, role] of [["clerk", "5EL", "front_desk"], ["admin", "5EL", "admin"], ["gm", "5EL", "gm"],
    ["agra", "AGR", "admin"]] as const) {
    ids[who] = (await sql("insert into staff (email, full_name) values ($1, $2) returning id::text",
      [`sf-${who}-${RUN}@fidato.in`, `SF ${who}`]))[0].id;
    await sql("insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $3 from hotels where code = $2",
      [ids[who], hotel, role]);
  }
});

beforeEach(async () => {
  posted.length = 0;
  forgetTriesForTests();
  await sql("delete from sign_in_failures");
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes("identitytoolkit")) return new Response("{}", { status: 400 });
    posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

afterAll(async () => {
  const mine = ["clerk", "admin", "gm", "agra"].map((w) => ids[w]);
  await sql("delete from sign_in_failures");
  await sql("delete from messages_sent where kind = 'health-alert'");
  await sql("delete from two_step_log where staff_id = any($1::uuid[])", [mine]);
  await sql("delete from staff_two_step where staff_id = any($1::uuid[])", [mine]);
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [mine]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [mine]);
  await closePool();
});

const knock = (email: string, ip = "10.1.1.1", password = "a-secret-guess") => app.request("/api/sign-in/email", {
  method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ email, password }),
});
const withToken = (token: string, ip = "10.1.1.2") =>
  app.request("/api/hotels", { headers: { authorization: `Bearer ${token}`, "x-real-ip": ip } });
const kept = async () => (await sql(
  "select door, staff_id::text as who, host(address) as address from sign_in_failures order by id")) as
  Array<{ door: string; who: string | null; address: string | null }>;
type Bell = Array<{ id: string; title: string; body: string; link: string }>;
const bell = async (who: string, hotel = "5EL") => ((await (await app.request(`/api/hotels/${hotel}/notifications`,
  { headers: { "x-dev-staff-id": ids[who]! } })).json()) as Bell).filter((n) => n.id.startsWith("failed-sign-ins"));
/** A token's failure is written behind the answer. */
const settled = async (n: number) => {
  for (let i = 0; i < 40 && (await kept()).length < n; i++) await new Promise((r) => setTimeout(r, 25));
  return kept();
};

describe("what is kept of a failure", () => {
  it("at the email door: whose account, and the address - never the email typed or the password", async () => {
    expect((await knock(` ${EMAIL.toUpperCase()} `)).status).toBe(401);
    expect((await knock("stranger@nowhere.example")).status).toBe(401);
    expect(await kept()).toEqual([
      { door: "email", who: ids["clerk"], address: "10.1.1.1" }, { door: "email", who: null, address: "10.1.1.1" }]);
    const all = JSON.stringify(await sql("select * from sign_in_failures"));
    expect(all).not.toMatch(/stranger|secret-guess|fidato\.in/i);
  });

  it("a wrong two-step code: the person signed in", async () => {
    const as = (path: string, body?: unknown) => app.request(path, { method: "POST",
      headers: { "x-dev-staff-id": ids["clerk"]!, "x-dev-sign-in": "77", "x-real-ip": "10.1.1.3", "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    expect((await as("/api/me/two-step/setup")).status).toBe(200);
    expect((await as("/api/me/two-step", { code: "not-a-code" })).status).toBe(409);
    expect(await kept()).toEqual([{ door: "code", who: ids["clerk"], address: "10.1.1.3" }]);
  });

  it("a made-up token, and a real sign-in that is nobody's here, once however often its screen asks", async () => {
    expect((await withToken("forged")).status).toBe(401);
    expect(await settled(1)).toEqual([{ door: "token", who: null, address: "10.1.1.2" }]);
    for (let i = 0; i < 3; i++) expect((await withToken(`a-stranger-${RUN}|5`)).status).toBe(401);
    await settled(2);
    await new Promise((r) => setTimeout(r, 100));
    expect(await kept()).toHaveLength(2);
  });

  it("not a sign-in of ours that ran out or was signed out: that is nobody trying", async () => {
    for (const token of ["expired", "revoked"]) expect((await withToken(token)).status).toBe(401);
    await new Promise((r) => setTimeout(r, 100));
    expect(await kept()).toEqual([]);
  });

  it("stops counting made-up tokens from one address, so they cannot fill the table", async () => {
    for (let i = 0; i < 35; i++) await withToken("forged");
    await settled(30);
    await new Promise((r) => setTimeout(r, 100));
    expect(await kept()).toHaveLength(30);
  });
});

describe("who is told", () => {
  it("nobody at four; at five the owner and that hotel's Admin, by name - not the GM, nor another hotel's Admin", async () => {
    for (let i = 0; i < 4; i++) await knock(EMAIL);
    expect(await bell("owner")).toEqual([]);
    await knock(EMAIL);
    for (const who of ["owner", "admin"]) {
      const [one, ...more] = await bell(who);
      expect(more, who).toEqual([]);
      expect(one).toMatchObject({ title: "5 failed sign-ins for SF clerk", link: "/settings/people/devices" });
      expect(JSON.stringify(one)).not.toMatch(/10\.1\.1\.1|fidato\.in/);
    }
    expect(await bell("gm")).toEqual([]);
    expect(await bell("agra", "AGR")).toEqual([]);
  });

  it("not for five spread over a longer time", async () => {
    for (let i = 0; i < 5; i++) await knock(EMAIL);
    await sql(`update sign_in_failures set at = now() - n * interval '5 minutes'
                 from (select id, row_number() over (order by id) as n from sign_in_failures) x where x.id = sign_in_failures.id`);
    expect(await bell("owner")).toEqual([]);
  });

  it("twenty from one address, whoever they were for: the owner and every Admin", async () => {
    await sql("insert into sign_in_failures (door, address) select 'token', '10.9.9.9' from generate_series(1, 19)");
    expect(await bell("owner")).toEqual([]);
    await knock("stranger@nowhere.example", "10.9.9.9");
    for (const [who, hotel] of [["owner", "5EL"], ["admin", "5EL"], ["agra", "AGR"]] as const) {
      expect((await bell(who, hotel)).map((n) => n.title), who).toEqual(["20 failed sign-ins from one internet address"]);
    }
  });

  it("the owner by email, once, naming nobody, through the connection alert", async () => {
    Object.assign(process.env, { CRS_N8N_URL: "http://127.0.0.1:1/pms-send", CRS_N8N_SECRET: "nothing-is-sent",
      WHATSAPP_PHONE_NUMBER_ID: "100000000000001", HEALTH_ALERT_EMAIL: "owner@example.test" });
    for (let i = 0; i < 6; i++) await knock(EMAIL);
    const memory = new Set<string>();
    const first = await runOnce({ memory, now: new Date() });
    expect(first.sent).toContain("sign-ins");
    const mail = posted.find((m) => (m["data"] as { connection?: string }).connection === "Failed sign-ins")!;
    expect(mail).toMatchObject({ kind: "health-alert", to: { email: "owner@example.test" }, data: {
      problem: "One account: 6 refused within 15 minutes. The bell names the account, for the owner and the Admins.", hotelName: "" } });
    expect(JSON.stringify(mail)).not.toMatch(/SF clerk|10\.1\.1\.1/);
    expect((await runOnce({ memory, now: new Date() })).sent).not.toContain("sign-ins");
  });

  it("no longer by email once the last was over an hour ago", async () => {
    for (let i = 0; i < 5; i++) await knock(EMAIL);
    const failures = await signInFailures();
    expect(signInsRow(failures, new Date())).not.toBeNull();
    expect(signInsRow(failures, new Date(Date.now() + 61 * 60_000))).toBeNull();
  });
});
