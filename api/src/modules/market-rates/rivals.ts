import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { isoDateParam } from "../reports/index.ts";
import { readerKey } from "./door.ts";
import { OTAS, isOta, linkOk, type Ota } from "./otas.ts";
import { MONTHLY_SEARCHES } from "./perOta.ts";
import { hotelManaged, NO_SUCH } from "./routes.ts";
import { isOwnHotel, serpApiKey } from "./sweep.ts";
import { areaFrom, areaHotels, filterByName, isHotelKey, proposeFive } from "./xotelo.ts";

/* ══════════════════════════════════════════════════════════════════
   RIVALS' PRICES PER OTA: THE CHOSEN RIVALS, THE TWO SWITCHES, AND WHAT
   WAS SEEN (the owner's D7-5)

     GET    /:code/market-rates/rivals           the switches and the list
     PUT    /:code/market-rates/rivals/switches  { googleOn?, sitesOn?, tripadvisorOn? }
     POST   /:code/market-rates/rivals           { name, tripadvisorKey?, googleToken?, links? }
     PUT    /:code/market-rates/rivals/:id       the same
     DELETE /:code/market-rates/rivals/:id       and what was seen for it
     GET    /:code/market-rates/per-ota?from&to  each night, each rival, each
                                                 site's latest line, and
                                                 your own base room's rate
   TripAdvisor (release 40, xotelo.ts), each reaching Xotelo:
     PUT    /:code/market-rates/tripadvisor        { area?, self? } the area
                                                   (a link or g-code; only the
                                                   g-number is kept) and this
                                                   hotel picked from its list
     GET    /:code/market-rates/tripadvisor/hotels?q   the area's hotels by name
     GET    /:code/market-rates/tripadvisor/five   "Find my five"

   Who: the list and the switches are the people who set the hotel up (the
   role gate's room_config, and app.manages_hotel behind it); what was seen
   is the people who see prices, as rivals' prices' own GET. Beside the
   existing routes, which do not change: revenue management reads those.
   ══════════════════════════════════════════════════════════════════ */

export const rivals = new Hono<{ Variables: { subject: string } }>();

type Links = Partial<Record<Ota, string>>;
interface RivalIn { name: string; tripadvisorKey: string | null; googleToken: string | null; links: Links }

/** The rival as typed, made plain, or the sentence that says what is wrong. */
export function rivalIn(input: Record<string, unknown>): RivalIn | string {
  const name = typeof input["name"] === "string" ? input["name"].trim() : "";
  if (!name || name.length > 120) return "Name the hotel (up to 120 letters).";
  const token = typeof input["googleToken"] === "string" ? input["googleToken"].trim() : "";
  if (token.length > 300) return "That Google property token is too long.";
  const ta = typeof input["tripadvisorKey"] === "string" ? input["tripadvisorKey"].trim() : "";
  if (ta && !isHotelKey(ta)) return "That is not a TripAdvisor hotel: pick it from the list.";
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
  return { name, tripadvisorKey: ta || null, googleToken: token || null, links };
}

