/* ══════════════════════════════════════════════════════════════════
   GOOGLE, FOR THE REVIEWS OF THE OWNER'S HOTELS (D22D-9)

   The Business Profile API with the owner's own sign-in (scope
   business.manage): the profiles it manages, one profile's reviews, and a
   reply written, changed or deleted. Google's v4.9 Reviews methods -
   developers.google.com/my-business/content/review-data.

   ⚠ GOOGLE'S RULES DECIDE WHAT THIS MAY DO
   (developers.google.com/my-business/content/policies):

     NOTHING IS KEPT. What Google sends stays in this process's memory for
       KEEP_MS and is dropped by a timer, read again or not. Never the
       database, a log or an error: a refusal is named by its status alone,
       and the answer that came with it is thrown away unread.
     NOTHING IS WORKED OUT from a review. The average and the count are
       Google's own; no keywords, moods or comparisons.
     NOTHING IS SENT ON ITS OWN. A reply goes only when a person sends it
       (googleReviews.ts); there is no sweep and no wording here.

   THE THREE SECRETS are the server's settings, read at call time, never in
   the repository, a screen or a log (.env.example; the owner's steps are
   docs/go-live/google-reviews.md).

   OUTSIDE PRODUCTION GOOGLE IS NEVER CALLED: only GOOGLE_REVIEWS_STANDIN, a
   stand-in on this machine, which production refuses to run with.
   ══════════════════════════════════════════════════════════════════ */

/** How long a screen waits for Google. */
const WAIT_MS = 15_000;
/** How long what Google sent is held in memory, at most. */
export const KEEP_MS = 3 * 60_000;
/** Reviews to a page; Google allows 50. */
const PAGE = 25;

/** A refusal, by its status only. 0: nothing came back, or nothing that can
    be read. `signIn`: Google refused the owner's sign-in itself. */
export class GoogleError extends Error {
  /* Longhand: the server strips types and emits nothing (strip-check). */
  readonly status: number;
  readonly signIn: boolean;
  constructor(status: number, signIn = false) {
    super(`Google answered ${status}.`);
    this.name = `Google${status}`;
    this.status = status;
    this.signIn = signIn;
  }

  /** What a person reads. */
  get said(): string {
    if (this.signIn) return "Google refused Fidato's sign-in. The owner has to connect Google again.";
    switch (this.status) {
      case 0: return "Google did not answer.";
      case 401: return "Google refused Fidato's sign-in. Try again; if it stays, the owner has to connect Google again.";
      case 403: return "Google refused. Its access may not be approved yet, or the connected Google account may not manage this profile.";
      case 404: return "Google does not find it any more.";
      case 429: return "Google has had too many requests. Try again in a few minutes.";
      default: return `Google answered with an error (${this.status}).`;
    }
  }
}

interface Settings { clientId: string; clientSecret: string; refreshToken: string; standIn: string | null }

function settings(e: NodeJS.ProcessEnv = process.env): Settings | null {
  const read = (name: string) => e[name]?.trim() || null;
  const standIn = read("GOOGLE_REVIEWS_STANDIN");
  const production = e["NODE_ENV"] === "production";
  if (standIn && production) {
    throw new Error("[config] GOOGLE_REVIEWS_STANDIN is set with NODE_ENV=production. Reviews are read from Google only.");
  }
  if (!standIn && !production) return null;
  const clientId = read("GOOGLE_REVIEWS_CLIENT_ID");
  const clientSecret = read("GOOGLE_REVIEWS_CLIENT_SECRET");
  const refreshToken = read("GOOGLE_REVIEWS_REFRESH_TOKEN");
  return clientId && clientSecret && refreshToken ? { clientId, clientSecret, refreshToken, standIn } : null;
}

export const connected = (e: NodeJS.ProcessEnv = process.env): boolean => settings(e) !== null;

/** One request. Fails as a GoogleError and nothing else, so no word of an
    answer can reach the log (a JSON error quotes the text it could not read). */
