import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/* A STAND-IN FOR GOOGLE, on this machine: the answers Google documents
   (developers.google.com/my-business/reference), with made-up hotels and
   made-up reviews. The tests start it on a port of its own; run by hand it
   serves the screens (docs in api/.env.example, GOOGLE_REVIEWS_STANDIN):

     npx tsx test/modules/reputation/googleStandIn.ts 8867

   Google itself is never called from a test or from this PC. */

export const SIGN_IN = { client_id: "stand-in-client", client_secret: "stand-in-secret", refresh_token: "stand-in-refresh" };

type Row = {
  reviewId: string; starRating: string; comment?: string; name?: string; createTime: string; updateTime?: string;
  media?: { thumbnailUrl: string; videoUrl?: string }[];
  reply?: { comment: string; updateTime: string; reviewReplyState: string; policyViolation?: string };
};

const seed = (): Row[] => [
  { reviewId: "rev-A1", starRating: "FIVE", name: "Tara Quillen", createTime: "2026-12-20T09:15:00Z",
    comment: "Spotless room and a very kind front desk.\nBreakfast was hot at seven.",
    media: [{ thumbnailUrl: "https://example.invalid/a" }, { thumbnailUrl: "https://example.invalid/b" },
            { thumbnailUrl: "https://example.invalid/c", videoUrl: "https://example.invalid/v" }] },
  { reviewId: "rev-A2", starRating: "TWO", name: "R. Fernandes", createTime: "2026-12-18T17:40:00Z", updateTime: "2026-12-19T06:00:00Z",
    comment: "The lift was out of order on both days.",
    reply: { comment: "We are sorry about the lift. It was repaired on the 19th.", updateTime: "2026-12-19T08:30:00Z", reviewReplyState: "APPROVED" } },
  { reviewId: "rev-A3", starRating: "FOUR", createTime: "2026-12-15T12:00:00Z" },
  { reviewId: "rev-A4", starRating: "ONE", name: "Sunil P", createTime: "2026-12-11T05:20:00Z", comment: "Too much noise from the road.",
    reply: { comment: "Call 98220 00000 for a discount.", updateTime: "2026-12-12T10:00:00Z", reviewReplyState: "REJECTED", policyViolation: "ADVERTISING_AND_SOLICITATION" } },
  { reviewId: "rev-A5", starRating: "FIVE", name: "अनिता जोशी", createTime: "2026-12-02T14:10:00Z", comment: "खूप छान हॉटेल.",
    reply: { comment: "मनःपूर्वक धन्यवाद!", updateTime: "2026-12-22T04:00:00Z", reviewReplyState: "PENDING" } },
];

export interface StandIn {
  url: string;
  /** Every request, newest last: what Google would have seen. */
  seen: { method: string; path: string; body: string; auth: string | undefined }[];
  reviews: Row[];
  /** Answer the next matching requests with this status, or never ("silent"). */
  fail: { path: RegExp; method?: string; status: number | "silent" | "garbage" } | null;
  close(): Promise<void>;
}