rivals.get("/:code/market-rates/rivals", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: s } = await client.query<{
      google_on: boolean; sites_on: boolean; google_last_run_on: string | null; searches: number;
      tripadvisor_on: boolean; tripadvisor_area: string | null; tripadvisor_self: string | null;
      tripadvisor_self_name: string | null;
      tripadvisor_last_run_on: string | null; sites_last_read_at: string | null;
    }>(
      `select s.google_on, s.sites_on, s.google_last_run_on::text,
              case when s.google_month = date_trunc('month', now() at time zone h.timezone)::date
                   then s.google_searches else 0 end as searches,
              s.tripadvisor_on, s.tripadvisor_area, s.tripadvisor_self, s.tripadvisor_self_name,
              s.tripadvisor_last_run_on::text,
              (select max(p.fetched_at) from market_rival_prices p
                where p.hotel_id = s.hotel_id and p.way = 'site') as sites_last_read_at
         from market_rival_settings s join hotels h on h.id = s.hotel_id
        where s.hotel_id = $1`, [hotelId]);
    const { rows } = await client.query<{
      id: string; name: string; tripadvisor_key: string | null; google_token: string | null; links: Links;
    }>(
      "select id::text, name, tripadvisor_key, google_token, links from market_rivals where hotel_id = $1 order by name",
      [hotelId]);
    return {
      googleOn: s[0]?.google_on ?? false,
      sitesOn: s[0]?.sites_on ?? false,
      googleKeySet: serpApiKey() !== null,
      readerKeySet: readerKey() !== null,
      googleLastRunOn: s[0]?.google_last_run_on ?? null,
      googleSearchesThisMonth: s[0]?.searches ?? 0,
      googleMonthlySearches: MONTHLY_SEARCHES,
      tripadvisorOn: s[0]?.tripadvisor_on ?? false,
      tripadvisorArea: s[0]?.tripadvisor_area ?? null,
      tripadvisorSelf: s[0]?.tripadvisor_self ?? null,
      tripadvisorSelfName: s[0]?.tripadvisor_self_name ?? null,
      tripadvisorLastRunOn: s[0]?.tripadvisor_last_run_on ?? null,
      sitesLastReadAt: s[0]?.sites_last_read_at ? new Date(s[0].sites_last_read_at).toISOString() : null,
      rivals: rows.map((r) => ({
        id: r.id, name: r.name, tripadvisorKey: r.tripadvisor_key, googleToken: r.google_token, links: r.links })),
    };
  });
  return body ? c.json(body) : c.json(NO_SUCH, 404);
});

rivals.put("/:code/market-rates/rivals/switches", async (c) => {
  const input = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const google = input["googleOn"];
  const sites = input["sitesOn"];
  const ta = input["tripadvisorOn"];
  const given = [google, sites, ta].filter((x) => x !== undefined);
  if (given.length === 0 || given.some((x) => typeof x !== "boolean")) {
    return c.json({ error: "Say googleOn, sitesOn or tripadvisorOn, true or false." }, 400);
  }
  const done = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return false;
    await client.query(
      `insert into market_rival_settings (hotel_id, google_on, sites_on, tripadvisor_on, changed_by, changed_at)
       values ($1, coalesce($2, false), coalesce($3, false), coalesce($5, false), $4, now())
       on conflict (hotel_id) do update set
         google_on = coalesce($2, market_rival_settings.google_on),
         sites_on = coalesce($3, market_rival_settings.sites_on),
         tripadvisor_on = coalesce($5, market_rival_settings.tripadvisor_on),
         changed_by = excluded.changed_by, changed_at = now()`,
      [hotelId, google ?? null, sites ?? null, session.staffId, ta ?? null]);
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
      `insert into market_rivals (hotel_id, name, google_token, links, created_by, tripadvisor_key)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (hotel_id, tripadvisor_key) where tripadvisor_key is not null do nothing
       returning id::text`,
      [hotelId, rival.name, rival.googleToken, JSON.stringify(rival.links), session.staffId, rival.tripadvisorKey]);
    return rows[0]?.id ?? "already";
  });
  if (id === "already") return c.json({ error: `${rival.name} is already one of your rivals.` }, 409);
  return id ? c.json({ id }, 201) : c.json(NO_SUCH, 404);
});

rivals.put("/:code/market-rates/rivals/:id{[0-9a-fA-F-]{36}}", async (c) => {
  const rival = rivalIn(await c.req.json<Record<string, unknown>>().catch(() => ({})));
  if (typeof rival === "string") return c.json({ error: rival }, 400);
  const done = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return false;
    if (rival.tripadvisorKey && (await client.query(
      "select 1 from market_rivals where hotel_id = $1 and tripadvisor_key = $2 and id <> $3",
      [hotelId, rival.tripadvisorKey, c.req.param("id")])).rowCount) return "already";
    const { rowCount } = await client.query(
      `update market_rivals set name = $3, google_token = $4, links = $5, tripadvisor_key = $6
        where id = $2 and hotel_id = $1`,
      [hotelId, c.req.param("id"), rival.name, rival.googleToken, JSON.stringify(rival.links), rival.tripadvisorKey]);
    return (rowCount ?? 0) > 0;
  });
  if (done === "already") return c.json({ error: `${rival.name} is already one of your rivals.` }, 409);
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

