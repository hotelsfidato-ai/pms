import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

/* ══════════════════════════════════════════════════════════════════
   PASSWORDS BY ROLE (D27-243 5.3, D27-245)

   At least 10 characters for the owner, an Admin and a GM; 8 for
   everybody else. Somebody GIVEN one of those roles while holding a
   shorter password must set a 10-character one at their next sign-in.
   Firebase is stood in for, so the routes run on to the rows.
   ══════════════════════════════════════════════════════════════════ */

vi.mock("../../../src/identity.ts", async (original) => ({
  ...(await original<typeof import("../../../src/identity.ts")>()),
  ensureAccount: async (email: string) => ({ uid: `test-uid-${email}`, existed: false }),
  setAccountPassword: async () => {},
}));

const { app } = await import("../../../src/server.ts");
const { closePool } = await import("../../../src/db.ts");
const { env } = await import("../../../src/env.ts");
const { hashKey, issueKey } = await import("../../../src/modules/pos/index.ts");

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const RUN = Date.now();
const NINE = "nine-char";
const TEN = "ten-chars!";
let owner: string;
let gm: string;
let desk: string;

const post = (by: string, path: string, body: unknown) =>
  app.request(`/api${path}`, {
    method: "POST",
    headers: { "x-dev-staff-id": by, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const reason = async (res: Response) => String((await res.json() as { reason?: string }).reason ?? "");

beforeAll(async () => {
  owner = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  const at = async (email: string, role: string) => {
    const id = (await sql(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3) returning id::text`,
      [email, `PW ${role}`, `test-uid-${email}`])).rows[0].id as string;
    await sql(
      `insert into staff_hotels (staff_id, hotel_id, role)
       select $1, id, $2 from hotels where code = 'AGR'`, [id, role]);
    return id;
  };
  gm = await at(`pw-gm-${RUN}@fidato.in`, "gm");
  desk = await at(`pw-desk-${RUN}@fidato.in`, "front_desk");
});

afterAll(async () => {
  await sql(
    `update staff set is_active = false where email like $1`, [`pw-%-${RUN}@fidato.in`]);
  await sql(
    `delete from staff_hotels where staff_id in (select id from staff where email like $1)`,
    [`pw-%-${RUN}@fidato.in`]);
  await closePool();
});

describe("a password's length follows the role (5.3)", () => {
  it("asks 10 characters of a new GM, and 8 of a new desk clerk", async () => {
    const add = (role: string, password: string) => post(owner, "/admin/staff", {
      email: `pw-new-${role}-${RUN}@fidato.in`, name: `PW new ${role}`,
      password, hotelCode: "AGR", role,
    });
    const refused = await add("gm", NINE);
    expect(refused.status).toBe(409);
    expect(await reason(refused)).toContain("10 characters");
    expect((await add("front_desk", NINE)).status).toBe(200);
  });

  it("asks the same of a reset, by the person's role", async () => {
    const forGm = await post(owner, `/admin/staff/${gm}/password`, { password: NINE });
    expect(forGm.status).toBe(409);
    expect(await reason(forGm)).toContain("10 characters");
    expect((await post(owner, `/admin/staff/${gm}/password`, { password: TEN })).status).toBe(200);
    expect((await post(owner, `/admin/staff/${desk}/password`, { password: NINE })).status).toBe(200);
  });
});

describe("given a manager's role with a short password (D27-245)", () => {
  it("must set a 10-character one at the next sign-in, and that clears it", async () => {
    const due = async () => (await (await app.request("/api/me/password", {
      headers: { "x-dev-staff-id": desk },
    })).json()) as { due: boolean; min: number };

    expect(await due()).toEqual({ due: false, temporary: false, min: 8 });
    /* Their 9-character password is fine for the desk... */
    expect((await post(owner, `/admin/staff/${desk}/password`, { password: NINE })).status).toBe(200);
    /* ...and not for the GM they are made. */
    expect((await post(owner, `/admin/staff/${desk}/access`, { code: "AGR", role: "gm" })).status)
      .toBe(200);
    expect(await due()).toEqual({ due: true, temporary: false, min: 10 });

    /* They set their own, long enough: nothing is due. */
    expect((await post(desk, `/admin/staff/${desk}/password`, { password: TEN })).status).toBe(200);
    expect(await due()).toEqual({ due: false, temporary: false, min: 10 });
  });
});

describe("your own password needs a recent sign-in (audit 18 Dec, item 2)", () => {
  const postAt = (by: string, path: string, body: unknown, signedInAt: number) =>
    app.request(`/api${path}`, {
      method: "POST",
      headers: { "x-dev-staff-id": by, "x-dev-sign-in": String(signedInAt), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const now = () => Math.floor(Date.now() / 1000);

  it("refuses your own with a sign-in over 5 minutes old, takes it with a recent one", async () => {
    const old = await postAt(gm, `/admin/staff/${gm}/password`, { password: TEN }, now() - 600);
    expect(old.status).toBe(409);
    expect(await reason(old)).toContain("sign in again");
    expect((await postAt(gm, `/admin/staff/${gm}/password`, { password: TEN }, now() - 60)).status)
      .toBe(200);
  });

  it("leaves somebody else's as it was, whatever the sign-in's age", async () => {
    expect((await postAt(owner, `/admin/staff/${gm}/password`, { password: TEN }, now() - 86400)).status)
      .toBe(200);
  });
});

describe("the box that must be answered asks for the current password (D18-9)", () => {
  const CURRENT = "the-temporary-one";
  const uid = `test-uid-pw-desk-${RUN}@fidato.in`;
  /* Google stood in for: a yes for this account only to its own password. */
  const google = vi.fn(async (_url: string | URL, init?: RequestInit) => {
    const { email, password } = JSON.parse(String(init?.body)) as { email: string; password: string };
    return email === `pw-desk-${RUN}@fidato.in` && password === CURRENT
      ? new Response(JSON.stringify({ localId: uid }), { status: 200 })
      : new Response("{}", { status: 400 });
  });
  const set = (body: unknown, signedInAt = Math.floor(Date.now() / 1000) - 600) =>
    app.request(`/api/admin/staff/${desk}/password`, {
      method: "POST",
      headers: { "x-dev-staff-id": desk, "x-dev-sign-in": String(signedInAt), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const key = env.firebaseWebApiKey;
  const mustSet = () => sql("update staff set must_change_password = true where id = $1", [desk]);
  beforeAll(async () => {
    vi.stubGlobal("fetch", google);
    await mustSet();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    (env as { firebaseWebApiKey: string }).firebaseWebApiKey = key;
  });

  it("refuses without it, or with a wrong one, and takes the right one, on an old sign-in", async () => {
    (env as { firebaseWebApiKey: string }).firebaseWebApiKey = "a-key";
    const none = await set({ password: TEN });
    expect(none.status).toBe(409);
    expect(await reason(none)).toContain("sign in again");
    const wrong = await set({ password: TEN, current: "a-guess" });
    expect(wrong.status).toBe(409);
    expect(await reason(wrong)).toContain("not your current password");
    /* A wrong one is refused however recent the sign-in. */
    expect((await set({ password: TEN, current: "a-guess" }, Math.floor(Date.now() / 1000))).status).toBe(409);
    expect((await set({ password: TEN, current: CURRENT })).status).toBe(200);
  });

  it("falls back to a recent sign-in on a server that cannot check it", async () => {
    await mustSet();
    (env as { firebaseWebApiKey: string }).firebaseWebApiKey = "";
    expect((await set({ password: TEN, current: CURRENT })).status).toBe(409);
    expect((await set({ password: TEN, current: CURRENT }, Math.floor(Date.now() / 1000) - 60)).status).toBe(200);
  });
});

describe("a temporary password is refused by the server too (audit 18 Dec, low points)", () => {
  /* Somebody at the desk who signs in with a user ID: what their manager sets is temporary. */
  let temp: string;
  let signIn = Math.floor(Date.now() / 1000);
  const asked = (path: string, init: { method?: string; body?: unknown } = {}, who = temp) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { "x-dev-staff-id": who, "x-dev-sign-in": String(signIn), "content-type": "application/json" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  const isTemporary = async () =>
    (await sql("select password_temporary as t from staff where id = $1", [temp])).rows[0].t as boolean;

  beforeAll(async () => {
    temp = (await sql(
      `insert into staff (email, full_name, user_id, firebase_uid) values ($1, 'PW temp', $2, $3) returning id::text`,
      [`pw-temp-${RUN}@fidato.in`, `pw.temp.${RUN}`, `test-uid-pw-temp-${RUN}`])).rows[0].id;
    await sql(`insert into staff_hotels (staff_id, hotel_id, role)
               select $1, id, 'gm' from hotels where code = 'AGR'`, [temp]);
  });

  it("answers only what the box needs until they choose their own, then everything", async () => {
    const TENS = "ten-chars-1";
    expect((await post(owner, `/admin/staff/${temp}/password`, { password: TENS })).status).toBe(200);
    expect(await isTemporary()).toBe(true);
    signIn += 1;

    for (const [method, path, body] of [
      ["GET", "/hotels/AGR/stays"], ["GET", "/admin/staff"], ["GET", "/hotels/AGR/notifications"],
      ["PUT", "/me/preferences", { homeScreen: "rooms" }],
      /* Somebody else's password is not "their own". */
      ["POST", `/admin/staff/${desk}/password`, { password: TENS }],
    ] as const) {
      const res = await asked(path, { method, body });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toEqual({ ok: false, passwordDue: true,
        error: "Your password was set for you by your manager. Choose your own to go on." });
    }

    /* What the box needs: who they are, whether it is due, two-step, and their own. */
    expect((await asked("/hotels")).status).toBe(200);
    expect(await (await asked("/me/password")).json()).toEqual({ due: true, temporary: true, min: 10 });
    expect((await asked("/me/two-step")).status).toBe(200);
    expect((await asked(`/admin/staff/${temp}/password`, { method: "POST", body: { password: NINE } })).status,
      "too short for a GM: refused by the route, not the gate").toBe(409);
    expect((await asked(`/admin/staff/${temp}/password`, { method: "POST", body: { password: TENS } })).status).toBe(200);

    expect(await isTemporary()).toBe(false);
    expect((await asked("/hotels/AGR/stays")).status, "at once, on the same sign-in").toBe(200);
  });

  it("stops somebody already signed in at their next request, not a minute later", async () => {
    signIn += 1;
    expect((await asked("/hotels/AGR/stays")).status).toBe(200);
    expect((await post(owner, `/admin/staff/${temp}/password`, { password: TEN })).status).toBe(200);
    expect((await asked("/hotels/AGR/stays")).status).toBe(403);
    expect((await asked(`/admin/staff/${temp}/password`, { method: "POST", body: { password: TEN } })).status).toBe(200);
  });

  /* D23D-4 (release 47): the first one, typed on People > Add, as a later reset. */
  it("is the first password too, for somebody added with a user ID, and not for one added by email only", async () => {
    const add = async (who: Record<string, string>) => {
      const res = await post(owner, "/admin/staff",
        { name: "PW first", password: TEN, hotelCode: "AGR", role: "front_desk", ...who });
      expect(res.status, await res.clone().text()).toBe(200);
      return await res.json() as { id: string; temporary: boolean };
    };
    const byId = await add({ userId: `pw.first.${RUN}` });
    expect(byId.temporary).toBe(true);
    signIn += 1;
    expect((await asked("/hotels/AGR/stays", {}, byId.id)).status).toBe(403);
    expect(await (await asked("/me/password", {}, byId.id)).json()).toEqual({ due: true, temporary: true, min: 8 });
    const own = { method: "POST", body: { password: "their-own-1" } };
    expect((await asked(`/admin/staff/${byId.id}/password`, own, byId.id)).status).toBe(200);
    expect((await asked("/hotels/AGR/stays", {}, byId.id)).status).toBe(200);

    /* A user ID and an email: the user ID decides. */
    expect((await add({ userId: `pw.both.${RUN}`, email: `pw-both-${RUN}@fidato.in` })).temporary).toBe(true);

    const byEmail = await add({ email: `pw-mail-${RUN}@fidato.in` });
    expect(byEmail.temporary).toBe(false);
    expect((await asked("/hotels/AGR/stays", {}, byEmail.id)).status).toBe(200);
    await sql(`delete from staff_hotels where staff_id in (select id from staff where full_name = 'PW first')`);
    await sql("update staff set is_active = false where full_name = 'PW first'");
  });
});

/* D23D-5 (release 47): the same refusal while "Set a longer password" is due. */
describe("a longer password that is due is asked for by the server too", () => {
  let signIn = Math.floor(Date.now() / 1000);
  const LONGER = "Your role now reaches more, so your password is at least 10 characters. Set one to go on.";
  const made: string[] = [];
  const asked = (who: string, path: string, init: { method?: string; body?: unknown } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { "x-dev-staff-id": who, "x-dev-sign-in": String(signIn), "content-type": "application/json" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  const ownPassword = (who: string, password: string) =>
    asked(who, `/admin/staff/${who}/password`, { method: "POST", body: { password } });
  /* Somebody with the flag up, in this role; none: rostered nowhere. */
  const owing = async (name: string, role: string | null, groupAdmin = false) => {
    const id = (await sql(
      `insert into staff (email, full_name, firebase_uid, is_group_admin) values ($1, $2, $3, $4) returning id::text`,
      [`pw-owes-${name}-${RUN}@fidato.in`, `PW owes ${name}`, `test-uid-owes-${name}-${RUN}`, groupAdmin])).rows[0].id as string;
    made.push(id);
    if (role) {
      await sql(`insert into staff_hotels (staff_id, hotel_id, role)
                 select $1, id, $2 from hotels where code = 'AGR'`, [id, role]);
    }
    await sql("update staff set must_change_password = true where id = $1", [id]);
    return id;
  };
  afterAll(async () => {
    await sql("delete from staff_hotels where staff_id = any($1)", [made]);
    await sql("update staff set is_active = false where id = any($1)", [made]);
  });

  it("answers only what the box needs, in its own words, until it is set, then everything", async () => {
    signIn += 1;
    const who = await owing("gm", "gm");
    for (const [method, path, body] of [
      ["GET", "/hotels/AGR/stays"], ["GET", "/admin/staff"], ["GET", "/hotels/AGR/notifications"],
      ["PUT", "/me/preferences", { homeScreen: "rooms" }],
      ["POST", `/admin/staff/${desk}/password`, { password: TEN }],
    ] as const) {
      const res = await asked(who, path, { method, body });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toEqual({ ok: false, passwordDue: true, error: LONGER });
    }
    expect((await asked(who, "/hotels")).status).toBe(200);
    expect((await asked(who, "/me/two-step")).status).toBe(200);
    expect(await (await asked(who, "/me/password")).json()).toEqual({ due: true, temporary: false, min: 10 });
    expect((await ownPassword(who, NINE)).status).toBe(409);
    expect((await asked(who, "/hotels/AGR/stays")).status, "still due").toBe(403);
    expect((await ownPassword(who, TEN)).status).toBe(200);
    expect((await asked(who, "/hotels/AGR/stays")).status, "at once, on the same sign-in").toBe(200);
  });

  /* Nobody is locked out: whoever the flag is on can set it with what the box
     says, once, and go on. The last three were given a manager's role and lost
     it again; 8 characters would have left it due for ever. */
  it.each([
    ["owner", "owner", false], ["admin", "admin", false], ["groupadmin", null, true],
    ["desk", "front_desk", false], ["viewer", "read_only", false], ["nowhere", null, false],
  ] as const)("lets them set it and go on: %s", async (name, role, groupAdmin) => {
    signIn += 1;
    const who = await owing(name, role, groupAdmin);
    expect((await asked(who, "/me/preferences", { method: "PUT", body: { homeScreen: "rooms" } })).status).toBe(403);
    const { min } = await (await asked(who, "/me/password")).json() as { min: number };
    expect((await ownPassword(who, "x1".repeat(20).slice(0, min))).status).toBe(200);
    expect(await (await asked(who, "/me/password")).json()).toMatchObject({ due: false });
    expect((await asked(who, "/me/preferences", { method: "PUT", body: { homeScreen: "rooms" } })).status).toBe(200);
  });

  it("never catches a till's service account, which nobody signs in as", async () => {
    const till = await owing("till", "pos");
    await sql("update staff set password_temporary = true where id = $1", [till]);
    const key = issueKey();
    await sql(`insert into pos_outlets (hotel_id, code, name, category, staff_id, api_key_hash)
               select id, 'PW47', 'PW till', 'food', $1, $2 from hotels where code = 'AGR'`, [till, hashKey(key)]);
    try {
      const res = await app.request("/api/pos/rooms", { headers: { "x-pos-key": key } });
      expect(res.status, await res.clone().text()).toBe(200);
    } finally {
      await sql("delete from pos_outlets where code = 'PW47'");
    }
  });
});

/* D23D-3 (ADM-26): the website goes to the sign-in page when, and only when,
   the password just set was the one this sign-in was made with. */
describe("setting a password says whether it ended this sign-in", () => {
  it("does for your own login, not for your Google one, and not for somebody else's", async () => {
    const uid = `pw47-${RUN}`.padEnd(28, "x");
    const google = `g47-${RUN}`.padEnd(28, "x");
    const id = (await sql(
      `insert into staff (email, full_name, firebase_uid, long_password) values ($1, 'PW self', $2, true) returning id::text`,
      [`pw-self-${RUN}@fidato.in`, uid])).rows[0].id as string;
    await sql(`insert into staff_hotels (staff_id, hotel_id, role)
               select $1, id, 'gm' from hotels where code = 'AGR'`, [id]);
    await sql("insert into staff_logins (staff_id, firebase_uid, provider) values ($1, $2, 'google.com')", [id, google]);
    const ended = async (by: string, whose: string) => {
      const res = await post(by, `/admin/staff/${whose}/password`, { password: TEN });
      expect(res.status, await res.clone().text()).toBe(200);
      return (await res.json() as { signedOut: boolean }).signedOut;
    };
    expect(await ended(uid, id)).toBe(true);
    expect(await ended(google, id)).toBe(false);
    expect(await ended(uid, desk)).toBe(false);
  });
});

describe("a service account's address (audit 18 Dec, item 4)", () => {
  it("is refused for a person, whatever its case", async () => {
    const res = await post(owner, "/admin/staff", {
      email: `pw-hidden-${RUN}@Service.Invalid`, name: "PW hidden",
      password: TEN, hotelCode: "AGR", role: "gm",
    });
    expect(res.status).toBe(409);
    expect(await reason(res)).toContain("not an email address anybody reads");
  });
});
