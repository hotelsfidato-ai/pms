// @vitest-environment node
// The OTA reader's hard limits (D7-5), run by the web's vitest like the
// printer's tests. NOTHING HERE REACHES A SITE: every fetch is a stand-in.
import { readFileSync, readdirSync } from "node:fs";
import { DAILY_CAP, GAP_MS, NAME, allowed, isBlocked, parseRobots, refuseProxies, site } from "./polite.mjs";
import { READERS, datedPage, schemaRupees } from "./readers.mjs";
import { readHotel } from "./run.mjs";

const ORIGIN = "https://www.booking.com";
const PAGE = `${ORIGIN}/hotel/in/rival.html?checkin=2026-12-14`;

/** A stand-in site: robots.txt, then pages, each answered by `page(url)`. */
function fakeSite({ robots = "User-agent: *\nDisallow: /account\n", robotsStatus = 200, page } = {}) {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push({ url: String(url), headers: init?.headers ?? {} });
    if (new URL(url).pathname === "/robots.txt") return new Response(robots, { status: robotsStatus });
    return page ? page(String(url)) : new Response("<html></html>", { status: 200 });
  };
  const slept = [];
  let clock = 1_000_000;
  return {
    asked, slept,
    opts: { fetchImpl, sleep: async (ms) => { slept.push(ms); clock += ms; }, now: () => clock },
  };
}

describe("robots.txt is obeyed", () => {
  it("a page it disallows is never asked for", async () => {
    const f = fakeSite({ robots: "User-agent: *\nDisallow: /hotel/\n" });
    const s = site(ORIGIN, f.opts);
    expect(await s.read(PAGE)).toEqual({ status: "not_allowed" });
    expect(f.asked.map((a) => new URL(a.url).pathname)).toEqual(["/robots.txt"]);
  });

  it("a robots.txt that cannot be read allows nothing", async () => {
    const f = fakeSite({ robots: "oops", robotsStatus: 503 });
    expect(await site(ORIGIN, f.opts).read(PAGE)).toEqual({ status: "not_allowed" });
    expect(f.asked).toHaveLength(1);
  });

  it("reads the rules as the sites write them", () => {
    const mmt = parseRobots("User-agent: *\nDisallow: /hotels/hotel-details*\nDisallow: /*?*checkin\n");
    expect(allowed(mmt, "/hotels/hotel-details/?hotelId=1")).toBe(false);
    expect(allowed(mmt, "/hotels/x-hotel-details-pune.html")).toBe(true);
    const exp = parseRobots("user-agent: *\ndisallow: /*Hotel-Information?\n");
    expect(allowed(exp, "/Pune-Hotels-X.h1.Hotel-Information")).toBe(true);
    expect(allowed(exp, "/Pune-Hotels-X.h1.Hotel-Information?chkin=2026-12-14")).toBe(false);
    /* The longest rule wins; an Allow wins a tie; `$` ends a pattern. */
    const r = parseRobots("User-agent: *\nDisallow: /a\nAllow: /a/b\nDisallow: /*.pdf$\n");
    expect(allowed(r, "/a/b/c")).toBe(true);
    expect(allowed(r, "/a/c")).toBe(false);
    expect(allowed(r, "/x.pdf")).toBe(false);
    expect(allowed(r, "/x.pdf?y")).toBe(true);
  });

  it("a group naming this reader is the one that counts", () => {
    const r = parseRobots("User-agent: *\nAllow: /\n\nUser-agent: FidatoRateReader\nDisallow: /\n");
    expect(allowed(r, "/hotel/in/x.html")).toBe(false);
  });
});