async function ask<T>(s: Settings, host: string, path: string, init: RequestInit, signIn = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${s.standIn ?? `https://${host}`}${path}`, { ...init, signal: AbortSignal.timeout(WAIT_MS) });
  } catch {
    throw new GoogleError(0);
  }
  if (!res.ok) {
    void res.body?.cancel().catch(() => undefined);
    /* A token refused with 4xx is the sign-in; a 5xx is Google's own trouble. */
    throw new GoogleError(res.status, signIn && res.status < 500);
  }
  try {
    return await res.json() as T;
  } catch {
    throw new GoogleError(0);
  }
}

/* The hour's token, in memory until a minute before it ends. `of` is the
   sign-in it came from, so a new one in the settings is used at once. */
let token: { value: string; until: number; of: string } | null = null;

/** Signs in if need be. Its failure means nothing was sent. */
export async function signIn(): Promise<string> {
  const s = settings();
  if (!s) throw new GoogleError(0);
  const of = `${s.standIn} ${s.clientId} ${s.refreshToken}`;
  if (token && token.of === of && token.until > Date.now()) return token.value;
  const answer = await ask<{ access_token?: string; expires_in?: number }>(s, "oauth2.googleapis.com", "/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: s.refreshToken, client_id: s.clientId, client_secret: s.clientSecret,
    }),
  }, true);
  if (!answer.access_token) throw new GoogleError(0);
  token = { value: answer.access_token, until: Date.now() + ((answer.expires_in ?? 0) - 60) * 1000, of };
  return token.value;
}

async function call<T>(host: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const value = await signIn();
  try {
    return await ask<T>(settings()!, host, path, {
      method,
      headers: { authorization: `Bearer ${value}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error instanceof GoogleError && error.status === 401) token = null;
    throw error;
  }
}

/* ── Held a few minutes, and dropped ─────────────────────────────── */

const held = new Map<string, unknown>();

async function heldOr<T>(key: string, read: () => Promise<T>): Promise<T> {
  if (held.has(key)) return held.get(key) as T;
  const value = await read();
  held.set(key, value);
  setTimeout(() => { if (held.get(key) === value) held.delete(key); }, KEEP_MS).unref();
  return value;
}

/** Everything held about one profile, or everything. */
export function forget(profile = ""): void {
  for (const key of held.keys()) if (key.startsWith(profile)) held.delete(key);
}

/* ── The profiles the sign-in manages ────────────────────────────── */

export interface Profile { profile: string; title: string | null; address: string | null; storeCode: string | null }

interface GoogleLocation {
  name: string; title?: string; storeCode?: string;
  storefrontAddress?: { addressLines?: string[]; locality?: string; postalCode?: string };
}

async function everyPage<T>(host: string, path: string, of: string): Promise<T[]> {
  const all: T[] = [];
  let next = "";
  do {
    const page = await call<Record<string, unknown>>(host, `${path}${next && `&pageToken=${encodeURIComponent(next)}`}`);
    all.push(...((page[of] ?? []) as T[]));
    next = (page["nextPageToken"] as string | undefined) ?? "";
  } while (next);
  return all;
}

export const listProfiles = (): Promise<Profile[]> => heldOr("profiles", async () => {
  const accounts = await everyPage<{ name: string }>(
    "mybusinessaccountmanagement.googleapis.com", "/v1/accounts?pageSize=20", "accounts");
  /* A profile can be listed under two accounts (a person's and a group's):
     once, as the first account names it. */
  const byLocation = new Map<string, Profile>();
  for (const account of accounts) {
    const locations = await everyPage<GoogleLocation>("mybusinessbusinessinformation.googleapis.com",
      `/v1/${account.name}/locations?readMask=name,title,storeCode,storefrontAddress&pageSize=100`, "locations");
    for (const l of locations) {
      if (byLocation.has(l.name)) continue;
      const a = l.storefrontAddress;
      byLocation.set(l.name, {
        profile: `${account.name}/${l.name}`,
        title: l.title ?? null,
        address: [...(a?.addressLines ?? []), a?.locality, a?.postalCode].filter(Boolean).join(", ") || null,
        storeCode: l.storeCode ?? null,
      });
    }
  }
  return [...byLocation.values()];
});

