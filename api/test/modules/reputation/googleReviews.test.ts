import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { moduleOff } from "../../../src/moduleGate.ts";
import { GOOGLE_REFUSED, REPLY_ROLES } from "../../../src/modules/reputation/googleReviews.ts";
import { connected, forget, KEEP_MS, listReviews } from "../../../src/modules/reputation/google.ts";
import { ASSIGNABLE_ROLES } from "../../../../src/lib/permissions.ts";
import { SIGN_IN, startGoogle, type StandIn } from "./googleStandIn.ts";

/* ══════════════════════════════════════════════════════════════════
   GOOGLE REVIEWS (D22D-5, D22D-9) - Google's rules first

   What must never happen: a review's words, its writer, its stars or the
   hotel's reply in our database, a log or an error; a reply nobody pressed
   for; the real Google called from a test. Google is stood in for by
   googleStandIn.ts, from its documented answers.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const PID = process.pid.toString(36).toUpperCase();
const [ONE, TWO] = [`GA${PID}`, `GB${PID}`];
const TAG = `GRTEST${process.pid}`;
const SETTINGS = ["GOOGLE_REVIEWS_CLIENT_ID", "GOOGLE_REVIEWS_CLIENT_SECRET", "GOOGLE_REVIEWS_REFRESH_TOKEN", "GOOGLE_REVIEWS_STANDIN"];
const FIRST = "accounts/100/locations/501";

let google: StandIn;
let owner: string;
const hotel: Record<string, string> = {};
const staff: Record<string, string> = {};

const call = (who: string, path: string, method = "GET", body?: unknown, code = ONE) =>
  app.request(`/api/hotels/${code}/reviews${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const said = async (res: Response) => ((await res.json()) as { reason: string }).reason;
const switched = (on: boolean, code = ONE) => sql(
  `insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'google_reviews', $2)
   on conflict (hotel_id, module) do update set is_enabled = excluded.is_enabled`, [hotel[code], on]);
const matchedTo = (profile: string | null) => profile
  ? sql(`insert into google_review_profiles (hotel_id, profile) values ($1, $2)
         on conflict (hotel_id) do update set profile = excluded.profile`, [hotel[ONE], profile])
  : sql("delete from google_review_profiles where hotel_id = any($1)", [Object.values(hotel)]);
const records = async () => (await sql(
  "select * from google_review_replies where hotel_id = $1 order by id", [hotel[ONE]])).rows;
const writes = () => google.seen.filter((s) => s.method !== "GET" && s.path !== "/token");

beforeAll(async () => {
  google = await startGoogle();
  owner = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  const client = await db.connect();
  try {
    await client.query("select set_config('app.user_id', $1, false)", [owner]);
    for (const code of [ONE, TWO]) {
      hotel[code] = (await client.query(
        "select app.provision_property_unchecked($1, 'Google Test', 'Nowhere')::text as id", [code])).rows[0].id;
    }
    for (const role of ASSIGNABLE_ROLES) {
      staff[role] = (await client.query(
        "insert into staff (email, full_name) values ($1, $2) returning id::text",
        [`${TAG}-${role}@fidato.in`.toLowerCase(), `${TAG} ${role}`])).rows[0].id;
      await client.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [staff[role], hotel[ONE], role]);
    }
  } finally { client.release(); await db.end(); }
});

afterAll(async () => {
  for (const name of SETTINGS) delete process.env[name];
  await matchedTo(null);
  await sql("update staff set is_active = false where full_name like $1", [`${TAG}%`]);
  await google.close();
  await closePool();
});

/* Connected, switched on, matched, nothing held, Google well. */
beforeEach(async () => {
  process.env["GOOGLE_REVIEWS_CLIENT_ID"] = SIGN_IN.client_id;
  process.env["GOOGLE_REVIEWS_CLIENT_SECRET"] = SIGN_IN.client_secret;
  process.env["GOOGLE_REVIEWS_REFRESH_TOKEN"] = SIGN_IN.refresh_token;
  process.env["GOOGLE_REVIEWS_STANDIN"] = google.url;
  google.fail = null;
  await switched(true);
  await matchedTo(FIRST);
  await sql("delete from google_review_replies where hotel_id = $1", [hotel[ONE]]);
  forget();
  google.seen.length = 0;
});

