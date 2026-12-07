import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { propertyFor, isoDateParam, type Property } from "../reports/index.ts";
import {
  filterRateWarOutliers, suggestRate, reasonLine, OFFER_WORDS,
} from "./engine.ts";

/* ══════════════════════════════════════════════════════════════════
   SUGGESTED RATES, AND THE ONE APPROVE (the owner's D7-4, 7 December)

     GET  /:code/revenue/suggestions   per room type, the next 90 nights:
                                       the rate now, the suggestion and its
                                       reason in one line; the floors and
                                       ceilings, the comp set, the history
     PUT  /:code/revenue/bounds        one room type's floor and ceiling
     PUT  /:code/revenue/comp-set      which nearby hotels count
     POST /:code/revenue/approve       a person approves one night's rate

   D7-4 replaces D18-15 ("never changes a price by itself") in ONE way
   only: the owner, an Admin or the GM presses Approve and the PMS rate
   for that night and room type changes. Never automatic, nothing to a
   channel manager. The write is the inventory service's own writer of a
   base (migration 162, the only writer of one) - the Rates screen's and
   the group change's (inventory/groupRates.ts) - called ONCE, in the
   approve route below, and named nowhere else in this service.
   `neverWritesARate.test.ts` fails if a second call appears anywhere in
   this service, or anything else here writes a rate.

   Computed when the screen asks: no scheduler, no stored suggestions.
   No floor and ceiling: no suggestion, never a made-up one.
   ══════════════════════════════════════════════════════════════════ */

export const suggestions = new Hono<{ Variables: { subject: string } }>();

const NIGHTS = 90;
const LABEL = "Suggested rate, approved";
const refuse = (reason: string) => ({ ok: false as const, reason });
const WHO = "Floors, ceilings and approving a rate are for the owner, an administrator or the general manager.";
const plusDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const num = (v: string | null) => (v === null ? null : Number(v));

interface RoomType {
  id: string; name: string;
  floor: number | null; ceiling: number | null;
  /** The base room type it follows (+ a difference), or null: it takes its own rate. */
  follows: string | null;
}

export interface Night {
  date: string; roomTypeId: string;
  current: number | null; suggested: number | null;
  line: string | null; offer: string | null;
  /** Why there is no suggestion, in a sentence; null when there is one. */
  why: string | null;
}

/** The room types, their floors and ceilings, and which follow the base type. */
async function roomTypes(client: Client, p: Property, from: string, to: string) {
  const { rows: basis } = await client.query<{ type: string | null; name: string | null; plan: string }>(
    `select b.room_type_id::text as type, rt.name, coalesce(b.meal_plan, 'EP') as plan
       from (select 1) one
       left join pricing_basis b on b.hotel_id = $1
       left join room_types rt on rt.id = b.room_type_id`,
    [p.id]);
  const b = basis[0]!;
  const { rows } = await client.query<{
    id: string; name: string; floor: string | null; ceiling: string | null; differs: boolean;
  }>(
    `select t.id::text, t.name, rb.floor_rate::text as floor, rb.ceiling_rate::text as ceiling,
            exists (select 1 from rate_offsets o
                     where o.hotel_id = t.hotel_id and o.kind = 'room_type' and o.room_type_id = t.id
                       and o.valid_from <= $3::date and (o.valid_to is null or o.valid_to > $2::date)) as differs
       from room_types t
       left join rate_bounds rb on rb.hotel_id = t.hotel_id and rb.room_type_id = t.id
      where t.hotel_id = $1 and t.is_active
      order by t.sort_order, t.name`,
    [p.id, from, to]);
  /* The Rates screen's rule (groupRates.ts): with a base room type chosen, a
     type with a difference from it is not typed - it follows. */
  const types: RoomType[] = rows.map((r) => ({
    id: r.id, name: r.name, floor: num(r.floor), ceiling: num(r.ceiling),
    follows: b.type && b.type !== r.id && r.differs ? b.name : null,
  }));
  return { types, plan: b.plan, basisType: b.type };
}

/** Every figure the engine needs, gathered in a handful of reads, and the
    suggestion per room type per night. `only` narrows it to one type. */
