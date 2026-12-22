import { Hono, type Context } from "hono";
import type { PoolClient as Client } from "pg";
import { withSession } from "../../auth.ts";
import { moduleGate } from "../../moduleGate.ts";
import { hasRoleAt, hotelFor, LINK_ROLES, REVIEWS_REFUSED, VIEW_ROLES } from "./reputation.ts";
import {
  connected, GoogleError, listProfiles, listReviews, REPLY_BYTES, REVIEW_ID, sendReply, signIn,
} from "./google.ts";

/* ══════════════════════════════════════════════════════════════════
   GOOGLE REVIEWS ON THE REVIEWS SCREEN (D22D-5, D22D-9)

   Behind the hotel's own switch (`google_reviews`, Settings -> Modules, off
   until turned on): off, every address here is refused and the rest of
   Reviews is as it was. A test hotel is refused before any of this runs
   (testHotels.ts).

   Three questions, three lists, as the rest of Reviews: who LOOKS (everyone
   who opens Reviews), who MATCHES the hotel to its Google profile (the owner
   and an Admin, as its review link), who REPLIES (the owner, an Admin and the
   GM - the brief's own three).

   What Google sends is passed on and never written down: google.ts says how.
   The record of a reply is who, when and Google's review id.
   ══════════════════════════════════════════════════════════════════ */

export const googleReviews = new Hono<{ Variables: { subject: string } }>();
googleReviews.use("/:code/reviews/google", moduleGate("google_reviews"));
googleReviews.use("/:code/reviews/google/*", moduleGate("google_reviews"));

export const REPLY_ROLES: readonly string[] = ["owner", "admin", "gm"];

export const GOOGLE_REFUSED = {
  match: "Matching this hotel to its Google profile is for the owner or an administrator. Ask one of them.",
  reply: "Replying on Google is for the owner, an administrator or the general manager.",
  notConnected: "Google is not connected yet. It needs the owner's own Google sign-in for the hotels' "
    + "profiles: a client ID, a client secret and a refresh token, in the server's settings.",
  notMatched: "This hotel is not matched to its Google profile yet. The owner or an administrator does that on this screen.",
  notListed: "That profile is not one the connected Google account manages. Choose one from the list.",
  taken: "That Google profile is already matched to another hotel.",
  empty: "Write the reply first.",
  tooLong: `Google takes a reply of ${REPLY_BYTES.toLocaleString("en-IN")} bytes at most. Shorten it.`,
  unknownReview: "That is not a Google review.",
  /* A write nobody answered: it may have gone. */
  unsure: "Google did not answer, so it is not known whether this went. Look at the review again in a few minutes before trying again.",
} as const;

class Refusal extends Error {
  readonly status: 400 | 403 | 404 | 409 | 502 | 503;
  constructor(status: 400 | 403 | 404 | 409 | 502 | 503, reason: string) {
    super(reason);
    this.status = status;
  }
}

type Ctx = Context<{ Variables: { subject: string } }>;

/** One answer for every way these can say no. Thrown, so whatever a session
    had written is undone (MEMORY 243). */
async function answer(c: Ctx, what: string, run: () => Promise<object>) {
  try {
    return c.json(await run());
  } catch (error) {
    if (error instanceof Refusal) return c.json({ ok: false, reason: error.message }, error.status);
    if (error instanceof GoogleError) return c.json({ ok: false, reason: `${what} ${error.said}` }, 502);
    throw error;
  }
}

async function hotelAs(client: Client, c: Ctx, roles: readonly string[], refusal: string) {
  const hotel = await hotelFor(client, c.req.param("code") ?? "");
  if (!hotel) throw new Refusal(404, "No such property.");
  if (!(await hasRoleAt(client, hotel.id, roles))) throw new Refusal(403, refusal);
  return hotel;
}

const profileOf = async (client: Client, hotelId: string) => (await client.query<{
  profile: string; at: string; by: string | null;
}>(
  `select p.profile, app.hotel_clock($1, p.matched_at) as at, s.full_name as by
     from google_review_profiles p left join staff s on s.id = p.matched_by
    where p.hotel_id = $1`, [hotelId])).rows[0] ?? null;

/* ── The list ─────────────────────────────────────────────────────── */

googleReviews.get("/:code/reviews/google", (c) => answer(c, "Google's reviews could not be read.", async () => {
  const page = c.req.query("page") ?? "";
  const at = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelAs(client, c, VIEW_ROLES, REVIEWS_REFUSED.view);
    return {
      hotelId: hotel.id,
      match: await profileOf(client, hotel.id),
      mayMatch: await hasRoleAt(client, hotel.id, LINK_ROLES),
      mayReply: await hasRoleAt(client, hotel.id, REPLY_ROLES),
    };
  });
  const state = {
    connected: connected(),
    matchedAt: at.match?.at ?? null, matchedBy: at.match?.by ?? null, matched: at.match !== null,
    mayMatch: at.mayMatch, mayReply: at.mayReply,
  };
  if (!state.connected) return { ...state, reason: GOOGLE_REFUSED.notConnected, list: null };
  if (!at.match) return { ...state, reason: GOOGLE_REFUSED.notMatched, list: null };

  /* No database connection is held while Google is asked. */
  const list = await listReviews(at.match.profile, page);
  const sent = await withSession(c.get("subject"), async (client) => new Map((await client.query<{
    id: string; by: string | null; at: string;
  }>(
    `select distinct on (r.review_id) r.review_id as id, s.full_name as by, app.hotel_clock($1, r.replied_at) as at
       from google_review_replies r left join staff s on s.id = r.replied_by
      where r.hotel_id = $1 and r.review_id = any($2::text[])
      order by r.review_id, r.replied_at desc`,
    [at.hotelId, list.reviews.map((r) => r.id)])).rows.map((r) => [r.id, r])));
  return {
    ...state, reason: null,
    list: {
      ...list,
      reviews: list.reviews.map((r) => {
        const from = r.reply && sent.get(r.id);
        return { ...r, sentBy: from ? from.by : null, sentAt: from ? from.at : null };
      }),
    },
  };
}));