describe("the switch, off", () => {
  it("is off at a hotel nobody switched, refuses every address, and asks Google nothing", async () => {
    await sql("delete from hotel_modules where hotel_id = $1 and module = 'google_reviews'", [hotel[ONE]]);
    for (const [path, method] of [["/google", "GET"], ["/google/profiles", "GET"], ["/google/profile", "PUT"],
      ["/google/rev-A1/reply", "PUT"], ["/google/rev-A1/reply", "DELETE"]] as const) {
      const res = await call(owner, path, method, method === "PUT" ? { text: "Hello", profile: FIRST } : undefined);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await said(res)).toBe(moduleOff("google_reviews"));
    }
    expect(google.seen).toEqual([]);
    expect(await records()).toEqual([]);
  });

  it("the Reviews screen's own answer is the same with it off and on, and names no Google", async () => {
    const on = await (await call(owner, "")).json();
    await switched(false);
    const off = await (await call(owner, "")).json();
    expect(off).toEqual(on);
    expect(Object.keys(off as object).sort()).toEqual([
      "canSend", "daysBack", "departures", "link", "linkSetAt", "linkSetBy", "mayAsk", "maySetLink", "notConnected"]);
    expect(google.seen).toEqual([]);
  });
});

describe("the connection", () => {
  it.each(SETTINGS.slice(0, 3))("without %s it says Google is not connected and what is needed", async (name) => {
    delete process.env[name];
    const body = await (await call(owner, "/google")).json() as { connected: boolean; reason: string; list: null };
    expect(body).toMatchObject({ connected: false, list: null, reason: GOOGLE_REFUSED.notConnected });
    expect(body.reason).toMatch(/client ID.*client secret.*refresh token/);
    expect((await call(owner, "/google/profiles")).status).toBe(503);
    expect((await call(owner, "/google/rev-A1/reply", "PUT", { text: "Thank you" })).status).toBe(503);
    expect(google.seen).toEqual([]);
  });

  it("never calls Google itself outside production, and production refuses a stand-in", () => {
    const three = Object.fromEntries(SETTINGS.slice(0, 3).map((n) => [n, "x"]));
    expect(connected({ ...three, NODE_ENV: "development" })).toBe(false);
    expect(connected({ ...three, NODE_ENV: "test" })).toBe(false);
    expect(connected({ ...three, NODE_ENV: "production" })).toBe(true);
    expect(() => connected({ ...three, NODE_ENV: "production", GOOGLE_REVIEWS_STANDIN: "http://127.0.0.1:1" })).toThrow(/STANDIN/);
  });

  it("a sign-in Google refuses is said, not shown as an empty list", async () => {
    process.env["GOOGLE_REVIEWS_REFRESH_TOKEN"] = "an-old-one";
    const res = await call(owner, "/google");
    expect(res.status).toBe(502);
    expect(await said(res)).toBe("Google's reviews could not be read. Google refused Fidato's sign-in. The owner has to connect Google again.");
  });
});

describe("which Google profile is this hotel's", () => {
  it("lists every account's profiles once, for the owner and an Admin only", async () => {
    const res = await call(staff["admin"]!, "/google/profiles");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ matched: FIRST, profiles: [
      { profile: FIRST, title: "Hotel Test One", address: "MG Road, Pune, 411001", storeCode: null },
      { profile: "accounts/100/locations/502", title: "Hotel Test Two", address: "Agra", storeCode: "T2" },
      { profile: "accounts/200/locations/503", title: "Hotel Test Three", address: null, storeCode: null },
    ] });
    for (const role of ASSIGNABLE_ROLES.filter((r) => r !== "owner" && r !== "admin")) {
      expect((await call(staff[role]!, "/google/profiles")).status, role).toBe(403);
      expect((await call(staff[role]!, "/google/profile", "PUT", { profile: null })).status, role).toBe(403);
    }
    expect((await sql("select profile from google_review_profiles where hotel_id = $1", [hotel[ONE]])).rows).toHaveLength(1);
  });

  it("takes only a profile Google listed, and gives one profile to one hotel", async () => {
    await matchedTo(null);
    const made = await call(owner, "/google/profile", "PUT", { profile: "accounts/9/locations/9" });
    expect([made.status, await said(made)]).toEqual([400, GOOGLE_REFUSED.notListed]);

    expect((await call(owner, "/google/profile", "PUT", { profile: FIRST })).status).toBe(200);
    await switched(true, TWO);
    const again = await call(owner, "/google/profile", "PUT", { profile: FIRST }, TWO);
    expect([again.status, await said(again)]).toEqual([409, GOOGLE_REFUSED.taken]);

    /* Kept: Google's identifiers and who matched it. Not its name. */
    const row = (await sql("select * from google_review_profiles where hotel_id = $1", [hotel[ONE]])).rows[0];
    expect(Object.keys(row).sort()).toEqual(["hotel_id", "matched_at", "matched_by", "profile"]);
    expect(row).toMatchObject({ profile: FIRST, matched_by: owner });
  });

  it("not matched, or the match taken away: nothing is read and nothing is sent", async () => {
    expect((await call(owner, "/google/profile", "PUT", { profile: null })).status).toBe(200);
    expect(await (await call(owner, "/google")).json()).toMatchObject({ matched: false, list: null, reason: GOOGLE_REFUSED.notMatched });
    expect((await call(owner, "/google/rev-A1/reply", "PUT", { text: "Thank you" })).status).toBe(409);
    expect(google.seen).toEqual([]);
  });
});

