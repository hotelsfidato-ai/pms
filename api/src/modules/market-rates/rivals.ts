import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { isoDateParam } from "../reports/index.ts";
import { readerKey } from "./door.ts";
import { OTAS, isOta, linkOk, type Ota } from "./otas.ts";
import { MONTHLY_SEARCHES } from "./perOta.ts";
import { hotelManaged, NO_SUCH } from "./routes.ts";
import { serpApiKey } from "./sweep.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVALS' PRICES PER OTA: THE CHOSEN RIVALS, THE TWO SWITCHES, AND WHAT
   WAS SEEN (the owner's D7-5)

     GET    /:code/market-rates/rivals           the switches and the list
     PUT    /:code/market-rates/rivals/switches  { googleOn?, sitesOn? }
     POST   /:code/market-rates/rivals           { name, googleToken?, links? }
     PUT    /:code/market-rates/rivals/:id       the same
     DELETE /:code/market-rates/rivals/:id       and what was seen for it
     GET    /:code/market-rates/per-ota?from&to  each night, each rival, each
                                                 site's latest line

   Who: the list and the switches are the people who set the hotel up (the
   role gate's room_config, and app.manages_hotel behind it); what was seen
   is the people who see prices, as rivals' prices' own GET. Beside the
   existing routes, which do not change: revenue management reads those.
   ══════════════════════════════════════════════════════════════════ */

export const rivals = new Hono<{ Variables: { subject: string } }>();

type Links = Partial<Record<Ota, string>>;
interface RivalIn { name: string; googleToken: string | null; links: Links }

/** The rival as typed, made plain, or the sentence that says what is wrong. */
export function rivalIn(input: Record<string, unknown>): RivalIn | string {
  const name = typeof input["name"] === "string" ? input["name"].trim() : "";
  if (!name || name.length > 120) return "Name the hotel (up to 120 letters).";
  const token = typeof input["googleToken"] === "string" ? input["googleToken"].trim() : "";
  if (token.length > 300) return "That Google property token is too long.";
  const links: Links = {};
  const given = input["links"] ?? {};
  if (typeof given !== "object" || given === null || Array.isArray(given)) return "Links are one per OTA.";
  for (const [ota, value] of Object.entries(given)) {
    if (!isOta(ota)) return `${ota} is not one of the OTAs.`;
    const link = typeof value === "string" ? value.trim() : "";
    if (!link) continue;
    if (!linkOk(ota, link)) return `The ${OTAS[ota].label} link must be an https address on ${OTAS[ota].hosts.join(" or ")}.`;
    links[ota] = link;
  }
  return { name, googleToken: token || null, links };
}

rivals.get("/:code/market-rates/rivals", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: s } = await client.query<{
      google_on: boolean; sites_on: boolean; google_last_run_on: string | null; searches: number;
    }>(
      `select s.google_on, s.sites_on, s.google_last_run_on::text,
              case when s.google_month = date_trunc('month', now() at time zone h.timezone)::date
                   then s.google_searches else 0 end as searches
         from market_rival_settings s join hotels h on h.id = s.hotel_id
        where s.hotel_id = $1`, [hotelId]);
    const { rows } = await client.query<{ id: string; name: string; google_token: string | null; links: Links }>(
      "select id::text, name, google_token, links from market_rivals where hotel_id = $1 order by name", [hotelId]);
    return {
      googleOn: s[0]?.google_on ?? false,
      sitesOn: s[0]?.sites_on ?? false,
      googleKeySet: serpApiKey() !== null,
      readerKeySet: readerKey() !== null,
      googleLastRunOn: s[0]?.google_last_run_on ?? null,
      googleSearchesThisMonth: s[0]?.searches ?? 0,
      googleMonthlySearches: MONTHLY_SEARCHES,
      rivals: rows.map((r) => ({ id: r.id, name: r.name, googleToken: r.google_token, links: r.links })),
    };
  });
  return body ? c.json(body) : c.json(NO_SUCH, 404);
});

rivals.put("/:code/market-rates/rivals/switches", async (c) => {
  const input = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const google = input["googleOn"];
  const sites = input["sitesOn"];
  if ((google !== undefined && typeof google !== "boolean") || (sites !== undefined && typeof sites !== "boolean")
      || (google === undefined && sites === undefined)) {
    return c.json({ error: "Say googleOn or sitesOn, true or false." }, 400);
  }
  const done = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return false;
    await client.query(
      `insert into market_rival_settings (hotel_id, google_on, sites_on, changed_by, changed_at)
       values ($1, coalesce($2, false), coalesce($3, false), $4, now())
       on conflict (hotel_id) do update set
         google_on = coalesce($2, market_rival_settings.google_on),
         sites_on = coalesce($3, market_rival_settings.sites_on),
         changed_by = excluded.changed_by, changed_at = now()`,
      [hotelId, google ?? null, sites ?? null, session.staffId]);
    return true;
  });
  return done ? c.json({ ok: true }) : c.json(NO_SUCH, 404);
});