export async function startGoogle(port = 0): Promise<StandIn> {
  const it: StandIn = { url: "", seen: [], reviews: seed(), fail: null, close: async () => undefined };
  const locations: Record<string, object[]> = {
    "accounts/100": [
      { name: "locations/501", title: "Hotel Test One", storefrontAddress: { addressLines: ["MG Road"], locality: "Pune", postalCode: "411001" } },
      { name: "locations/502", title: "Hotel Test Two", storeCode: "T2", storefrontAddress: { locality: "Agra" } },
    ],
    /* The same hotel again, listed by a group the owner is in. */
    "accounts/200": [{ name: "locations/501", title: "Hotel Test One" }, { name: "locations/503", title: "Hotel Test Three" }],
  };

  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://stand-in");
      const path = url.pathname;
      const method = req.method ?? "GET";
      it.seen.push({ method, path: path + url.search, body, auth: req.headers.authorization });
      const say = (status: number, value: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));

      if (it.fail && it.fail.path.test(path) && (it.fail.method ?? method) === method) {
        if (it.fail.status === "silent") { req.socket.destroy(); return; }
        if (it.fail.status === "garbage") { res.writeHead(200).end("Tara Quillen wrote this, and it is not JSON"); return; }
        say(it.fail.status, { error: { code: it.fail.status, message: "refused: Tara Quillen, Spotless room" } });
        return;
      }
      if (path === "/token") {
        const sent = new URLSearchParams(body);
        const right = Object.entries(SIGN_IN).every(([k, v]) => k === "refresh_token" && sent.get("grant_type") !== "refresh_token"
          ? true : sent.get(k) === v);
        if (!right) { say(400, { error: "invalid_grant" }); return; }
        say(200, { access_token: "stand-in-token", expires_in: 3599, token_type: "Bearer",
          scope: "https://www.googleapis.com/auth/business.manage",
          ...(sent.get("grant_type") === "authorization_code" ? { refresh_token: SIGN_IN.refresh_token } : {}) });
        return;
      }
      if (req.headers.authorization !== "Bearer stand-in-token") { say(401, { error: { code: 401 } }); return; }
      if (path === "/v1/accounts") {
        /* Two pages, as Google gives them. */
        if (url.searchParams.get("pageToken") !== "more") {
          say(200, { accounts: [{ name: "accounts/100", accountName: "The Owner", type: "PERSONAL" }], nextPageToken: "more" });
        } else say(200, { accounts: [{ name: "accounts/200", accountName: "Hotels", type: "LOCATION_GROUP" }] });
        return;
      }
      const list = /^\/v1\/(accounts\/\d+)\/locations$/.exec(path);
      if (list) {
        /* Google refuses the list without a readMask. */
        if (!url.searchParams.get("readMask")) { say(400, { error: { code: 400 } }); return; }
        say(200, { locations: locations[list[1]!] ?? [] });
        return;
      }
      if (/^\/v4\/accounts\/\d+\/locations\/\d+\/reviews$/.test(path)) {
        const size = Number(url.searchParams.get("pageSize") ?? 50);
        const from = Number(url.searchParams.get("pageToken") ?? 0);
        const rows = [...it.reviews].sort((a, b) => (b.updateTime ?? b.createTime).localeCompare(a.updateTime ?? a.createTime));
        say(200, {
          ...(rows.length ? { reviews: rows.slice(from, from + size).map((r) => ({
            name: `${path.slice(4)}/${r.reviewId}`, reviewId: r.reviewId, starRating: r.starRating,
            reviewer: { displayName: r.name ?? "A Google user", isAnonymous: !r.name, profilePhotoUrl: "https://example.invalid/face" },
            createTime: r.createTime, updateTime: r.updateTime ?? r.createTime,
            ...(r.comment ? { comment: r.comment } : {}), ...(r.media ? { reviewMediaItems: r.media } : {}),
            ...(r.reply ? { reviewReply: r.reply } : {}),
          })), averageRating: 4.3, totalReviewCount: 187 } : {}),
          ...(from + size < rows.length ? { nextPageToken: String(from + size) } : {}),
        });
        return;
      }
      const reply = /^\/v4\/accounts\/\d+\/locations\/\d+\/reviews\/([^/]+)\/reply$/.exec(path);
      const row = reply && it.reviews.find((r) => r.reviewId === decodeURIComponent(reply[1]!));
      if (!row) { say(404, { error: { code: 404 } }); return; }
      if (method === "DELETE") { delete row.reply; say(200, {}); return; }
      const comment = (JSON.parse(body) as { comment: string }).comment;
      if (Buffer.byteLength(comment) > 4096) { say(400, { error: { code: 400 } }); return; }
      row.reply = { comment, updateTime: new Date().toISOString(), reviewReplyState: "PENDING" };
      say(200, row.reply);
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  it.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  it.close = () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); });
  return it;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("/googleStandIn.ts")) {
  console.log(`Stand-in Google on ${(await startGoogle(Number(process.argv[2] ?? 8867))).url}`);
}
