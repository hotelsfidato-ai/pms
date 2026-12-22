/* CONNECT GOOGLE REVIEWS, ONCE (D22D-9) - the owner runs this on their own PC:

     node api/scripts/google-reviews-connect.mjs

   It asks for the client ID and secret of the owner's Google project, prints
   Google's own sign-in address, and after "Allow" puts the refresh token on
   the CLIPBOARD, to be pasted into the server's settings. Nothing is written
   to a file and the token is never printed (add --show where there is no
   Windows clipboard). The steps: docs/go-live/google-reviews.md.

   Google's sign-in for a desktop app, with a one-time address on this PC:
   developers.google.com/identity/protocols/oauth2/native-app */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline/promises";

const SCOPE = "https://www.googleapis.com/auth/business.manage";
/* The tests' stand-in for Google (googleStandIn.ts), never set by the owner. */
const TOKEN = `${process.env.GOOGLE_REVIEWS_STANDIN ?? "https://oauth2.googleapis.com"}/token`;

const ask = createInterface({ input: process.stdin, output: process.stdout });
const clientId = (await ask.question("Client ID: ")).trim();
const clientSecret = (await ask.question("Client secret: ")).trim();
ask.close();
/* The secret typed above goes off the screen. */
if (process.stdout.isTTY) console.clear();
if (!clientId || !clientSecret) { console.error("Both are needed. Nothing was done."); process.exit(1); }

const verifier = randomBytes(48).toString("base64url");
const state = randomBytes(24).toString("base64url");

const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const redirect = `http://127.0.0.1:${server.address().port}`;

console.log("\nOpen this address in your browser, choose the Google account that manages the hotels' profiles, and allow it:\n");
console.log(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId, redirect_uri: redirect, response_type: "code", scope: SCOPE,
  access_type: "offline", prompt: "consent", state,
  code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
})}\n`);

const code = await new Promise((done) => {
  server.on("request", (req, res) => {
    const q = new URL(req.url, redirect).searchParams;
    /* Only the answer to this run's own question. */
    if (q.get("state") !== state) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": "text/plain" }).end("Done. Close this page and go back to the window you started from.");
    done(q.get("code"));
  });
});
server.close();
server.closeAllConnections();

const fail = (why) => { console.error(`${why} Nothing was saved. Run this again.`); process.exit(1); };
if (!code) fail("Google did not give access.");

const res = await fetch(TOKEN, {
  method: "POST",
  body: new URLSearchParams({
    grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect,
    client_id: clientId, client_secret: clientSecret,
  }),
}).catch(() => null);
if (!res) fail("Google could not be reached.");
if (!res.ok) fail(`Google refused (${res.status}). Check the client ID and the client secret.`);
const answer = await res.json();
if (!String(answer.scope ?? "").split(" ").includes(SCOPE)) fail("Google gave access without the Business Profile permission.");
if (!answer.refresh_token) fail("Google sent no refresh token.");

if (process.argv.includes("--show")) console.log(`\n${answer.refresh_token}\n`);
else if (spawnSync("clip", { input: answer.refresh_token }).status !== 0) fail("The clipboard could not be used. Add --show to print it instead.");
else console.log("The refresh token is on the clipboard. Paste it into the server's settings as GOOGLE_REVIEWS_REFRESH_TOKEN now, then copy something else.");