async function work(client: Client, p: Property, from: string, to: string, only?: string) {
  const { types, plan, basisType } = await roomTypes(client, p, from, to);
  const wanted = types.filter((t) => !only || t.id === only);

  /* Rooms per type per night: the inventory service's own count. `occupied`
     holds a room (a comp, a tentative), so it is what is taken. */
  const { rows: grid } = await client.query<{ type: string; d: string; sellable: number; occupied: number }>(
    `select room_type_id::text as type, for_date::text as d, sellable, occupied
       from app.inventory_grid($1, $2::date, $3::date)`, [p.id, from, to]);

  /* The rate now, as a booking would be quoted it: the base plan, one guest. */
  const { rows: prices } = await client.query<{ type: string; d: string; price: string | null }>(
    `select u.id::text as type, d::date::text as d, f.price::text
       from unnest($1::uuid[]) as u(id)
       cross join generate_series($2::date, $3::date, interval '1 day') d
       cross join lateral app.price_for(u.id, $4, d::date) f`,
    [types.map((t) => t.id), from, to, plan]);

  /* The same night last year (52 weeks back, the same weekday), as the books
     stood the same number of days before it: bookings made by then. A booking
     cancelled since is not counted - nobody wrote down what the books held. */
  const { rows: stly } = await client.query<{ type: string; d: string; n: number }>(
    `select r.room_type_id::text as type, (n.d::date + 364)::text as d, count(*)::int as n
       from generate_series($2::date - 364, $3::date - 364, interval '1 day') n(d)
       join reservations r on r.hotel_id = $1 and n.d::date >= r.check_in and n.d::date < r.check_out
      where r.status not in ('cancelled', 'no_show', 'void')
        and (r.created_at at time zone $4)::date <= $5::date - 364
      group by r.room_type_id, n.d`,
    [p.id, from, to, p.timezone, p.businessDate]);

  /* Rivals' prices: each night's latest check, only the comp set's hotels when
     there is one. */
  const { rows: rivals } = await client.query<{ d: string; name: string; price: number }>(
    `select m.stay_date::text as d, m.competitor as name, m.lowest_price::float8 as price
       from market_rates m
      where m.hotel_id = $1 and m.stay_date between $2 and $3
        and m.fetched_at = (select max(x.fetched_at) from market_rates x
                             where x.hotel_id = m.hotel_id and x.stay_date = m.stay_date)`,
    [p.id, from, to]);
  const { rows: set } = await client.query<{ name: string }>(
    "select competitor as name from rate_comp_set where hotel_id = $1 order by competitor", [p.id]);
  const counts = (name: string) => set.length === 0 || set.some((s) => s.name === name);

  const { rows: holidays } = await client.query<{ d: string; name: string }>(
    `select day::text as d, name from hotel_holidays where hotel_id = $1 and day between $2 and $3`,
    [p.id, from, to]);

  const at = <T>(list: T[], key: (r: T) => string) => new Map(list.map((r) => [key(r), r]));
  const gridAt = at(grid, (g) => `${g.type}/${g.d}`);
  const priceAt = new Map(prices.map((r) => [`${r.type}/${r.d}`, num(r.price)]));
  const stlyAt = new Map(stly.map((r) => [`${r.type}/${r.d}`, r.n]));
  const holidayOn = new Map(holidays.map((h) => [h.d, h.name]));
  const compsOn = new Map<string, number[]>();
  for (const r of rivals) if (counts(r.name)) compsOn.set(r.d, [...(compsOn.get(r.d) ?? []), r.price]);

  /* Rivals' prices are each hotel's CHEAPEST room, so they are set against
     ours: the base room type, or where there is none, the type priced lowest
     that night. The other types are suggested without them, and say so. */
  const cheapest = (d: string) => {
    if (basisType) return basisType;
    let best: string | null = null;
    for (const t of types) {
      const v = priceAt.get(`${t.id}/${d}`);
      if (v != null && (best === null || v < (priceAt.get(`${best}/${d}`) as number))) best = t.id;
    }
    return best;
  };

  const out: Night[] = [];
  for (let d = from; d <= to; d = plusDays(d, 1)) {
    const lead = Math.round((Date.parse(d) - Date.parse(p.businessDate)) / 86_400_000);
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    const comparedOn = cheapest(d);
    for (const t of wanted) {
      const current = priceAt.get(`${t.id}/${d}`) ?? null;
      const base = { date: d, roomTypeId: t.id, current, suggested: null, line: null, offer: null };
      const why =
        t.follows ? `Follows ${t.follows}: its rate moves when ${t.follows}'s does.`
        : t.floor === null || t.ceiling === null ? "Set a floor and ceiling first."
        : current === null ? "No rate on Rates for this night yet."
        : null;
      if (why) { out.push({ ...base, why }); continue; }

      const g = gridAt.get(`${t.id}/${d}`);
      const stlySold = stlyAt.get(`${t.id}/${d}`) ?? 0;
      const filtered = t.id === comparedOn ? filterRateWarOutliers(compsOn.get(d) ?? []) : [];
      const o = suggestRate({
        leadDays: lead, weekday, sellable: g?.sellable ?? 0, sold: g?.occupied ?? 0,
        stlySold, base: current!, current: current!, floor: t.floor!, ceiling: t.ceiling!,
        comps: filtered,
      });
      const compNote = t.id === comparedOn ? null : "nearby prices are for the cheapest room, left out";
      out.push({
        ...base,
        suggested: o.suggested,
        line: reasonLine(o, current!, stlySold > 0, compNote, holidayOn.get(d) ?? null),
        offer: o.offer ? OFFER_WORDS[o.offer] : null,
        why: null,
      });
    }
  }
  return { types: wanted, nights: out, rivalNames: [...new Set(rivals.map((r) => r.name))].sort(), compSet: set.map((s) => s.name) };
}