/* ── One profile's reviews, as Google sends them ─────────────────── */

export interface Review {
  id: string;
  stars: number | null;
  /** As Google names the reviewer; null where it names nobody. */
  name: string | null;
  writtenAt: string | null;
  /** Null where it was not changed after it was written. */
  changedAt: string | null;
  text: string | null;
  photos: number;
  videos: number;
  reply: {
    text: string | null;
    at: string | null;
    state: "pending" | "approved" | "rejected" | null;
    /** Google's own word for why it was rejected. */
    violation: string | null;
  } | null;
}

export interface ReviewPage {
  /** Google's own average and count, never worked out here. */
  average: number | null;
  total: number | null;
  reviews: Review[];
  next: string | null;
}

interface GoogleReview {
  reviewId: string; starRating?: string; comment?: string; createTime?: string; updateTime?: string;
  reviewer?: { displayName?: string };
  reviewMediaItems?: { videoUrl?: string }[];
  reviewReply?: { comment?: string; updateTime?: string; reviewReplyState?: string; policyViolation?: string };
}

const STARS: Readonly<Record<string, number>> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
const STATES = { PENDING: "pending", APPROVED: "approved", REJECTED: "rejected" } as const;

function asRead(r: GoogleReview): Review {
  const media = r.reviewMediaItems ?? [];
  const videos = media.filter((m) => m.videoUrl).length;
  const reply = r.reviewReply;
  return {
    id: r.reviewId,
    stars: STARS[r.starRating ?? ""] ?? null,
    name: r.reviewer?.displayName ?? null,
    writtenAt: r.createTime ?? null,
    changedAt: r.updateTime && r.updateTime !== r.createTime ? r.updateTime : null,
    text: r.comment ?? null,
    photos: media.length - videos,
    videos,
    reply: reply ? {
      text: reply.comment ?? null,
      at: reply.updateTime ?? null,
      state: STATES[reply.reviewReplyState as keyof typeof STATES] ?? null,
      violation: reply.policyViolation ?? null,
    } : null,
  };
}

/** Newest first: Google's own order, by when a review was last changed. */
export const listReviews = (profile: string, page = ""): Promise<ReviewPage> =>
  heldOr(`${profile} ${page}`, async () => {
    const answer = await call<{
      reviews?: GoogleReview[]; averageRating?: number; totalReviewCount?: number; nextPageToken?: string;
    }>("mybusiness.googleapis.com",
      `/v4/${profile}/reviews?pageSize=${PAGE}&orderBy=${encodeURIComponent("updateTime desc")}`
      + (page && `&pageToken=${encodeURIComponent(page)}`));
    return {
      average: answer.averageRating ?? null,
      total: answer.totalReviewCount ?? null,
      reviews: (answer.reviews ?? []).map(asRead),
      next: answer.nextPageToken ?? null,
    };
  });

/** Google's most for a reply, in BYTES: Hindi and Marathi take three to a letter. */
export const REPLY_BYTES = 4096;
/** A review's id as it may go into an address. */
export const REVIEW_ID = /^[A-Za-z0-9_=+-]{1,300}$/;

/** Writes the reply, or changes the one there is; null deletes it. */
export async function sendReply(profile: string, reviewId: string, text: string | null): Promise<void> {
  try {
    await call("mybusiness.googleapis.com", `/v4/${profile}/reviews/${encodeURIComponent(reviewId)}/reply`,
      text === null ? "DELETE" : "PUT", text === null ? undefined : { comment: text });
  } finally {
    forget(profile);
  }
}