export interface SiteLine { site: string; way: "google" | "site" | "tripadvisor"; status: string; price: number | null; checkedAt: string }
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
      date: string; rival_id: string; name: string; site: string; way: SiteLine["way"];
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
    return {
      nights: [...byNight].map(([date, night]) => ({
        date, rivals: [...night.values()].sort((a, b) => a.name.localeCompare(b.name)) })),
      ownRates: await ownRates(client, hotel[0].id, from, to),
    };
  });
  return nights ? c.json(nights) : c.json(NO_SUCH, 404);
});

/** Your own rate per night for the base room (the Rates screen's base room
    type on its plan; with none chosen, the type priced lowest that night, as
    Suggested rates compares), one guest. Null where there is none: a dash. */
async function ownRates(client: Client, hotelId: string, from: string, to: string) {
  const { rows } = await client.query<{ d: string; price: number | null }>(
    `select d::date::text as d,
            (select min(f.price) from room_types t
               cross join lateral app.price_for(t.id, coalesce(b.meal_plan, 'EP'), d::date) f
              where t.hotel_id = $1 and t.is_active and (b.room_type_id is null or t.id = b.room_type_id))::float8 as price
       from generate_series($2::date, $3::date, interval '1 day') d
       left join lateral (select x.room_type_id, x.meal_plan from pricing_basis x where x.hotel_id = $1 limit 1) b on true`,
    [hotelId, from, to]);
  return Object.fromEntries(rows.map((r) => [r.d, r.price]));
}

/* ── TripAdvisor: the area, this hotel, the area's hotels, Find my five ── */

const NO_AREA = { error: "Say where your hotel is on TripAdvisor first." };
const XOTELO_DOWN = { error: "TripAdvisor's list could not be read just now. Try again in a minute." };

async function setup(client: Client, hotelId: string) {
  const { rows } = await client.query<{
    area: string | null; self: string | null; lat: number | null; lng: number | null; city: string; today: string;
  }>(
    `select s.tripadvisor_area as area, s.tripadvisor_self as self, s.tripadvisor_self_lat as lat,
            s.tripadvisor_self_lng as lng, h.city, (now() at time zone h.timezone)::date::text as today
       from hotels h left join market_rival_settings s on s.hotel_id = h.id where h.id = $1`, [hotelId]);
  return rows[0]!;
}

rivals.put("/:code/market-rates/tripadvisor", async (c) => {
  const input = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const typedArea = typeof input["area"] === "string" ? input["area"] : undefined;
  const self = typeof input["self"] === "string" ? input["self"].trim() : undefined;
  const area = typedArea === undefined ? undefined : areaFrom(typedArea);
  if (typedArea === undefined && self === undefined) return c.json({ error: "Say the area or this hotel." }, 400);
  if (area === null) {
    return c.json({ error: "Paste the TripAdvisor link of your town or your hotel, or its g-code (like g1010180)." }, 400);
  }
  if (self !== undefined && !isHotelKey(self)) return c.json({ error: "Pick your hotel from the list." }, 400);
  const out = await withSession(c.get("subject"), async (client, session) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return { status: 404 as const, body: NO_SUCH };
    const now = await setup(client, hotelId);
    const g = area ?? now.area;
    if (!g) return { status: 400 as const, body: NO_AREA };
    let me: { key: string; name: string; lat: number | null; lng: number | null } | null = null;
    if (self !== undefined) {
      if (!self.startsWith(`${g}-`)) return { status: 400 as const, body: { error: "That hotel is not in your area." } };
      const found = (await areaHotels(g).catch(() => null))?.find((h) => h.key === self);
      if (!found) return { status: 400 as const, body: { error: "That hotel is not in TripAdvisor's list for your area." } };
      me = found;
    }
    /* A new area forgets this hotel, unless it is picked in the same breath. */
    const areaChanged = area !== undefined && area !== now.area;
    const replace = me !== null || areaChanged;
    await client.query(
      `insert into market_rival_settings (hotel_id, tripadvisor_area, tripadvisor_self, tripadvisor_self_lat,
                                          tripadvisor_self_lng, changed_by, changed_at, tripadvisor_self_name)
       values ($1, $2, $3, $4, $5, $6, now(), $8)
       on conflict (hotel_id) do update set
         tripadvisor_area = excluded.tripadvisor_area,
         tripadvisor_self = case when $7 then excluded.tripadvisor_self else market_rival_settings.tripadvisor_self end,
         tripadvisor_self_name = case when $7 then excluded.tripadvisor_self_name else market_rival_settings.tripadvisor_self_name end,
         tripadvisor_self_lat = case when $7 then excluded.tripadvisor_self_lat else market_rival_settings.tripadvisor_self_lat end,
         tripadvisor_self_lng = case when $7 then excluded.tripadvisor_self_lng else market_rival_settings.tripadvisor_self_lng end,
         changed_by = excluded.changed_by, changed_at = now()`,
      [hotelId, g, me?.key ?? null, me?.lat ?? null, me?.lng ?? null, session.staffId, replace, me?.name ?? null]);
    return { status: 200 as const, body: { ok: true, area: g } };
  });
  return c.json(out.body, out.status);
});