describe("the list", () => {
  type Body = { mayReply: boolean; list: { average: number; total: number; next: string | null; reviews: Record<string, unknown>[] } };

  it("is Google's: its order, its average and count, the words as sent", async () => {
    const body = await (await call(staff["front_desk"]!, "/google")).json() as Body;
    expect(body.mayReply).toBe(false);
    /* 4.3 and 187 are Google's own; the five here average 3.4. */
    expect([body.list.average, body.list.total, body.list.next]).toEqual([4.3, 187, null]);
    expect(body.list.reviews.map((r) => r["id"])).toEqual(["rev-A1", "rev-A2", "rev-A3", "rev-A4", "rev-A5"]);
    expect(body.list.reviews[0]).toEqual({
      id: "rev-A1", stars: 5, name: "Tara Quillen", writtenAt: "2026-12-20T09:15:00Z", changedAt: null,
      text: "Spotless room and a very kind front desk.\nBreakfast was hot at seven.", photos: 2, videos: 1,
      reply: null, sentBy: null, sentAt: null });
    expect(body.list.reviews[3]!["reply"]).toMatchObject({ state: "rejected", violation: "ADVERTISING_AND_SOLICITATION" });
    expect(body.list.reviews[2]).toMatchObject({ name: "A Google user", text: null, photos: 0 });
  });

  it("a hotel with no reviews has no average: null, never 0", async () => {
    const all = google.reviews.splice(0);
    const body = await (await call(owner, "/google")).json() as Body;
    google.reviews.push(...all);
    expect(body.list).toEqual({ average: null, total: null, reviews: [], next: null });
  });

  it("is held a few minutes at most, then dropped whether or not it is read again", async () => {
    expect(KEEP_MS).toBeLessThanOrEqual(5 * 60_000);
    const reads = () => google.seen.filter((s) => s.path.startsWith("/v4/")).length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await listReviews(FIRST);
      await listReviews(FIRST);
      expect(reads()).toBe(1);
      vi.advanceTimersByTime(KEEP_MS);
      await listReviews(FIRST);
      expect(reads()).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it.each([[500, "Google answered with an error (500)."], [429, "Google has had too many requests. Try again in a few minutes."],
    ["silent", "Google did not answer."], ["garbage", "Google did not answer."]] as const)(
    "a failed read (%s) says it failed, and no word of it reaches the answer or the log", async (status, words) => {
      google.fail = { path: /\/reviews$/, status };
      const logged: unknown[] = [];
      const spies = (["error", "warn", "log", "info"] as const).map((k) =>
        vi.spyOn(console, k).mockImplementation((...a) => { logged.push(...a); }));
      const res = await call(owner, "/google");
      spies.forEach((s) => s.mockRestore());
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ ok: false, reason: `Google's reviews could not be read. ${words}` });
      expect(text + JSON.stringify(logged)).not.toMatch(/Tara|Spotless|stand-in-(token|secret|refresh)/);
      /* And the failure is not held: the next read asks again. */
      google.fail = null;
      expect((await call(owner, "/google")).status).toBe(200);
    });
});