describe("slowly, and a few pages a day", () => {
  it("waits at least GAP_MS between two pages of one site, longer if Crawl-delay says so", async () => {
    const f = fakeSite();
    const s = site(ORIGIN, f.opts);
    await s.read(PAGE); await s.read(PAGE);
    expect(f.slept.every((ms) => ms >= GAP_MS - 1)).toBe(true);
    expect(f.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(GAP_MS * 2 - 2);

    const g = fakeSite({ robots: "User-agent: *\nCrawl-delay: 30\n" });
    const t = site(ORIGIN, g.opts);
    await t.read(PAGE); await t.read(PAGE);
    expect(Math.max(...g.slept)).toBe(30_000);
  });

  it("stops at the daily cap, counting what was read earlier today", async () => {
    const f = fakeSite();
    const s = site(ORIGIN, { ...f.opts, readToday: DAILY_CAP - 1 });
    expect((await s.read(PAGE)).status).toBe("page");
    expect(await s.read(PAGE)).toEqual({ status: "cap" });
    expect(f.asked.filter((a) => !a.url.endsWith("/robots.txt"))).toHaveLength(1);
  });
});

describe("blocked: stop that site for the day", () => {
  it("a refusal stops the site, and nothing more is asked of it", async () => {
    const f = fakeSite({ page: () => new Response("no", { status: 403 }) });
    const s = site(ORIGIN, f.opts);
    expect(await s.read(PAGE)).toEqual({ status: "blocked" });
    expect(await s.read(PAGE)).toEqual({ status: "blocked" });
    expect(f.asked.filter((a) => !a.url.endsWith("/robots.txt"))).toHaveLength(1);
  });

  it("a challenge page is a block, whatever its status (Booking.com's, 7 December)", async () => {
    const waf = `<script>window.awsWafCookieDomainList = ['booking.com'];</script>
      <script src="https://www.booking.com/__challenge_x/challenge.js"></script>`;
    expect(isBlocked(202, waf)).toBe(true);
    expect(isBlocked(200, "<h1>Please verify you are human</h1>")).toBe(true);
    expect(isBlocked(200, "<html>Rooms from ₹3,200</html>")).toBe(false);
    const f = fakeSite({ page: () => new Response(waf, { status: 202 }) });
    expect(await site(ORIGIN, f.opts).read(PAGE)).toEqual({ status: "blocked" });
  });

  it("a block the PMS saw earlier today holds: nothing is asked", async () => {
    const f = fakeSite();
    expect(await site(ORIGIN, { ...f.opts, blockedToday: true }).read(PAGE)).toEqual({ status: "blocked" });
    expect(f.asked).toHaveLength(0);
  });

  it("the rest of the nights are written down as blocked, not read", async () => {
    const f = fakeSite({ page: () => new Response("Access Denied", { status: 200 }) });
    const lines = await readHotel({
      nights: ["2026-12-14", "2026-12-15", "2026-12-16"],
      rivals: [{ id: "r1", name: "Rival", links: { booking: `${ORIGIN}/hotel/in/rival.html` } }],
      sites: {},
    }, f.opts);
    expect(lines.map((l) => l.status)).toEqual(["blocked", "blocked", "blocked"]);
    expect(f.asked.filter((a) => !a.url.endsWith("/robots.txt"))).toHaveLength(1);
  });
});

describe("one honest name, nothing else carried", () => {
  it("every request says NAME, and none sends a cookie", async () => {
    const f = fakeSite({ page: () => new Response("<p>x</p>", { headers: { "set-cookie": "a=b" } }) });
    const s = site(ORIGIN, f.opts);
    await s.read(PAGE); await s.read(PAGE);
    for (const a of f.asked) {
      expect(a.headers["user-agent"]).toBe(NAME);
      expect(Object.keys(a.headers).map((k) => k.toLowerCase())).not.toContain("cookie");
    }
    expect(NAME).not.toMatch(/mozilla|chrome|safari|gecko/i);
  });

  it("refuses to run through a proxy", () => {
    expect(() => refuseProxies({ HTTPS_PROXY: "http://p:8080" })).toThrow(/proxy/);
    expect(() => refuseProxies({ https_proxy: "http://p:8080" })).toThrow(/proxy/);
    expect(() => refuseProxies({})).not.toThrow();
  });

  it("uses no package at all: only Node's own modules and its own files", () => {
    const dir = new URL(".", import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))) {
      const text = readFileSync(new URL(file, dir), "utf8");
      for (const m of text.matchAll(/(?:^|\n)\s*import[^"']*["']([^"']+)["']|import\(\s*["']([^"']+)["']/g)) {
        const spec = m[1] ?? m[2];
        expect(spec.startsWith("node:") || spec.startsWith("./"), `${file} imports ${spec}`).toBe(true);
      }
    }
  });
});

describe("a reader says 'could not read' rather than guess", () => {
  it("an unknown page shape is no price, for every site", () => {
    const html = "<html><body><div class='price'>₹ 4,500</div><script>var p = 4500;</script></body></html>";
    for (const reader of Object.values(READERS)) expect(reader.price(html)).toBeNull();
  });

  it("a price the page states in rupees is read; in another currency it is not", () => {
    const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
    expect(schemaRupees(ld({ "@type": "Hotel", offers: { "@type": "Offer", price: "4,500", priceCurrency: "INR" } }))).toBe(4500);
    expect(schemaRupees(ld({ "@type": "Hotel", offers: { price: 55, priceCurrency: "USD" } }))).toBeNull();
    expect(READERS.booking.price('<td data-hotel-rounded-price="6200"></td><td data-hotel-rounded-price="5100"></td>')).toBe(5100);
  });

  it("a page shape it does not know becomes an 'unreadable' line", async () => {
    const f = fakeSite({ robots: "", page: () => new Response("<div id='app'></div>") });
    const lines = await readHotel({
      nights: ["2026-12-14"],
      rivals: [{ id: "r1", name: "Rival", links: { agoda: "https://www.agoda.com/rival/hotel/pune-in.html" } }],
    }, f.opts);
    expect(lines).toEqual([{ rivalId: "r1", stayDate: "2026-12-14", ota: "agoda", status: "unreadable" }]);
  });

  it("a link that is not the site's own is never read", async () => {
    expect(datedPage("booking", "https://evil.example/hotel/in/x.html", "2026-12-14", "2026-12-15")).toBeNull();
    expect(datedPage("booking", "http://www.booking.com/hotel/in/x.html", "2026-12-14", "2026-12-15")).toBeNull();
    expect(datedPage("booking", "https://www.booking.com/hotel/in/x.html", "2026-12-14", "2026-12-15"))
      .toContain("checkin=2026-12-14");
    const f = fakeSite();
    const lines = await readHotel({
      nights: ["2026-12-14"],
      rivals: [{ id: "r1", name: "Rival", links: { booking: "https://evil.example/x" } }],
    }, f.opts);
    expect(lines[0].status).toBe("unreadable");
    expect(f.asked).toHaveLength(0);
  });

  it("a redirect to another site is not followed", async () => {
    const f = fakeSite({ page: () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } }) });
    expect(await site(ORIGIN, f.opts).read(PAGE)).toEqual({ status: "unreadable" });
    expect(f.asked.filter((a) => a.url.includes("elsewhere"))).toHaveLength(0);
  });
});
