/* ══════════════════════════════════════════════════════════════════
   THE OTA READER'S MANNERS (the owner's D7-5; the master's hard limits)

   Everything that decides whether a page may be read, and how, lives in
   this one file, so each limit is one place and one test (polite.test.mjs):

     robots.txt      each site's own rules, read first; a page it does not
                     allow is never asked for ("not allowed by the site").
                     A robots.txt that cannot be read (5xx, 429, no answer)
                     means nothing is allowed today (RFC 9309 2.3.1.4).
     one name        NAME below, plain and honest; no browser's identity.
     slowly          one page every GAP_MS per site at the least (longer if
                     the site's Crawl-delay says so), and DAILY_CAP pages a
                     site a day, counted with what the PMS says was read
                     earlier today, so a restart does not reset it.
     blocked         a refusal (401, 403, 429, 503) or a challenge page
                     stops that site for the rest of the day. It is never
                     solved, waited out or gone round.
     nothing else    no sign-in, no cookies (none is ever sent or kept), no
                     proxy (the reader refuses to start with one set), no
                     packages at all: Node's own fetch.
   ══════════════════════════════════════════════════════════════════ */

/** The reader's one name, in every request and in robots.txt matching. */
export const PRODUCT = "FidatoRateReader";
export const NAME = `${PRODUCT}/1.0 (a hotel's own check of public room prices; obeys robots.txt)`;
/** The least time between two pages of one site. */
export const GAP_MS = 10_000;
/** Pages a site a day, robots.txt not counted. */
export const DAILY_CAP = 40;

const PROXY_SETTINGS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NODE_USE_ENV_PROXY"];

/** Refuses to run through a proxy: the reader reads from where it is. */
export function refuseProxies(env = process.env) {
  const set = PROXY_SETTINGS.filter((k) => env[k] || env[k.toLowerCase()]);
  if (set.length) throw new Error(`The rate reader does not run through a proxy; ${set.join(", ")} is set.`);
}

/* ── robots.txt ──────────────────────────────────────────────────── */

/** The rules that apply to us: our own group if the site names us, else `*`. */
export function parseRobots(text, product = PRODUCT) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const at = line.indexOf(":");
    if (at < 0) continue;
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === "user-agent") {
      if (!lastWasAgent) { current = { agents: [], rules: [], delay: 0 }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === "allow" || field === "disallow") {
      if (value) current.rules.push({ allow: field === "allow", path: value });
    } else if (field === "crawl-delay") {
      const s = Number(value);
      if (s > 0) current.delay = Math.max(current.delay, s * 1000);
    }
  }
  const me = product.toLowerCase();
  const ours = groups.filter((g) => g.agents.some((a) => a !== "*" && me.includes(a)));
  const chosen = ours.length ? ours : groups.filter((g) => g.agents.includes("*"));
  return {
    rules: chosen.flatMap((g) => g.rules),
    delay: Math.max(0, ...chosen.map((g) => g.delay)),
  };
}

const patternMatches = (pattern, path) => {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
};

/** Whether a path (with its query) may be read: the longest matching rule
    wins, and an Allow wins a tie. No rule matching: allowed. */
export function allowed(robots, pathAndQuery) {
  let best = null;
  for (const r of robots.rules) {
    if (!patternMatches(r.path, pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

export const NOTHING_ALLOWED = { rules: [{ allow: false, path: "/" }], delay: 0 };

/* ── A challenge page ────────────────────────────────────────────── */

/* Booking.com answered the one build-time read (7 December) with 202 and an
   AWS WAF page ("awsWafCookieDomainList", ".../challenge.js"): a challenge,
   whatever its status says. */
const CHALLENGE = /captcha|are you a (?:robot|human)|unusual traffic|access denied|pardon our interruption|verify you are human|challenge-platform|cf-chl|awswaf|\/challenge\.js|px-block|perimeterx|request unsuccessful|bot detection/i;
const REFUSED = new Set([401, 403, 429, 503]);

/** A refusal or a challenge: the site does not want this reader today. */
export const isBlocked = (status, body) => REFUSED.has(status) || CHALLENGE.test(body ?? "");

/* ── One site ────────────────────────────────────────────────────── */

/**
 * One site, read politely. `read(url)` answers one of:
 *   { status: "page", html }   the page, to hand to the site's reader
 *   { status: "not_allowed" }  robots.txt says no: nothing was asked for
 *   { status: "blocked" }      refused or challenged now, or earlier today
 *   { status: "cap" }          today's pages are used up: nothing asked
 *   { status: "unreadable" }   the page answered something else (a 404, a
 *                              redirect to elsewhere, no answer)
 */
export function site(origin, { readToday = 0, blockedToday = false, fetchImpl = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  let robots = null;
  let pages = readToday;
  let blocked = blockedToday;
  let last = 0;

  const get = (url) => fetchImpl(url, {
    headers: { "user-agent": NAME, accept: "text/html,application/xhtml+xml" },
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });

  const wait = async () => {
    const gap = Math.max(GAP_MS, robots?.delay ?? 0);
    const due = last + gap - now();
    if (last && due > 0) await sleep(due);
    last = now();
  };

  async function rules() {
    if (robots) return robots;
    try {
      const res = await get(new URL("/robots.txt", origin));
      if (res.ok) robots = parseRobots(await res.text());
      else if (res.status >= 400 && res.status < 500 && res.status !== 429) robots = { rules: [], delay: 0 };
      else robots = NOTHING_ALLOWED;
    } catch {
      robots = NOTHING_ALLOWED;
    }
    last = now();
    return robots;
  }

  return {
    get blocked() { return blocked; },
    get pages() { return pages; },
    async read(url) {
      if (blocked) return { status: "blocked" };
      let at = new URL(url);
      for (let hop = 0; hop < 3; hop += 1) {
        if (at.origin !== new URL(origin).origin) return { status: "unreadable" };
        if (!allowed(await rules(), at.pathname + at.search)) return { status: "not_allowed" };
        if (pages >= DAILY_CAP) return { status: "cap" };
        await wait();
        pages += 1;
        let res;
        try { res = await get(at); } catch { return { status: "unreadable" }; }
        if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
          at = new URL(res.headers.get("location"), at);
          continue;
        }
        const body = await res.text().catch(() => "");
        if (isBlocked(res.status, body)) { blocked = true; return { status: "blocked" }; }
        return res.ok ? { status: "page", html: body } : { status: "unreadable" };
      }
      return { status: "unreadable" };
    },
  };
}
