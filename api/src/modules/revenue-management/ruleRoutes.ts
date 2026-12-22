import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { propertyFor, isoDateParam, type Property } from "../reports/index.ts";
import { allRules, rulesAreOn, RULE_KINDS, type RateRule } from "./rules.ts";
import { manages, roomTypes, refuse } from "./suggestions.ts";

/* ══════════════════════════════════════════════════════════════════
   THE PRICING RULES' OWN ADDRESSES (D22D-4) - Settings › Pricing rules

     GET    /:code/revenue/rules          the switch, the rules in order, the room types
     PUT    /:code/revenue/rules/switch   on or off (off: Suggested rates as before)
     PUT    /:code/revenue/rules/order    the whole order, first used first
     POST   /:code/revenue/rules          a rule, added last
     PUT    /:code/revenue/rules/:id      a rule, changed
     DELETE /:code/revenue/rules/:id      a rule, removed

   The owner, an Admin or the GM (app.manages_hotel), as the floor and
   ceiling. No address here touches a rate.
   ══════════════════════════════════════════════════════════════════ */

export const ruleRoutes = new Hono<{ Variables: { subject: string } }>();

const WHO = "Pricing rules are for the owner, an administrator or the general manager.";
const ID = ":id{[0-9a-fA-F-]{36}}";
type Answer = { ok: true } | { ok: false; reason: string };

/** The write each address below makes: who first, then the work (MEMORY 243:
    a refusal inside withSession commits, so nothing is written before it). */