/* ── Which Google profile is this hotel's ─────────────────────────── */

googleReviews.get("/:code/reviews/google/profiles", (c) => answer(c, "Google's list could not be read.", async () => {
  const match = await withSession(c.get("subject"), async (client) => {
    const hotel = await hotelAs(client, c, LINK_ROLES, GOOGLE_REFUSED.match);
    return profileOf(client, hotel.id);
  });
  if (!connected()) throw new Refusal(503, GOOGLE_REFUSED.notConnected);
  return { profiles: await listProfiles(), matched: match?.profile ?? null };
}));

/** `profile: null` takes the match away: nothing is read or sent after it. */
googleReviews.put("/:code/reviews/google/profile", (c) => answer(c, "Google's list could not be read.", async () => {
  const { profile } = (await c.req.json().catch(() => ({}))) as { profile?: unknown };
  const save = (write: (client: Client, hotelId: string) => Promise<unknown>) =>
    withSession(c.get("subject"), async (client) =>
      write(client, (await hotelAs(client, c, LINK_ROLES, GOOGLE_REFUSED.match)).id));

  /* Who is asking first; then only what Google itself lists. */
  await save(async () => undefined);
  if (profile === null) {
    await save((client, hotelId) => client.query("delete from google_review_profiles where hotel_id = $1", [hotelId]));
    return { ok: true };
  }
  if (!connected()) throw new Refusal(503, GOOGLE_REFUSED.notConnected);
  if (!(await listProfiles()).some((p) => p.profile === profile)) throw new Refusal(400, GOOGLE_REFUSED.notListed);
  try {
    await save((client, hotelId) => client.query(
      `insert into google_review_profiles (hotel_id, profile, matched_by) values ($1, $2, app.current_user_id())
       on conflict (hotel_id) do update
          set profile = excluded.profile, matched_at = now(), matched_by = excluded.matched_by`,
      [hotelId, profile]));
  } catch (error) {
    if ((error as { constraint?: string }).constraint === "google_review_profiles_one_hotel") {
      throw new Refusal(409, GOOGLE_REFUSED.taken);
    }
    throw error;
  }
  return { ok: true };
}));

/* ── Replying: one person, one review, one press ──────────────────── */

async function reply(c: Ctx, text: string | null): Promise<{ ok: true }> {
  const reviewId = c.req.param("reviewId") ?? "";
  const unsure = await withSession(c.get("subject"), async (client, session) => {
    const hotel = await hotelAs(client, c, REPLY_ROLES, GOOGLE_REFUSED.reply);
    if (!REVIEW_ID.test(reviewId)) throw new Refusal(400, GOOGLE_REFUSED.unknownReview);
    if (text !== null) {
      if (!text) throw new Refusal(400, GOOGLE_REFUSED.empty);
      if (Buffer.byteLength(text, "utf8") > REPLY_BYTES) throw new Refusal(400, GOOGLE_REFUSED.tooLong);
    }
    if (!connected()) throw new Refusal(503, GOOGLE_REFUSED.notConnected);
    const match = await profileOf(client, hotel.id);
    if (!match) throw new Refusal(409, GOOGLE_REFUSED.notMatched);
    await signIn();
    /* Written first, so a reply never stands on Google with no name behind
       it here; a refusal from Google throws and takes the row back. A write
       nobody answered may have gone: its row stays, and the person is told. */
    await client.query(
      "insert into google_review_replies (hotel_id, review_id, replied_by) values ($1, $2, $3)",
      [hotel.id, reviewId, session.staffId]);
    try {
      await sendReply(match.profile, reviewId, text);
      return false;
    } catch (error) {
      if (error instanceof GoogleError && (error.status === 0 || error.status >= 500)) return true;
      throw error;
    }
  });
  if (unsure) throw new Refusal(502, GOOGLE_REFUSED.unsure);
  return { ok: true };
}

googleReviews.put("/:code/reviews/google/:reviewId/reply", async (c) => {
  const { text } = (await c.req.json().catch(() => ({}))) as { text?: unknown };
  return answer(c, "The reply was not sent.", () => reply(c, typeof text === "string" ? text.trim() : ""));
});

googleReviews.delete("/:code/reviews/google/:reviewId/reply", (c) =>
  answer(c, "The reply was not deleted.", () => reply(c, null)));