describe("replying", () => {
  it("is the owner's, an Admin's and the GM's, checked by the server", async () => {
    for (const role of ASSIGNABLE_ROLES) {
      const may = REPLY_ROLES.includes(role);
      expect(may, role).toBe(["owner", "admin", "gm"].includes(role));
      for (const method of ["PUT", "DELETE"] as const) {
        google.seen.length = 0;
        const res = await call(staff[role]!, "/google/rev-A3/reply", method, method === "PUT" ? { text: "Thank you" } : undefined);
        expect(res.status, `${role} ${method}`).toBe(may ? 200 : 403);
        expect(writes().length, `${role} ${method}`).toBe(may ? 1 : 0);
      }
    }
    expect((await records()).length).toBe(6);
  });

  it("sends the words to Google and keeps who, when and the review's id - nothing else", async () => {
    /* Read first, so the list is held when the reply goes. */
    await call(owner, "/google");
    const res = await call(staff["gm"]!, "/google/rev-A1/reply", "PUT", { text: "  Thank you, Tara.  " });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(writes()).toMatchObject([{ method: "PUT", path: `/v4/${FIRST}/reviews/rev-A1/reply`, body: '{"comment":"Thank you, Tara."}' }]);

    const kept = await records();
    expect(kept).toHaveLength(1);
    expect(Object.keys(kept[0]).sort()).toEqual(["act", "hotel_id", "id", "replied_at", "replied_by", "review_id"]);
    expect(kept[0]).toMatchObject({ review_id: "rev-A1", replied_by: staff["gm"] });

    /* The list is read again at once, with the reply waiting for Google. */
    const { list } = await (await call(owner, "/google")).json() as { list: { reviews: Record<string, unknown>[] } };
    expect(list.reviews.find((r) => r["id"] === "rev-A1")).toMatchObject({
      reply: { text: "Thank you, Tara.", state: "pending" }, sentBy: `${TAG} gm` });

    /* Nothing of it anywhere else in the database either. */
    const { rows: [scan] } = await sql(
      `select string_agg(format('select %L as t where exists (select 1 from public.%I x where x::text ~ %L)',
                                c.relname, c.relname, $1::text), ' union all ') as q
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`, ["Thank you, Tara|Tara Quillen|Spotless room"]);
    expect((await sql(scan.q)).rows).toEqual([]);

    expect((await call(staff["gm"]!, "/google/rev-A1/reply", "DELETE")).status).toBe(200);
    expect(google.reviews.find((r) => r.reviewId === "rev-A1")!.reply).toBeUndefined();
    expect((await records()).map((r) => r["act"])).toEqual(["sent", "deleted"]);

    /* A reply standing after that was written on Google itself: nobody here is named for it. */
    google.reviews.find((r) => r.reviewId === "rev-A1")!.reply =
      { comment: "Written on Google.", updateTime: "2026-12-22T05:00:00Z", reviewReplyState: "APPROVED" };
    const after = await (await call(owner, "/google")).json() as { list: { reviews: Record<string, unknown>[] } };
    expect(after.list.reviews.find((r) => r["id"] === "rev-A1")).toMatchObject({
      reply: { text: "Written on Google." }, sentBy: null, sentAt: null });
  });

  it("counts Google's 4,096 in bytes, not letters", async () => {
    /* 1,365 letters of three bytes are 4,095; one more is 4,098. */
    expect((await call(owner, "/google/rev-A1/reply", "PUT", { text: "छ".repeat(1365) })).status).toBe(200);
    google.seen.length = 0;
    const over = await call(owner, "/google/rev-A1/reply", "PUT", { text: "छ".repeat(1366) });
    expect([over.status, await said(over)]).toEqual([400, GOOGLE_REFUSED.tooLong]);
    for (const text of ["", "   ", 7, undefined]) {
      expect((await call(owner, "/google/rev-A1/reply", "PUT", { text })).status, String(text)).toBe(400);
    }
    expect((await call(owner, "/google/..%2F..%2Fx/reply", "PUT", { text: "Hello" })).status).toBe(400);
    expect(google.seen).toEqual([]);
  });

  it("a reply Google refuses is not recorded; one it never answered is, and the person is told", async () => {
    google.fail = { path: /\/reply$/, status: 403 };
    const no = await call(owner, "/google/rev-A1/reply", "PUT", { text: "Thank you" });
    expect(no.status).toBe(502);
    expect(await said(no)).toMatch(/^The reply was not sent\. Google refused\./);
    expect(await records()).toEqual([]);

    google.fail = { path: /\/reply$/, status: "silent" };
    const lost = await call(owner, "/google/rev-A1/reply", "PUT", { text: "Thank you" });
    expect([lost.status, await said(lost)]).toEqual([502, GOOGLE_REFUSED.unsure]);
    expect(await records()).toHaveLength(1);

    /* A sign-in that fails sent nothing, so there is nothing to record. */
    google.fail = null;
    process.env["GOOGLE_REVIEWS_REFRESH_TOKEN"] = "an-old-one";
    expect((await call(owner, "/google/rev-A1/reply", "PUT", { text: "Thank you" })).status).toBe(502);
    expect(await records()).toHaveLength(1);
  });

  it("reading the reviews sends none", async () => {
    await call(owner, "/google");
    await call(owner, "/google/profiles");
    expect(writes()).toEqual([]);
  });
});
