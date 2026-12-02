import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

/* ══════════════════════════════════════════════════════════════════
   SIGNING IN WITH A USER ID (the owner, 2 December; migration 287)

   Firebase is stood in for, as addPerson.test.ts does: the account calls
   are recorded, so each test can say whether Firebase was touched - the
   refusals that matter come BEFORE it is (088's lesson).
   ══════════════════════════════════════════════════════════════════ */

const calls = vi.hoisted(() => ({
  ensure: [] as { email: string; adopt: boolean | undefined }[],
  password: [] as string[],
  moved: [] as { uid: string; email: string }[],
  made: 0,
}));

vi.mock("../../../src/identity.ts", async (original) => ({
  ...(await original<typeof import("../../../src/identity.ts")>()),
  /* 28 characters: what app.current_user_id() reads as a Firebase uid. */
  ensureAccount: async (email: string, _n: string, _p?: string, o: { adopt?: boolean } = {}) => {
    calls.ensure.push({ email, adopt: o.adopt });
    calls.made += 1;
    return { uid: `u${calls.made}`.padEnd(28, "x"), existed: false };
  },
  setAccountPassword: async (uid: string) => { calls.password.push(uid); },
  setAccountEmail: async (uid: string, email: string) => { calls.moved.push({ uid, email }); },
}));

const { app } = await import("../../../src/server.ts");
const { closePool, withUser } = await import("../../../src/db.ts");
const { send } = await import("../../../src/sending.ts");

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const as = (id: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "x-dev-staff-id": id, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;

let ownerId: string;
let gmId: string;
let punId: string;
let mailId: string;

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  const mk = async (email: string, code: string, role: string, userId: string | null = null) => {
    const id = (await sql(
      `insert into staff (email, user_id, full_name, firebase_uid) values ($1, $2, $3, $4) returning id::text`,
      [email, userId, `UID ${role} ${code}`, `test-${(email ?? userId)!.replace(/\W/g, "")}`.slice(0, 40)])).rows[0].id;
    await sql(`insert into staff_hotels (staff_id, hotel_id, role)
               select $1, id, $2 from hotels where code = $3`, [id, role, code]);
    return id as string;
  };
  gmId = await mk("uid-gm@fidato.in", "AGR", "gm");
  mailId = await mk("uid-clerk@fidato.in", "AGR", "front_desk");
  /* Somebody at another hotel, with a user ID the AGR GM cannot see. */
  punId = await mk(null as unknown as string, "PUN", "front_desk", "priya.pun");
});

afterAll(async () => { await closePool(); });

const add = (by: string, body: Record<string, unknown>) =>
  as(by, "/admin/staff", "POST", {
    name: "Ravi Kumar", password: "a-real-password", hotelCode: "AGR", role: "front_desk", ...body,
  });