rivals.post("/:code/market-rates/rivals", async (c) => {
  const rival = rivalIn(await c.req.json<Record<string, unknown>>().catch(() => ({})));
  if (typeof rival === "string") return c.json({ error: rival }, 400);
  const id = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows } = await client.query<{ id: string }>(
      `insert into market_rivals (hotel_id, name, google_token, links, created_by)
       values ($1, $2, $3, $4, $5) returning id::text`,
      [hotelId, rival.name, rival.googleToken, JSON.stringify(rival.links), session.staffId]);
    return rows[0]!.id;
  });
  return id ? c.json({ id }, 201) : c.json(NO_SUCH, 404);
});

rivals.put("/:code/market-rates/rivals/:id{[0-9a-fA-F-]{36}}", async (c) => {
  const rival = rivalIn(await c.req.json<Record<string, unknown>>().catch(() => ({})));
  if (typeof rival === "string") return c.json({ error: rival }, 400);
  const done = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return false;
    const { rowCount } = await client.query(
      "update market_rivals set name = $3, google_token = $4, links = $5 where id = $2 and hotel_id = $1",
      [hotelId, c.req.param("id"), rival.name, rival.googleToken, JSON.stringify(rival.links)]);
    return (rowCount ?? 0) > 0;
  });
  return done ? c.json({ ok: true }) : c.json(NO_SUCH, 404);
});

rivals.delete("/:code/market-rates/rivals/:id{[0-9a-fA-F-]{36}}", async (c) => {
  const done = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return false;
    const { rowCount } = await client.query(
      "delete from market_rivals where id = $2 and hotel_id = $1", [hotelId, c.req.param("id")]);
    return (rowCount ?? 0) > 0;
  });
  return done ? c.json({ ok: true }) : c.json(NO_SUCH, 404);
});

export interface SiteLine { site: string; way: "google" | "site"; status: string; price: number | null; checkedAt: string }
export interface RivalNight { id: string; name: string; sites: SiteLine[] }

rivals.get("/:code/market-rates/per-ota", async (c) => {
  const from = isoDateParam(c.req.query("from"));
  const to = isoDateParam(c.req.query("to"));
  if (!from || !to) return c.json({ error: "Say from and to, as YYYY-MM-DD." }, 400);
  const nights = await withSession(c.get("subject"), async (client) => {
    const { rows: hotel } = await client.query<{ id: string }>(
      "select id::text from hotels where code = upper($1)", [c.req.param("code")]);
    if (!hotel[0]) return null;
    /* Each rival's latest line per night, site and way. */
    const { rows } = await client.query<{
      date: string; rival_id: string; name: string; site: string; way: "google" | "site";
      status: string; price: number | null; checked_at: string;
    }>(
      `select distinct on (p.stay_date, p.rival_id, p.site, p.way)
              p.stay_date::text as date, p.rival_id::text, r.name, p.site, p.way, p.status,
              p.price::float8 as price, p.fetched_at as checked_at
         from market_rival_prices p join market_rivals r on r.id = p.rival_id
        where p.hotel_id = $1 and p.stay_date between $2 and $3
        order by p.stay_date, p.rival_id, p.site, p.way, p.fetched_at desc`,
      [hotel[0].id, from, to]);
    const byNight = new Map<string, Map<string, RivalNight>>();
    for (const r of rows) {
      const night = byNight.get(r.date) ?? new Map<string, RivalNight>();
      const rival = night.get(r.rival_id) ?? { id: r.rival_id, name: r.name, sites: [] };
      rival.sites.push({ site: r.site, way: r.way, status: r.status, price: r.price,
        checkedAt: new Date(r.checked_at).toISOString() });
      night.set(r.rival_id, rival);
      byNight.set(r.date, night);
    }
    return [...byNight].map(([date, night]) => ({
      date, rivals: [...night.values()].sort((a, b) => a.name.localeCompare(b.name)) }));
  });
  return nights ? c.json({ nights }) : c.json(NO_SUCH, 404);
});