async function change(
  c: { get: (k: "subject") => string; req: { param: (k: string) => string }; json: (b: unknown, s?: 200 | 403 | 404 | 409) => Response },
  work: (client: Client, p: Property, staffId: string) => Promise<Answer>,
): Promise<Response> {
  const result = await withSession(c.get("subject"), async (client, session) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    if (!(await manages(client, p.id))) return "refused" as const;
    return work(client, p, session.staffId);
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if (result === "refused") return c.json(refuse(WHO), 403);
  return c.json(result, result.ok ? 200 : 409);
}

const whole = (v: unknown, low: number, high: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= low && v <= high ? v : null;
const wholes = (v: unknown, low: number, high: number): number[] | null => {
  if (!Array.isArray(v) || v.length === 0 || v.some((x) => whole(x, low, high) === null)) return null;
  return [...new Set(v as number[])].sort((a, b) => a - b);
};
/** A day that exists: 30 February parses, and the database refuses it. */
const day = (v: unknown): string | null => {
  const d = isoDateParam(v as string | undefined);
  return d && new Date(d).toISOString().startsWith(d) ? d : null;
};
const absent = (v: unknown) => v === null || v === undefined;

type Rule = Omit<RateRule, "id">;

/** A rule as it will be kept, or why not. Only its own kind's answers are kept. */
export function readRule(b: Record<string, unknown>, typeIds: string[]): Rule | string {
  const name = typeof b["name"] === "string" ? b["name"].trim() : "";
  if (name.length < 1 || name.length > 60) return "Name the rule, in 60 letters or fewer.";
  const kind = RULE_KINDS.find((k) => k === b["kind"]);
  if (!kind) return "When does the rule apply?";

  const r: Rule = {
    name, kind, months: null, weekdays: null, dateFrom: null, dateTo: null,
    occFrom: null, occTo: null, daysFrom: null, daysTo: null,
    roomTypeIds: null, change: 0, unit: "percent", floor: null, ceiling: null,
  };
  if (kind === "month") {
    r.months = wholes(b["months"], 1, 12);
    if (!r.months) return "Choose at least one month.";
  } else if (kind === "weekday") {
    r.weekdays = wholes(b["weekdays"], 0, 6);
    if (!r.weekdays) return "Choose at least one day of the week.";
  } else if (kind === "season") {
    r.dateFrom = day(b["dateFrom"]);
    r.dateTo = day(b["dateTo"]);
    if (!r.dateFrom || !r.dateTo) return "A season has a first night and a last night.";
    if (r.dateTo < r.dateFrom) return "The season's last night is before its first.";
  } else if (kind === "occupancy") {
    r.occFrom = whole(b["occFrom"], 0, 100);
    r.occTo = whole(b["occTo"], 0, 100);
    if (r.occFrom === null || r.occTo === null) return "The occupancy is from and to a whole %, 0 to 100.";
    if (r.occTo < r.occFrom) return "The occupancy's second % is below its first.";
  } else if (kind === "lead_time") {
    r.daysFrom = whole(b["daysFrom"], 0, 365);
    if (r.daysFrom === null) return "How many days before arrival does it start? A whole number, 0 to 365.";
    if (!absent(b["daysTo"])) {
      r.daysTo = whole(b["daysTo"], 0, 365);
      if (r.daysTo === null || r.daysTo < r.daysFrom) return "The second number of days is the larger one, 365 at most, or blank for no end.";
    }
  } else {
    r.daysTo = whole(b["daysTo"], 0, 365);
    if (r.daysTo === null) return "How many days before arrival is last minute? A whole number; 0 is tonight only.";
    if (!absent(b["occTo"])) {
      r.occTo = whole(b["occTo"], 0, 100);
      if (r.occTo === null) return "The occupancy is a whole %, 0 to 100, or blank for any.";
    }
  }

  if (!absent(b["roomTypeIds"])) {
    const ids = b["roomTypeIds"];
    if (!Array.isArray(ids) || ids.length === 0) return "Choose at least one room type, or every one.";
    if (ids.some((id) => !typeIds.includes(id as string))) return "No such room type here.";
    r.roomTypeIds = [...new Set(ids as string[])];
  }

  if (b["unit"] !== "percent" && b["unit"] !== "rupees") return "The change is a % or an amount in rupees.";
  r.unit = b["unit"];
  const paise = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
  const by = paise(b["change"]);
  if (by === null || by === 0) return "Say how much the rate goes up or down.";
  if (r.unit === "percent" && (by <= -100 || by > 500)) return "A % goes down by less than 100 and up by 500 at most.";
  if (Math.abs(by) > 9_999_999) return "That amount is too large.";
  r.change = by;
  for (const side of ["floor", "ceiling"] as const) {
    if (absent(b[side])) continue;
    r[side] = paise(b[side]);
    if (r[side] === null || r[side]! <= 0 || r[side]! > 9_999_999) return `The rule's ${side} is more than 0, or blank.`;
  }
  if (r.floor !== null && r.ceiling !== null && r.ceiling < r.floor) return "The rule's ceiling cannot be below its floor.";
  return r;
}

const values = (r: Rule) => [
  r.name, r.kind, r.months, r.weekdays, r.dateFrom, r.dateTo, r.occFrom, r.occTo, r.daysFrom, r.daysTo,
  r.roomTypeIds, r.change, r.unit, r.floor, r.ceiling,
];

const read = async (client: Client, p: Property, body: Record<string, unknown>) =>
  readRule(body, (await roomTypes(client, p, p.businessDate, p.businessDate)).types.map((t) => t.id));

const bodyOf = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
};

ruleRoutes.get("/:code/revenue/rules", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const p = await propertyFor(client, c.req.param("code"));
    if (!p) return null;
    return {
      on: await rulesAreOn(client, p.id),
      mayChange: await manages(client, p.id),
      roomTypes: (await roomTypes(client, p, p.businessDate, p.businessDate)).types,
      rules: await allRules(client, p.id),
    };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

ruleRoutes.put("/:code/revenue/rules/switch", async (c) => {
  const { on } = await bodyOf(c);
  if (typeof on !== "boolean") return c.json(refuse("On or off?"), 409);
  return change(c, async (client, p, staffId) => {
    await client.query(
      `insert into rate_rule_settings (hotel_id, is_on, changed_by) values ($1, $2, $3)
       on conflict (hotel_id) do update set is_on = excluded.is_on, changed_by = excluded.changed_by, changed_at = now()`,
      [p.id, on, staffId]);
    return { ok: true };
  });
});

ruleRoutes.put("/:code/revenue/rules/order", async (c) => {
  const { ids } = await bodyOf(c);
  if (!Array.isArray(ids) || ids.length === 0) return c.json(refuse("Which order?"), 409);
  return change(c, async (client, p) => {
    /* The whole list or nothing: a rule somebody added or removed meanwhile is not lost in it. */
    const now = (await allRules(client, p.id)).map((r) => r.id).sort();
    if (JSON.stringify(ids.map(String).sort()) !== JSON.stringify(now)) {
      return refuse("The rules changed since you looked. Nothing was moved: look again.");
    }
    await client.query(
      `update rate_rules set position = x.ord
         from unnest($2::uuid[]) with ordinality x(id, ord)
        where rate_rules.id = x.id and rate_rules.hotel_id = $1`, [p.id, ids]);
    return { ok: true };
  });
});

ruleRoutes.post("/:code/revenue/rules", async (c) => {
  const body = await bodyOf(c);
  return change(c, async (client, p, staffId) => {
    const r = await read(client, p, body);
    if (typeof r === "string") return refuse(r);
    await client.query(
      `insert into rate_rules
         (hotel_id, set_by, position, name, kind, months, weekdays, date_from, date_to, occ_from, occ_to,
          days_from, days_to, room_type_ids, change, unit, floor_rate, ceiling_rate)
       select $1, $2, coalesce(max(position), 0) + 1, $3, $4, $5::smallint[], $6::smallint[], $7::date, $8::date,
              $9::smallint, $10::smallint, $11::smallint, $12::smallint, $13::uuid[], $14::numeric, $15, $16::numeric, $17::numeric
         from rate_rules where hotel_id = $1`, [p.id, staffId, ...values(r)]);
    return { ok: true };
  });
});

ruleRoutes.put(`/:code/revenue/rules/${ID}`, async (c) => {
  const body = await bodyOf(c);
  return change(c, async (client, p, staffId) => {
    const r = await read(client, p, body);
    if (typeof r === "string") return refuse(r);
    const { rowCount } = await client.query(
      `update rate_rules set
         set_by = $3, set_at = now(), name = $4, kind = $5, months = $6::smallint[], weekdays = $7::smallint[],
         date_from = $8::date, date_to = $9::date, occ_from = $10::smallint, occ_to = $11::smallint,
         days_from = $12::smallint, days_to = $13::smallint, room_type_ids = $14::uuid[],
         change = $15::numeric, unit = $16, floor_rate = $17::numeric, ceiling_rate = $18::numeric
       where hotel_id = $1 and id = $2::uuid`, [p.id, c.req.param("id"), staffId, ...values(r)]);
    return rowCount ? { ok: true } : refuse("That rule is gone: somebody removed it.");
  });
});

ruleRoutes.delete(`/:code/revenue/rules/${ID}`, async (c) =>
  change(c, async (client, p) => {
    const { rowCount } = await client.query(
      "delete from rate_rules where hotel_id = $1 and id = $2::uuid", [p.id, c.req.param("id")]);
    return rowCount ? { ok: true } : refuse("That rule is gone already.");
  }));