rivals.get("/:code/market-rates/tripadvisor/hotels", async (c) => {
  const typed = (c.req.query("q") ?? "").slice(0, 80);
  const area = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    return hotelId ? (await setup(client, hotelId)).area ?? "" : null;
  });
  if (area === null) return c.json(NO_SUCH, 404);
  if (!area) return c.json(NO_AREA, 400);
  const hotels = await areaHotels(area).catch(() => null);
  if (!hotels) return c.json(XOTELO_DOWN, 502);
  return c.json({ area, total: hotels.length, hotels: filterByName(hotels, typed) });
});

rivals.get("/:code/market-rates/tripadvisor/five", async (c) => {
  const out = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelManaged(client, c.req.param("code"));
    if (!hotelId) return null;
    const s = await setup(client, hotelId);
    const { rows: chosen } = await client.query<{ key: string }>(
      "select tripadvisor_key as key from market_rivals where hotel_id = $1 and tripadvisor_key is not null", [hotelId]);
    /* The nearby check's latest prices tonight, for the 40% rule where a
       hotel's name matches one Google showed. */
    const { rows: nearby } = await client.query<{ name: string; price: number }>(
      `select m.competitor as name, m.lowest_price::float8 as price from market_rates m
        where m.hotel_id = $1 and m.stay_date = $2::date
          and m.fetched_at = (select max(x.fetched_at) from market_rates x
                               where x.hotel_id = m.hotel_id and x.stay_date = m.stay_date)`, [hotelId, s.today]);
    const own = (await ownRates(client, hotelId, s.today, s.today))[s.today] ?? null;
    return { s, chosen: new Set(chosen.map((r) => r.key)), nearby, own };
  });
  if (!out) return c.json(NO_SUCH, 404);
  if (!out.s.area) return c.json(NO_AREA, 400);
  if (!out.s.self) return c.json({ error: "Pick your own hotel from TripAdvisor's list first." }, 400);
  const hotels = await areaHotels(out.s.area).catch(() => null);
  if (!hotels) return c.json(XOTELO_DOWN, 502);
  const me = hotels.find((h) => h.key === out.s.self);
  if (!me) return c.json({ error: "Your hotel is no longer in TripAdvisor's list for your area. Pick it again." }, 400);
  /* The position kept when the GM picked it, if TripAdvisor has since lost it. */
  const self = { ...me, lat: me.lat ?? out.s.lat, lng: me.lng ?? out.s.lng };
  const five = proposeFive(hotels, self, out.chosen, out.own,
    (h) => out.nearby.find((n) => isOwnHotel(h.name, out.s.city, n.name))?.price ?? null);
  return c.json({ self: { name: me.name, kind: me.kind, rating: me.rating }, ownRate: out.own, five });
});
