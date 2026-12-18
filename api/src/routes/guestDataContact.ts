import { Hono } from "hono";
import { withSession } from "../auth.ts";
import { emailProblem, phoneProblem } from "../validate.ts";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS' DATA PROTECTION CONTACT (the owner's D14-30, K-12;
   DPDP Act s.8(9), Rules r.9)

     GET  /api/hotels/:code/data-protection-contact   whoever works here
     PUT  /api/hotels/:code/data-protection-contact   the owner or an administrator
     PUT  /api/hotels/:code/new-guest-id-rules        { on }: the owner, the GM or
                                                      an Admin at this hotel

   ONE FOR THE GROUP: the company that runs the hotels answers for guests'
   data, and the privacy notice's draft names its contact under the company
   (docs/go-live/privacy-notice-draft.md, "Who we are"). Kept on
   group_settings (migration 338) and shown on the guest's page beside the
   privacy notice (the opening answer's `dataContact`); nothing while all
   three are blank. A key sent blank clears it; a key not sent stays.

   THE NEW GUEST ID RULES (the owner's D18-2, migration 344): one switch per
   hotel, on the same Settings page, off until the owner switches it on after
   the lawyer's review. app.set_new_guest_id_rules is the guard
   (app.manages_hotel: the owner, the GM or an Admin at this hotel, or a
   group administrator); nobody else's press changes anything.
   ══════════════════════════════════════════════════════════════════ */

export const dataContactDesk = new Hono<{ Variables: { subject: string } }>();

const FIELDS = [
  ["name", "data_contact_name", 80],
  ["email", "data_contact_email", 120],
  ["phone", "data_contact_phone", 40],
] as const;

export const ONLY_OWNER_ADMIN = "Only the owner or an administrator sets the data protection contact.";

const HERE = "select 1 from hotels where code = upper($1) and id in (select app.auth_hotel_ids())";
export const ID_RULES_REFUSED = "Only the owner, the GM or an administrator switches the new guest ID rules.";

/* The owner or an administrator at any hotel, or a group administrator:
   194's app.keeps_amenities() is exactly those people. */
const ownerOrAdmin = "select app.keeps_amenities() as ok";

dataContactDesk.get("/:code/data-protection-contact", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    if (!(await client.query(HERE, [c.req.param("code")])).rowCount) return null;
    const { rows } = await client.query<{ name: string | null; email: string | null; phone: string | null }>(
      `select data_contact_name as name, data_contact_email as email, data_contact_phone as phone
         from group_settings`);
    const may = await client.query<{ ok: boolean }>(ownerOrAdmin);
    const rules = await client.query<{ on: boolean; may: boolean }>(
      "select new_guest_id_rules as on, app.manages_hotel(id) as may from hotels where code = upper($1)",
      [c.req.param("code")]);
    return {
      ...(rows[0] ?? { name: null, email: null, phone: null }), mayChange: may.rows[0]?.ok === true,
      newGuestIdRules: rules.rows[0]?.on === true, mayChangeIdRules: rules.rows[0]?.may === true,
    };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

dataContactDesk.put("/:code/data-protection-contact", async (c) => {
  const input = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const set: [column: string, value: string | null][] = [];
  for (const [key, column, most] of FIELDS) {
    if (input[key] === undefined) continue;
    const value = typeof input[key] === "string" ? (input[key] as string).trim() : "";
    const wrong = value.length > most ? `That is ${value.length} characters. The most is ${most}.`
      : key === "email" ? emailProblem(value)
      : key === "phone" ? phoneProblem(value)
      : null;
    if (wrong) return c.json({ ok: false, reason: wrong }, 409);
    set.push([column, value || null]);
  }
  const done = await withSession(c.get("subject"), async (client) => {
    if (!(await client.query(HERE, [c.req.param("code")])).rowCount) return 404 as const;
    /* Asked before the write: a refusal below it would keep it (MEMORY 243). */
    if ((await client.query<{ ok: boolean }>(ownerOrAdmin)).rows[0]?.ok !== true) return 403 as const;
    if (set.length) {
      await client.query(
        `insert into group_settings (id, changed_by) values (1, app.current_user_id())
         on conflict (id) do nothing`);
      /* The column names are this file's own (FIELDS), never the caller's. */
      await client.query(
        `update group_settings set ${set.map(([col], i) => `${col} = $${i + 1}`).join(", ")},
                changed_by = app.current_user_id(), changed_at = now()
          where id = 1`, set.map(([, v]) => v));
    }
    return 200 as const;
  });
  if (done === 404) return c.json({ error: "No such property." }, 404);
  if (done === 403) return c.json({ ok: false, reason: ONLY_OWNER_ADMIN }, 403);
  return c.json({ ok: true });
});

dataContactDesk.put("/:code/new-guest-id-rules", async (c) => {
  const input = await c.req.json<{ on?: unknown }>().catch(() => ({}) as { on?: unknown });
  if (typeof input.on !== "boolean") return c.json({ ok: false, reason: "The switch is on or off." }, 409);
  const done = await withSession(c.get("subject"), async (client) => {
    const { rows } = await client.query<{ ok: boolean }>(
      `select app.set_new_guest_id_rules(id, $2) as ok from hotels
        where code = upper($1) and id in (select app.auth_hotel_ids())`, [c.req.param("code"), input.on]);
    return rows[0] ? (rows[0].ok ? 200 as const : 403 as const) : 404 as const;
  });
  if (done === 404) return c.json({ error: "No such property." }, 404);
  if (done === 403) return c.json({ ok: false, reason: ID_RULES_REFUSED }, 403);
  return c.json({ ok: true });
});
