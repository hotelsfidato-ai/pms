/* ══════════════════════════════════════════════════════════════════
   THE OTA READER (the owner's D7-5): competitors' public prices, read
   slowly from the OTAs' own pages, sent to the PMS.

   Its own small process. Nothing starts it: the owner runs it, or not.

     PMS_URL=https://api.example  OTA_READER_KEY=...  HOTELS=5EL \
       node services/ota-rates/run.mjs

   For each hotel in HOTELS it asks the PMS's one door (/api/ota-reader/:code)
   what to read - the chosen rivals' OTA links, the nights, and how many
   pages each site has had today - reads them by the rules in polite.mjs,
   and posts back one line per rival, night and site: the price, or "could
   not read", "blocked", "not allowed by the site". A page it may not read
   is never asked for, and a price it cannot read is never guessed.

   No packages: Node's own fetch (Node 22 or later). The key is read from
   the environment and never printed.
   ══════════════════════════════════════════════════════════════════ */
import { pathToFileURL } from "node:url";
import { refuseProxies, site } from "./polite.mjs";
import { READERS, datedPage } from "./readers.mjs";

/**
 * Reads one hotel's work (the door's GET) and answers the lines to post.
 * `opts` are polite.site()'s (fetchImpl, sleep, now), for the tests.
 */
export async function readHotel(work, opts = {}) {
  const results = [];
  const gates = new Map();
  const gateFor = (ota, link) => {
    const origin = new URL(link).origin;
    if (!gates.has(origin)) {
      const today = work.sites?.[ota] ?? {};
      gates.set(origin, site(origin, { ...opts, readToday: today.readToday ?? 0, blockedToday: !!today.blockedToday }));
    }
    return gates.get(origin);
  };

  for (const rival of work.rivals ?? []) {
    for (const [ota, link] of Object.entries(rival.links ?? {})) {
      if (!READERS[ota]) continue;
      for (const night of work.nights ?? []) {
        const line = { rivalId: rival.id, stayDate: night, ota };
        const url = datedPage(ota, link, night, nextDay(night));
        if (!url) { results.push({ ...line, status: "unreadable" }); continue; }
        const got = await gateFor(ota, link).read(url);
        if (got.status === "cap") break;
        if (got.status !== "page") { results.push({ ...line, status: got.status }); continue; }
        const price = READERS[ota].price(got.html);
        results.push(price ? { ...line, status: "found", price } : { ...line, status: "unreadable" });
      }
    }
  }
  return results;
}

const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

async function main() {
  refuseProxies();
  const base = process.env.PMS_URL?.replace(/\/+$/, "");
  const key = process.env.OTA_READER_KEY?.trim();
  const hotels = (process.env.HOTELS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!base || !key || hotels.length === 0) {
    console.error("Say PMS_URL, OTA_READER_KEY and HOTELS (hotel codes, comma separated).");
    process.exit(2);
  }
  const { protocol, hostname } = new URL(base);
  if (protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    console.error("PMS_URL must be https: the key goes with every call.");
    process.exit(2);
  }
  const door = (code) => `${base}/api/ota-reader/${encodeURIComponent(code)}`;
  const headers = { "x-ota-reader-key": key, "content-type": "application/json" };

  for (const code of hotels) {
    const res = await fetch(door(code), { headers });
    if (!res.ok) {
      console.error(`${code}: the PMS answered ${res.status}: ${(await res.json().catch(() => ({}))).error ?? ""}`);
      continue;
    }
    const results = await readHotel(await res.json());
    const sent = await fetch(door(code), { method: "POST", headers, body: JSON.stringify({ results }) });
    const said = await sent.json().catch(() => ({}));
    console.log(`${code}: ${results.length} lines read, ${sent.ok ? `${said.kept ?? 0} kept` : `not kept (${sent.status})`}`);
    for (const ota of Object.keys(READERS)) {
      const mine = results.filter((r) => r.ota === ota);
      if (mine.length) console.log(`  ${READERS[ota].label}: ${[...new Set(mine.map((r) => r.status))].join(", ")}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
