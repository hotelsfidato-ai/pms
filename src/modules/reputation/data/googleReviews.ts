import { api } from "@/lib/api";
import { call, type Result } from "./reputation";

/* ══════════════════════════════════════════════════════════════════
   GOOGLE REVIEWS - the seam (D22D-9)

   What Google sends, as it sends it. NOTHING HERE IS KEPT: Google's rules.
   The query's key ("google-reviews") is not in App.tsx's PERSISTED list, so
   no review is written to this computer's disk; and a reply is a write
   lib/offline.ts does not name, so it is REFUSED without a connection, never
   held and sent later on its own (googleReviews.test.tsx holds both).
   ══════════════════════════════════════════════════════════════════ */

export interface GoogleReview {
  id: string;
  stars: number | null;
  name: string | null;
  writtenAt: string | null;
  changedAt: string | null;
  text: string | null;
  photos: number;
  videos: number;
  reply: {
    text: string | null;
    at: string | null;
    state: "pending" | "approved" | "rejected" | null;
    violation: string | null;
  } | null;
  /** Who last sent this reply from Fidato, and when; null where it was
      written on Google itself. */
  sentBy: string | null;
  sentAt: string | null;
}

export interface GooglePage {
  connected: boolean;
  matched: boolean;
  matchedAt: string | null;
  matchedBy: string | null;
  mayMatch: boolean;
  mayReply: boolean;
  /** Why there is no list: the server's sentence. */
  reason: string | null;
  /** Google's own average and count; null is not given, never 0. */
  list: { average: number | null; total: number | null; reviews: GoogleReview[]; next: string | null } | null;
}

export interface GoogleProfile { profile: string; title: string | null; address: string | null; storeCode: string | null }

const at = (code: string) => `/api/hotels/${code}/reviews/google`;

export const getGoogleReviews = (code: string, page: string): Promise<GooglePage> =>
  api<GooglePage>(`${at(code)}${page && `?page=${encodeURIComponent(page)}`}`);

export const getGoogleProfiles = (code: string) =>
  api<{ profiles: GoogleProfile[]; matched: string | null }>(`${at(code)}/profiles`);

/** Null takes the match away. */
export const setGoogleProfile = (code: string, profile: string | null): Promise<Result<object>> =>
  call(`${at(code)}/profile`, "PUT", { profile });

/** Null deletes the reply. */
export const replyOnGoogle = (code: string, reviewId: string, text: string | null): Promise<Result<object>> =>
  call(`${at(code)}/${encodeURIComponent(reviewId)}/reply`, text === null ? "DELETE" : "PUT",
    text === null ? undefined : { text });

/** Google's most for a reply, in bytes: the server's REPLY_BYTES. */
export const REPLY_BYTES = 4096;
export const bytesOf = (text: string): number => new TextEncoder().encode(text.trim()).length;