const manages = async (client: Client, hotelId: string) =>
  (await client.query<{ may: boolean }>("select app.manages_hotel($1) as may", [hotelId])).rows[0]?.may === true;

suggestions.get("/:code/revenue/suggestions", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    const from = p.businessDate;
    const to = plusDays(from, NIGHTS - 1);
    const w = await work(client, p, from, to);
    const { rows: history } = await client.query<{
      at: string; by: string | null; night: string; room_type: string;
      from_rate: string; to_rate: string; suggested: string | null;
    }>(
      `select a.approved_at as at, s.full_name as by, a.night::text, t.name as room_type,
              a.from_rate::text, a.to_rate::text, a.suggested::text
         from rate_approvals a
         join room_types t on t.id = a.room_type_id
         left join staff s on s.id = a.approved_by
        where a.hotel_id = $1
        order by a.approved_at desc
        limit 50`, [p.id]);
    return {
      from, to,
      mayApprove: await manages(client, p.id),
      roomTypes: w.types,
      nights: w.nights,
      rivals: w.rivalNames,
      compSet: w.compSet,
      history: history.map((h) => ({
        at: h.at, by: h.by, night: h.night, roomType: h.room_type,
        from: Number(h.from_rate), to: Number(h.to_rate), suggested: num(h.suggested),
      })),
    };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

suggestions.put("/:code/revenue/bounds", async (c) => {
  const input = await c.req.json<{ roomTypeId?: string; floor?: number | null; ceiling?: number | null }>()
    .catch(() => ({} as { roomTypeId?: string; floor?: number | null; ceiling?: number | null }));
  if (!input.roomTypeId) return c.json(refuse("Which room type?"), 409);
  const clearing = input.floor == null && input.ceiling == null;
  const floor = Number(input.floor);
  const ceiling = Number(input.ceiling);
  if (!clearing) {
    if (!Number.isFinite(floor) || !Number.isFinite(ceiling) || floor <= 0 || ceiling <= 0) {
      return c.json(refuse("A floor and a ceiling are both more than 0, or both empty to clear them."), 409);
    }
    if (ceiling < floor) return c.json(refuse("The ceiling cannot be below the floor."), 409);
  }
  const result = await withSession(c.get("subject"), async (client, session) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    if (!(await manages(client, p.id))) return "refused" as const;
    const { rows: owned } = await client.query(
      "select 1 from room_types where id = $1::uuid and hotel_id = $2", [input.roomTypeId, p.id]);
    if (!owned[0]) return refuse("No such room type here.");
    if (clearing) {
      await client.query("delete from rate_bounds where hotel_id = $1 and room_type_id = $2::uuid", [p.id, input.roomTypeId]);
    } else {
      await client.query(
        `insert into rate_bounds (hotel_id, room_type_id, floor_rate, ceiling_rate, set_by)
         values ($1, $2::uuid, $3, $4, $5)
         on conflict (hotel_id, room_type_id)
         do update set floor_rate = excluded.floor_rate, ceiling_rate = excluded.ceiling_rate,
                       set_by = excluded.set_by, set_at = now()`,
        [p.id, input.roomTypeId, floor, ceiling, session.staffId]);
    }
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (result === "refused") return c.json(refuse(WHO), 403);
  return c.json(result, result.ok ? 200 : 409);
});

suggestions.put("/:code/revenue/comp-set", async (c) => {
  const input = await c.req.json<{ names?: unknown }>().catch(() => ({} as { names?: unknown }));
  if (!Array.isArray(input.names)) return c.json(refuse("Which hotels count?"), 409);
  const names = [...new Set(input.names.map((n) => String(n).trim()).filter(Boolean))];
  if (names.some((n) => n.length > 200)) return c.json(refuse("A hotel's name is 200 letters at most."), 409);
  const result = await withSession(c.get("subject"), async (client, session) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    if (!(await manages(client, p.id))) return "refused" as const;
    await client.query("delete from rate_comp_set where hotel_id = $1", [p.id]);
    for (const n of names) {
      await client.query("insert into rate_comp_set (hotel_id, competitor, added_by) values ($1, $2, $3)",
        [p.id, n, session.staffId]);
    }
    return { ok: true as const };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (result === "refused") return c.json(refuse(WHO), 403);
  return c.json(result);
});

/* THE ONE WRITE OF A RATE IN THIS SERVICE. A person's approval of one night's
   rate for one room type: inside the floor and ceiling, and only if the rate
   is still what the person saw. Who, when, from, to and the suggestion are
   recorded in the same transaction as the change. */
suggestions.post("/:code/revenue/approve", async (c) => {
  const input = await c.req.json<{ roomTypeId?: string; night?: string; rate?: number; seen?: number }>()
    .catch(() => ({} as { roomTypeId?: string; night?: string; rate?: number; seen?: number }));
  const night = isoDateParam(input.night);
  const rate = Math.round(Number(input.rate) * 100) / 100;
  if (!input.roomTypeId) return c.json(refuse("Which room type?"), 409);
  if (!night) return c.json(refuse("Which night? Say it as YYYY-MM-DD."), 409);
  if (!Number.isFinite(rate) || rate <= 0) return c.json(refuse("A rate is more than 0."), 409);
  if (!Number.isFinite(Number(input.seen))) return c.json(refuse("Open the suggestions again: the rate you saw did not come with the approval."), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    /* WHO, first: inside withSession a refusal after a write is a commit (MEMORY 243). */
    if (!(await manages(client, p.id))) return "refused" as const;
    if (night < p.businessDate) return refuse("That night has passed.");
    if (night > plusDays(p.businessDate, NIGHTS - 1)) return refuse(`Only the next ${NIGHTS} nights are suggested.`);

    /* One approval at a time per room type and night, so two people pressing
       Approve together cannot both pass the check below. */
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [`rate-approve:${input.roomTypeId}:${night}`]);

    const w = await work(client, p, night, night, input.roomTypeId);
    const t = w.types[0];
    if (!t) return refuse("No such room type here.");
    if (t.follows) return refuse(`${t.name} follows ${t.follows}: approve ${t.follows}'s rate, or change the difference on Rates.`);
    if (t.floor === null || t.ceiling === null) return refuse(`Set ${t.name}'s floor and ceiling first.`);
    if (rate < t.floor || rate > t.ceiling) {
      return refuse(`₹${rate.toLocaleString("en-IN")} is outside ${t.name}'s floor and ceiling (₹${t.floor.toLocaleString("en-IN")} to ₹${t.ceiling.toLocaleString("en-IN")}). Nothing was changed.`);
    }
    const n = w.nights[0]!;
    if (n.current === null) return refuse("This night has no rate on Rates yet: set it there first.");
    if (n.current !== Number(input.seen)) {
      return refuse(`The rate for this night changed since you looked: it is ₹${n.current.toLocaleString("en-IN")} now. Nothing was changed: look again and approve.`);
    }
    if (rate === n.current) return refuse("That is the rate already.");

    await client.query(
      "select app.set_base_price($1, $2::uuid, $3::date, $4::date, $5, $6, $7)",
      [p.id, t.id, night, plusDays(night, 1), rate, LABEL, session.staffId]);
    await client.query(
      `insert into rate_approvals (hotel_id, room_type_id, night, from_rate, to_rate, suggested, approved_by)
       values ($1, $2::uuid, $3::date, $4, $5, $6, $7)`,
      [p.id, t.id, night, n.current, rate, n.suggested, session.staffId]);
    return { ok: true as const, roomType: t.name, night, from: n.current, to: rate };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (result === "refused") return c.json(refuse(WHO), 403);
  return c.json(result, result.ok ? 200 : 409);
});