describe("adding somebody with a user ID", () => {
  it("creates the account at the internal address, new and never adopted, with no email", async () => {
    calls.ensure.length = 0;
    const res = await add(gmId, { userId: "Ravi.AGR" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(calls.ensure).toEqual([{ email: "ravi.agr@users.fidatohotels.internal", adopt: false }]);
    const row = (await sql("select email, user_id from staff where user_id = 'ravi.agr'")).rows[0];
    expect(row).toEqual({ email: null, user_id: "ravi.agr" });
  });

  it("refuses a taken user ID in any case, before Firebase - also one at a hotel the GM cannot see", async () => {
    calls.ensure.length = 0;
    const seen = await add(gmId, { userId: "RAVI.agr" });
    expect(seen.status).toBe(409);
    expect(await reason(seen)).toMatch(/^The user ID ravi\.agr is taken\./);
    /* priya.pun works at PUN only: invisible to this GM under RLS, and still taken. */
    const unseen = await add(gmId, { userId: "priya.pun" });
    expect(unseen.status).toBe(409);
    expect(await reason(unseen)).toMatch(/^The user ID priya\.pun is taken\./);
    expect(calls.ensure).toEqual([]);
  });

  it("refuses a user ID of the wrong shape, before anything is written", async () => {
    calls.ensure.length = 0;
    for (const bad of ["ravi kumar", "1ravi", "ra", "ravi..k", "ravi.", ".ravi", "ravi_k", "a".repeat(33)]) {
      const res = await add(gmId, { userId: bad });
      expect(res.status, bad).toBe(409);
      expect(await reason(res), bad).toMatch(/^A user ID is 3 to 32 lowercase letters/);
    }
    expect(calls.ensure).toEqual([]);
  });

  it("refuses a user ID's sign-in address typed as an email - the API and the database (088)", async () => {
    calls.ensure.length = 0;
    /* The owner may set anybody's password, so 088 alone would let this
       through and adopt priya.pun's account. */
    const res = await add(ownerId, { email: "Priya.Pun@users.fidatohotels.internal" });
    expect(res.status).toBe(409);
    expect(await reason(res)).toMatch(/^That is not an email address anybody reads/);
    expect(calls.ensure).toEqual([]);
    /* And the database's own answer, for any other caller: the AGR GM may not
       claim it; an address nobody has is still claimable. */
    const claim = (address: string) => withUser(gmId, async (client) =>
      (await client.query<{ ok: boolean }>("select app.may_claim_address($1) as ok", [address])).rows[0]!.ok);
    expect(await claim("priya.pun@users.fidatohotels.internal")).toBe(false);
    expect(await claim("nobody.yet@users.fidatohotels.internal")).toBe(true);
  });

  it("still refuses a GM 'adding' the owner's email - 088 holds", async () => {
    calls.ensure.length = 0;
    const res = await add(gmId, { email: "OWNER@fidato.in" });
    expect(res.status).toBe(403);
    expect(await reason(res)).toMatch(/already belongs to somebody you cannot manage/i);
    expect(calls.ensure).toEqual([]);
  });

  it("keeps an email-only person as before: the email is the sign-in", async () => {
    calls.ensure.length = 0;
    const res = await add(gmId, { email: "uid-mail-only@fidato.in" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(calls.ensure).toEqual([{ email: "uid-mail-only@fidato.in", adopt: true }]);
  });
});

describe("signing in with a user ID", () => {
  it("resolves a person with a user ID and no email to their own session", async () => {
    const uid = (await sql("select firebase_uid from staff where user_id = 'ravi.agr'")).rows[0].firebase_uid;
    expect(uid).toHaveLength(28);
    const res = await as(uid, "/hotels");
    expect(res.status, await res.clone().text()).toBe(200);
    const { scope } = (await res.json()) as { scope: { userId: string; email: string | null } };
    expect(scope).toMatchObject({ userId: "ravi.agr", email: null });
  });
});

describe("a password reset by the GM is temporary for a user ID", () => {
  it("is due at their next sign-in, and stops being due once they set their own", async () => {
    const { id, firebase_uid: uid } = (await sql(
      "select id::text, firebase_uid from staff where user_id = 'ravi.agr'")).rows[0];
    const reset = await as(gmId, `/admin/staff/${id}/password`, "POST", { password: "temp-pass-1" });
    expect(reset.status, await reset.clone().text()).toBe(200);
    expect(await reset.json()).toMatchObject({ ok: true, temporary: true });

    /* In the audit log: who reset whose. */
    expect((await sql(
      "select after->>'whose' as whose from audit_log where action = 'PASSWORD_RESET' and row_id = $1",
      [id])).rows).toEqual([{ whose: "Ravi Kumar" }]);

    const due = async () => (await (await as(uid, "/me/password")).json()) as { due: boolean; temporary: boolean };
    expect(await due()).toMatchObject({ due: true, temporary: true });

    const own = await as(uid, `/admin/staff/${id}/password`, "POST", { password: "my-own-pass" });
    expect(own.status, await own.clone().text()).toBe(200);
    expect(await due()).toMatchObject({ due: false, temporary: false });
  });

  it("is not temporary for an email login (unchanged)", async () => {
    const res = await as(gmId, `/admin/staff/${mailId}/password`, "POST", { password: "a-new-password" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, temporary: false });
  });
});

describe("giving somebody a user ID later (Edit)", () => {
  it("moves their sign-in to the user ID, and refuses a taken one with nothing changed", async () => {
    calls.moved.length = 0;
    const taken = await as(gmId, `/admin/staff/${mailId}`, "PATCH", { fullName: "Renamed", userId: "priya.pun" });
    expect(taken.status).toBe(409);
    expect(await reason(taken)).toMatch(/is taken/);
    /* Rolled back: the name too. */
    expect((await sql("select full_name, user_id from staff where id = $1", [mailId])).rows[0])
      .toEqual({ full_name: "UID front_desk AGR", user_id: null });

    const res = await as(gmId, `/admin/staff/${mailId}`, "PATCH", { userId: "sunil.agr" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(calls.moved).toEqual([{ uid: expect.any(String), email: "sunil.agr@users.fidatohotels.internal" }]);
    expect((await sql("select email, user_id from staff where id = $1", [mailId])).rows[0])
      .toEqual({ email: "uid-clerk@fidato.in", user_id: "sunil.agr" });
    expect((await sql("select after->>'userId' as u from audit_log where action = 'USER_ID' and row_id = $1",
      [mailId])).rows).toEqual([{ u: "sunil.agr" }]);
  });

  it("refuses a GM giving the owner a user ID", async () => {
    calls.moved.length = 0;
    const res = await as(gmId, `/admin/staff/${ownerId}`, "PATCH", { userId: "owner.agr" });
    expect(res.status).toBe(409);
    expect(calls.moved).toEqual([]);
    expect((await sql("select user_id from staff where id = $1", [ownerId])).rows[0].user_id).toBeNull();
  });
});

describe("a GM's People list is their own property's", () => {
  it("does not hold somebody who works only at another hotel", async () => {
    const res = await as(gmId, "/admin/staff");
    const { staff } = (await res.json()) as { staff: { id: string; userId: string | null }[] };
    expect(staff.some((s) => s.id === gmId)).toBe(true);
    expect(staff.some((s) => s.id === punId)).toBe(false);
    expect(staff.find((s) => s.userId === "ravi.agr")).toBeDefined();
  });
});

describe("the internal domain is never mailed", () => {
  it("does not send an email to a user ID's sign-in address, and the receiver is never called", async () => {
    const { createServer } = await import("node:http");
    let hits = 0;
    const server = createServer((_q, r) => { hits += 1; r.writeHead(200).end("ok"); });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as { port: number }).port}/x`;
    process.env["CRS_N8N_SECRET"] = "only-this-test-run";
    process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
    try {
      const hotel = (await sql("select id::text, code, name from hotels where code = 'AGR'")).rows[0];
      const result = await withUser(ownerId, (client) => send(client, {
        channel: "email", kind: "report", hotel,
        to: { name: "Ravi", email: "ravi.agr@users.fidatohotels.internal" },
      }));
      expect(result.ok).toBe(false);
      expect(hits).toBe(0);
    } finally {
      for (const k of ["CRS_N8N_URL", "CRS_N8N_SECRET", "WHATSAPP_PHONE_NUMBER_ID"]) delete process.env[k];
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
