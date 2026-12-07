import { Hono } from "hono";
import { createHash, timingSafeEqual } from "node:crypto";
import { withUser } from "../../db.ts";
import { isOta } from "./otas.ts";

/* ══════════════════════════════════════════════════════════════════
   THE OTA READER'S DOOR (the owner's D7-5, way 2)

     GET  /api/ota-reader/:code   what to read: the hotel's chosen rivals'
                                  OTA links, its today, and each site's
                                  pages and block so far today
     POST /api/ota-reader/:code   what was read: { results: [{ rivalId,
                                  stayDate, ota, status, price }] }

   A machine with no person behind it (services/ota-rates), so, like SU's
   door, every line here is about what it refuses:

   WHO. The key in the server's settings (OTA_READER_KEY), compared as a
   hash in constant time. No key on the server: 503, the door is shut.
   Anything else: 401 and no detail.
   WHICH HOTEL. Only one whose "read the OTAs' own pages" switch is on, and
   only that hotel's own rivals: app.market_rival_prices_record keeps no
   line for a rival of another hotel. Nothing else is written or read.
   WHAT. Each line whole and plain, or the whole post is refused (400): a
   price only with "found", above nought; never a guessed one.
   ══════════════════════════════════════════════════════════════════ */

export const otaReaderDoor = new Hono();

export const readerKey = (): string | null => process.env["OTA_READER_KEY"]?.trim() || null;

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

const STATUSES = new Set(["found", "blocked", "not_allowed", "unreadable"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A day's reading for one hotel: far above 5 rivals x 5 sites x 7 nights. */
const MOST_LINES = 1000;

const SHUT = { error: "Not set up to take OTA readings." };
const WHO = { error: "Authorization Required" };
const OFF = { error: "No such property, or reading the OTAs' pages is off there." };

otaReaderDoor.use("/:code", async (c, next) => {
  const expected = readerKey();
  if (!expected) return c.json(SHUT, 503);
  const presented = c.req.header("x-ota-reader-key")?.trim();
  if (!presented || !timingSafeEqual(sha256(presented), sha256(expected))) return c.json(WHO, 401);
  await next();
});

interface Work { hotelId: string; today: string; rivals: unknown[]; sites: Record<string, unknown> }

const workFor = (code: string) => withUser("", async (client) => (await client.query<{ work: Work | null }>(
  "select app.market_rivals_site_work($1) as work", [code])).rows[0]?.work ?? null);

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The nights the reader reads, from the property's own today. */
export const SITE_NIGHTS = 7;

otaReaderDoor.get("/:code", async (c) => {
  const work = await workFor(c.req.param("code"));
  if (!work) return c.json(OFF, 404);
  const { hotelId: _hotel, ...rest } = work;
  return c.json({ ...rest, nights: Array.from({ length: SITE_NIGHTS }, (_, i) => addDays(work.today, i)) });
});

type Line = { rivalId: string; stayDate: string; site: string; status: string; price: number | null };

/** Each line as the table will take it, or null if any is not plain. */
export function plainLines(input: unknown): Line[] | null {
  const results = (input as { results?: unknown } | null)?.results;
  if (!Array.isArray(results) || results.length > MOST_LINES) return null;
  const lines: Line[] = [];
  for (const r of results as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") return null;
    const { rivalId, stayDate, ota, status, price } = r;
    if (typeof rivalId !== "string" || !UUID.test(rivalId)) return null;
    if (typeof stayDate !== "string" || !DATE.test(stayDate) || Number.isNaN(Date.parse(stayDate))) return null;
    if (!isOta(ota) || typeof status !== "string" || !STATUSES.has(status)) return null;
    const found = status === "found";
    if (found !== (price !== undefined && price !== null)) return null;
    if (found && !(typeof price === "number" && Number.isFinite(price) && price > 0 && price < 10_000_000)) return null;
    lines.push({ rivalId, stayDate, site: ota, status, price: found ? (price as number) : null });
  }
  return lines;
}

otaReaderDoor.post("/:code", async (c) => {
  const lines = plainLines(await c.req.json().catch(() => null));
  if (!lines) return c.json({ error: "Each line needs rivalId, stayDate, ota and status; a price only with found." }, 400);
  const work = await workFor(c.req.param("code"));
  if (!work) return c.json(OFF, 404);
  const kept = await withUser("", async (client) => (await client.query<{ kept: number }>(
    "select app.market_rival_prices_record($1::uuid, 'site', $2::jsonb) as kept",
    [work.hotelId, JSON.stringify(lines)])).rows[0]?.kept ?? 0);
  return c.json({ kept });
});
