import { Hono } from "hono";
import type { Context } from "hono";
import { withSession } from "../../auth.ts";
import { businessDateFor } from "../../businessDate.ts";
import type { PoolClient as Client } from "pg";

/* ══════════════════════════════════════════════════════════════════
   LINEN TO AN OUTSIDE LAUNDRY AND BACK (release 44, migration 325)

   Beside the dockets in laundry.ts, never inside them: those are a bag
   counted for a guest or the hotel and priced in rupees; this is linen
   counted by store item, sent on a numbered note, received in parts, and
   billed by the laundry at a rate agreed per item.

   WHO MAY: housekeeping and its managers (the owner, an administrator,
   the GM, the hotel manager, housekeeping). Reception holds the `laundry`
   grant for guests' bags and is NOT let in here: the route says so, in
   words, and roleGate.ts calls these routes `own`.

   MONEY IS PAISE, A WHOLE NUMBER. The door takes and gives integers.
   A blank rate is refused, never stored as zero.

   NOTHING MOVES STOCK. The linen items are the store's (read here, never
   written); what is out at a laundry is counted on these notes only.

   CLOSED SHORT (migration 337): linen that will not come back is closed
   on its line with how many, why, who and when - a row of its own, never
   an edit. Still out is sent - back - closed short
   (`app.laundry_line_still_out`). A bill is still checked against what came
   back, so a piece closed short is never billed as returned.
   ══════════════════════════════════════════════════════════════════ */

export const outside = new Hono<{ Variables: { subject: string } }>();

type Ctx = Context<{ Variables: { subject: string } }>;

/** Housekeeping and the people who run it. */
export const LINEN_ROLES: readonly string[] = ["owner", "admin", "gm", "hotel_manager", "housekeeping"];
const NOT_YOURS =
  "Linen to an outside laundry is for housekeeping, the hotel manager, the general "
  + "manager, an administrator or the owner. Ask one of them.";

const refuse = (reason: string) => ({ ok: false as const, reason });
const MAX_QTY = 100000;

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = $1", [code.toUpperCase()]);
  return rows[0]?.id ?? null;
}

/** The signed-in person's role here; `owner` for a group administrator. */
async function roleAt(client: Client, hotelId: string): Promise<string | null> {
  const { rows } = await client.query<{ role: string | null }>(
    `select case
              when exists (select 1 from staff s where s.id = app.current_user_id()
                              and s.is_active and s.is_group_admin) then 'owner'
              else (select sh.role from staff_hotels sh join staff s on s.id = sh.staff_id
                     where sh.staff_id = app.current_user_id() and sh.hotel_id = $1
                       and s.is_active limit 1)
            end as role`, [hotelId]);
  return rows[0]?.role ?? null;
}

/** Runs `fn` for a person allowed here. A table's own refusal (23514) becomes
    a sentence, and rolls the whole thing back - nothing half-written. */
async function door<T>(
  c: Ctx, fn: (client: Client, hotelId: string) => Promise<T>,
) {
  try {
    const result = await withSession(c.get("subject"), async (client) => {
      const hotelId = await hotelFor(client, c.req.param("code")!);
      if (!hotelId) return null;
      const role = await roleAt(client, hotelId);
      if (!role || !LINEN_ROLES.includes(role)) return { forbidden: true as const };
      return fn(client, hotelId);
    });
    if (result === null) return c.json({ error: "No such property." }, 404);
    if (result && typeof result === "object" && "forbidden" in result) {
      return c.json(refuse(NOT_YOURS), 403);
    }
    const r = result as { ok?: boolean };
    return c.json(result, r.ok === false ? 409 : 200);
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e.code === "23514" && e.message) return c.json(refuse(e.message), 409);
    if (e.code === "23505") return c.json(refuse("That is already there."), 409);
    throw error;
  }
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A count typed by a person: a whole number from 1. */
const countOf = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= MAX_QTY ? v : null;
/** Whole paise, above zero. Anything else - blank, 0, 12.5 - is no rate. */
const paiseOf = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 100_000_000 ? v : null;
const dateOf = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;

const num = (v: unknown) => Number(v);


/* ══════════════════════════════════════════════════════════════════
   THE LAUNDRIES, AND THE RATE EACH AGREED PER ITEM
   ══════════════════════════════════════════════════════════════════ */

outside.get("/:code/laundry/outside/laundries", (c) => door(c, async (client, hotelId) => {
  const { rows: laundries } = await client.query(
    `select id::text, name, phone, is_active as "isActive"
       from outside_laundries where hotel_id = $1
      order by is_active desc, lower(name)`, [hotelId]);
  const { rows: rates } = await client.query(
    `select laundry_id::text as "laundryId", stock_item_id::text as "itemId",
            si.name as "itemName", r.rate_paise::float8 as "ratePaise"
       from outside_laundry_rates r join stock_items si on si.id = r.stock_item_id
      where r.hotel_id = $1 order by lower(si.name)`, [hotelId]);
  /* Linen is the store's item list: Housekeeping or linen where the store
     keeps it so, else every active item - a hotel that never grouped its
     linen still has to be able to send it. */
  const { rows: all } = await client.query<{ id: string; name: string; unit: string; linen: boolean }>(
    `select id::text, name, unit,
            (coalesce(category, '') ~* '(housekeep|linen|laundry)') as linen
       from stock_items where hotel_id = $1 and is_active order by lower(name)`, [hotelId]);
  const linen = all.some((i) => i.linen) ? all.filter((i) => i.linen) : all;
  return {
    laundries: laundries.map((l) => ({ ...l, rates: rates.filter((r) => r.laundryId === l.id) })),
    items: linen.map(({ id, name, unit }) => ({ id, name, unit })),
  };
}));

outside.post("/:code/laundry/outside/laundries", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as { name?: string; phone?: string };
  const name = input.name?.trim();
  if (!name) return refuse("A laundry needs a name.");
  try {
    const { rows } = await client.query<{ id: string }>(
      `insert into outside_laundries (hotel_id, name, phone, created_by)
       values ($1, $2, $3, app.current_user_id()) returning id::text`,
      [hotelId, name, input.phone?.trim() || null]);
    return { ok: true as const, data: { id: rows[0]!.id } };
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return refuse(`${name} is already on the list.`);
    throw error;
  }
}));

/* Retire or bring back a laundry. Retiring is not deleting: its notes and
   bills stay, and it simply stops being offered for a new note. */
outside.post("/:code/laundry/outside/laundries/:id", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as { isActive?: boolean; phone?: string };
  const { rows } = await client.query(
    `update outside_laundries
        set is_active = coalesce($3::boolean, is_active),
            phone = case when $4::boolean then nullif(btrim($5), '') else phone end
      where hotel_id = $1 and id = $2::uuid returning id`,
    [hotelId, c.req.param("id"), input.isActive ?? null, input.phone !== undefined, input.phone ?? null]);
  return rows[0] ? { ok: true as const } : refuse("That laundry is not on this property's list.");
}));

outside.post("/:code/laundry/outside/laundries/:id/rates", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as { itemId?: string; ratePaise?: unknown };
  if (!input.itemId) return refuse("Choose the linen item.");
  const rate = paiseOf(input.ratePaise);
  if (rate === null) return refuse("Type the rate the laundry charges for one piece. A blank or zero rate is not a rate.");
  const { rows: mine } = await client.query(
    `select 1 from outside_laundries l, stock_items i
      where l.hotel_id = $1 and l.id = $2::uuid and i.hotel_id = $1 and i.id = $3::uuid`,
    [hotelId, c.req.param("id"), input.itemId]);
  if (!mine[0]) return refuse("That laundry or that item is not at this property.");
  await client.query(
    `insert into outside_laundry_rates (hotel_id, laundry_id, stock_item_id, rate_paise, updated_by)
     values ($1, $2::uuid, $3::uuid, $4, app.current_user_id())
     on conflict (laundry_id, stock_item_id)
     do update set rate_paise = excluded.rate_paise, updated_by = excluded.updated_by, updated_at = now()`,
    [hotelId, c.req.param("id"), input.itemId, rate]);
  return { ok: true as const };
}));


/* ══════════════════════════════════════════════════════════════════
   SENT TO LAUNDRY
   ══════════════════════════════════════════════════════════════════ */

const NOTE_FIELDS = `
  n.id::text, n.number, n.status, n.notes, n.sent_on::text as "sentOn",
  n.laundry_id::text as "laundryId", l.name as laundry,
  (select coalesce(sum(sl.quantity), 0)::int from laundry_sent_lines sl where sl.note_id = n.id) as sent,
  (select coalesce(sum(bl.quantity), 0)::int from laundry_back_lines bl
     join laundry_sent_lines sl on sl.id = bl.sent_line_id where sl.note_id = n.id) as back,
  (select coalesce(sum(sh.quantity), 0)::int from laundry_short_lines sh
     join laundry_sent_lines sl on sl.id = sh.sent_line_id where sl.note_id = n.id) as short`;

outside.get("/:code/laundry/outside/sent", (c) => door(c, async (client, hotelId) => {
  const { rows } = await client.query(
    `select ${NOTE_FIELDS}
       from laundry_sent_notes n join outside_laundries l on l.id = n.laundry_id
      where n.hotel_id = $1 order by n.sent_on desc, n.number desc limit 500`, [hotelId]);
  return {
    businessDate: await businessDateFor(client, hotelId),
    notes: rows.map((r) => ({ ...r, pending: r.status === "cancelled" ? 0 : r.sent - r.back - r.short })),
  };
}));

outside.post("/:code/laundry/outside/sent", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as {
    laundryId?: string; notes?: string; lines?: Array<{ itemId?: string; quantity?: unknown }>;
  };
  if (!input.laundryId) return refuse("Choose the laundry it is going to.");
  const { rows: l } = await client.query<{ is_active: boolean }>(
    "select is_active from outside_laundries where hotel_id = $1 and id = $2::uuid",
    [hotelId, input.laundryId]);
  if (!l[0]) return refuse("That laundry is not on this property's list.");
  if (!l[0].is_active) return refuse("That laundry is no longer used. Bring it back on the list first.");

  const lines = input.lines ?? [];
  if (!lines.length) return refuse("A note needs at least one linen item on it.");
  const seen = new Set<string>();
  const picked: Array<{ itemId: string; quantity: number; name: string }> = [];
  for (const line of lines) {
    const q = countOf(line.quantity);
    if (!line.itemId || q === null) return refuse("Every line needs a linen item and a count of one or more.");
    if (seen.has(line.itemId)) return refuse("An item is on the note twice. Put it on one line.");
    seen.add(line.itemId);
    const { rows } = await client.query<{ name: string }>(
      "select name from stock_items where hotel_id = $1 and id = $2::uuid and is_active",
      [hotelId, line.itemId]);
    if (!rows[0]) return refuse("One of those items is not on this property's store list.");
    picked.push({ itemId: line.itemId, quantity: q, name: rows[0].name });
  }

  const sentOn = await businessDateFor(client, hotelId);
  const { rows: made } = await client.query<{ id: string; number: string }>(
    `insert into laundry_sent_notes (hotel_id, laundry_id, number, sent_on, notes, created_by)
     values ($1, $2::uuid, app.next_laundry_sent_number($1), $3::date, $4, app.current_user_id())
     returning id::text, number`,
    [hotelId, input.laundryId, sentOn, input.notes?.trim() || null]);
  for (const p of picked) {
    await client.query(
      `insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
       values ($1, $2::uuid, $3::uuid, $4, $5)`,
      [hotelId, made[0]!.id, p.itemId, p.name, p.quantity]);
  }
  return { ok: true as const, data: made[0]! };
}));

outside.get("/:code/laundry/outside/sent/:id", (c) => door(c, async (client, hotelId) => {
  const { rows } = await client.query(
    `select ${NOTE_FIELDS}, app.hotel_clock(n.hotel_id, n.created_at) as "madeAt",
            l.phone as "laundryPhone", h.name as "hotelName"
       from laundry_sent_notes n
       join outside_laundries l on l.id = n.laundry_id
       join hotels h on h.id = n.hotel_id
      where n.hotel_id = $1 and n.id = $2::uuid`, [hotelId, c.req.param("id")]);
  const note = rows[0];
  if (!note) return refuse("No such note.");
  const { rows: lines } = await client.query(
    `select sl.id::text, sl.item_name as "itemName", sl.quantity as sent,
            coalesce((select sum(bl.quantity) from laundry_back_lines bl where bl.sent_line_id = sl.id), 0)::int as back,
            app.laundry_line_still_out(sl.id) as pending
       from laundry_sent_lines sl where sl.note_id = $1::uuid order by lower(sl.item_name)`,
    [c.req.param("id")]);
  const { rows: receipts } = await client.query(
    `select b.id::text, b.number, b.received_on::text as "receivedOn", b.notes,
            b.bill_id is not null as billed,
            (select json_agg(json_build_object('itemName', sl.item_name, 'quantity', bl.quantity)
                             order by lower(sl.item_name))
               from laundry_back_lines bl join laundry_sent_lines sl on sl.id = bl.sent_line_id
              where bl.back_note_id = b.id) as lines
       from laundry_back_notes b where b.sent_note_id = $1::uuid order by b.number`,
    [c.req.param("id")]);
  const { rows: shorts } = await client.query(
    `select sh.id::text, sl.item_name as "itemName", sh.quantity, sh.reason,
            app.colleague_name(sh.created_by, sh.hotel_id) as "by", app.hotel_clock(sh.hotel_id, sh.created_at) as "at"
       from laundry_short_lines sh join laundry_sent_lines sl on sl.id = sh.sent_line_id
      where sl.note_id = $1::uuid order by sh.created_at`,
    [c.req.param("id")]);
  return {
    ok: true as const,
    data: {
      ...note,
      pending: note.status === "cancelled" ? 0 : note.sent - note.back - note.short,
      lines: lines.map((x) => ({ ...x, short: x.sent - x.back - x.pending })),
      receipts, shorts,
    },
  };
}));

outside.post("/:code/laundry/outside/sent/:id/cancel", (c) => door(c, async (client, hotelId) => {
  /* The table refuses the cancel when any linen has come back. */
  const { rows } = await client.query(
    `update laundry_sent_notes set status = 'cancelled'
      where hotel_id = $1 and id = $2::uuid and status = 'open' returning id`,
    [hotelId, c.req.param("id")]);
  return rows[0] ? { ok: true as const } : refuse("That note is not open.");
}));

/* Back from laundry, against a note: counts per item. A line left out or at
   0 stays pending; more than is still out is refused (the table too). */
outside.post("/:code/laundry/outside/sent/:id/back", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as {
    notes?: string; lines?: Array<{ lineId?: string; quantity?: unknown }>;
  };
  const { rows: n } = await client.query<{ status: string }>(
    "select status from laundry_sent_notes where hotel_id = $1 and id = $2::uuid",
    [hotelId, c.req.param("id")]);
  if (!n[0]) return refuse("No such note.");
  if (n[0].status === "cancelled") return refuse("That note was cancelled, so nothing can come back against it.");

  const counted = (input.lines ?? []).filter((l) => l.quantity !== undefined && l.quantity !== 0 && l.quantity !== null);
  if (!counted.length) return refuse("Say how many of at least one item have come back.");
  const wanted: Array<{ lineId: string; quantity: number }> = [];
  for (const l of counted) {
    const q = countOf(l.quantity);
    if (!l.lineId || q === null) return refuse("Every count is a whole number, one or more.");
    const { rows } = await client.query<{ item_name: string; out: number }>(
      `select sl.item_name, app.laundry_line_still_out(sl.id) as out
         from laundry_sent_lines sl where sl.id = $1::uuid and sl.note_id = $2::uuid`,
      [l.lineId, c.req.param("id")]);
    if (!rows[0]) return refuse("That item is not on this note.");
    const out = rows[0].out;
    if (q > out) {
      return refuse(`${rows[0].item_name}: ${q} came back but only ${out} ${out === 1 ? "is" : "are"} still out.`);
    }
    wanted.push({ lineId: l.lineId, quantity: q });
  }

  const receivedOn = await businessDateFor(client, hotelId);
  const { rows: made } = await client.query<{ id: string; number: string }>(
    `insert into laundry_back_notes (hotel_id, sent_note_id, number, received_on, notes, created_by)
     values ($1, $2::uuid, app.next_laundry_back_number($1), $3::date, $4, app.current_user_id())
     returning id::text, number`,
    [hotelId, c.req.param("id"), receivedOn, input.notes?.trim() || null]);
  for (const w of wanted) {
    await client.query(
      `insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity)
       values ($1, $2::uuid, $3::uuid, $4)`,
      [hotelId, made[0]!.id, w.lineId, w.quantity]);
  }
  const { rows: [left] } = await client.query<{ pending: string }>(
    `select coalesce(sum(app.laundry_line_still_out(sl.id)), 0)::text as pending
       from laundry_sent_lines sl where sl.note_id = $1::uuid`, [c.req.param("id")]);
  return { ok: true as const, data: { ...made[0]!, pending: Number(left!.pending) } };
}));

/* Close short: these will not come back. How many (at most what is still
   out), and why - both required, as the Store asks why an ask is closed.
   Who and when are the row's. The table refuses the same, under a lock. */
outside.post("/:code/laundry/outside/sent/:id/short", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as { lineId?: string; quantity?: unknown; reason?: string };
  const reason = input.reason?.trim() ?? "";
  const q = countOf(input.quantity);
  if (!input.lineId) return refuse("Choose the linen item.");
  if (q === null) return refuse("How many will not come back? A whole number, one or more.");
  if (!reason) return refuse("Say why they will not come back.");
  if (reason.length > 300) return refuse("A reason is 300 letters at most.");
  const { rows } = await client.query<{ item_name: string; out: number; status: string }>(
    `select sl.item_name, app.laundry_line_still_out(sl.id) as out, n.status
       from laundry_sent_lines sl join laundry_sent_notes n on n.id = sl.note_id
      where n.hotel_id = $1 and n.id = $2::uuid and sl.id = $3::uuid`,
    [hotelId, c.req.param("id"), input.lineId]);
  if (!rows[0]) return refuse("That item is not on this note.");
  if (rows[0].status === "cancelled") return refuse("That note was cancelled, so nothing on it is closed short.");
  if (q > rows[0].out) {
    return refuse(`${rows[0].item_name}: only ${rows[0].out} ${rows[0].out === 1 ? "is" : "are"} still out.`);
  }
  await client.query(
    `insert into laundry_short_lines (hotel_id, sent_line_id, quantity, reason, created_by)
     values ($1, $2::uuid, $3, $4, app.current_user_id())`,
    [hotelId, input.lineId, q, reason]);
  return { ok: true as const };
}));


/* ══════════════════════════════════════════════════════════════════
   PENDING, AND THE REPORT
   ══════════════════════════════════════════════════════════════════ */

outside.get("/:code/laundry/outside/pending", (c) => door(c, async (client, hotelId) => {
  const today = await businessDateFor(client, hotelId);
  const { rows } = await client.query(
    `select * from (
       select n.id::text as "noteId", n.number, n.sent_on::text as "sentOn", l.name as laundry,
              sl.item_name as "itemName", sl.quantity as sent,
              app.laundry_line_still_out(sl.id) as pending,
              ($2::date - n.sent_on) as "daysOut"
         from laundry_sent_lines sl
         join laundry_sent_notes n on n.id = sl.note_id and n.status = 'open'
         join outside_laundries l on l.id = n.laundry_id
        where sl.hotel_id = $1) p
      where pending > 0 order by "sentOn", number, lower("itemName")`, [hotelId, today]);
  const byItem = new Map<string, { laundry: string; itemName: string; pending: number }>();
  for (const r of rows) {
    const k = `${r.laundry}\u0000${r.itemName}`;
    const e = byItem.get(k) ?? { laundry: r.laundry, itemName: r.itemName, pending: 0 };
    e.pending += r.pending;
    byItem.set(k, e);
  }
  return { today, rows, totals: [...byItem.values()] };
}));

/** What was sent, came back and was billed, over any From-To. Each is counted
    on its own date: sent on the note's, back on the receipt's, billed on the
    bill's. Cancelled notes are left out. Paise, whole. */
outside.get("/:code/laundry/outside/report", (c) => door(c, async (client, hotelId) => {
  const from = dateOf(c.req.query("from")); const to = dateOf(c.req.query("to"));
  if (!from || !to) return refuse("Choose the From and To dates.");
  if (from > to) return refuse("The From date is after the To date.");
  const { rows } = await client.query(
    `with s as (
       select n.laundry_id, sl.stock_item_id, sl.item_name, sum(sl.quantity)::int as sent
         from laundry_sent_lines sl join laundry_sent_notes n on n.id = sl.note_id
        where sl.hotel_id = $1 and n.status = 'open' and n.sent_on between $2::date and $3::date
        group by 1, 2, 3),
     b as (
       select n.laundry_id, sl.stock_item_id, sl.item_name, sum(bl.quantity)::int as back
         from laundry_back_lines bl
         join laundry_back_notes r on r.id = bl.back_note_id
         join laundry_sent_lines sl on sl.id = bl.sent_line_id
         join laundry_sent_notes n on n.id = sl.note_id
        where bl.hotel_id = $1 and r.received_on between $2::date and $3::date
        group by 1, 2, 3),
     d as (
       select bi.laundry_id, bl.stock_item_id, bl.item_name,
              sum(bl.qty_billed)::int as qty, sum(bl.amount_paise)::float8 as paise
         from laundry_bill_lines bl join laundry_bills bi on bi.id = bl.bill_id
        where bl.hotel_id = $1 and bi.bill_date between $2::date and $3::date
        group by 1, 2, 3),
     k as (select laundry_id, stock_item_id, item_name from s
           union select laundry_id, stock_item_id, item_name from b
           union select laundry_id, stock_item_id, item_name from d)
     select l.name as laundry, k.item_name as "itemName",
            coalesce(s.sent, 0) as sent, coalesce(b.back, 0) as back,
            coalesce(d.qty, 0) as "billedQty", coalesce(d.paise, 0) as "billedPaise"
       from k join outside_laundries l on l.id = k.laundry_id
       left join s using (laundry_id, stock_item_id)
       left join b using (laundry_id, stock_item_id)
       left join d using (laundry_id, stock_item_id)
      order by lower(l.name), lower(k.item_name)`, [hotelId, from, to]);
  return {
    from, to, rows,
    totals: {
      sent: rows.reduce((a, r) => a + r.sent, 0),
      back: rows.reduce((a, r) => a + r.back, 0),
      billedQty: rows.reduce((a, r) => a + r.billedQty, 0),
      billedPaise: rows.reduce((a, r) => a + num(r.billedPaise), 0),
    },
  };
}));


/* ══════════════════════════════════════════════════════════════════
   THE LAUNDRY'S BILL, AGAINST WHAT CAME BACK
   ══════════════════════════════════════════════════════════════════ */

interface BillLine {
  itemName: string; qtyBilled: number; ratePaise: number;
  agreedRatePaise: number | null; qtyCameBack: number;
}

/** What differs, in words - the screen shows these sentences as they are. */
export function differencesOf(lines: BillLine[], cameBackNotBilled: Array<{ itemName: string; quantity: number }>): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (l.qtyCameBack === 0) {
      out.push(`${l.itemName}: billed for ${l.qtyBilled}, but none came back on these receipts.`);
    } else if (l.qtyBilled > l.qtyCameBack) {
      const x = l.qtyBilled - l.qtyCameBack;
      out.push(`${l.itemName}: billed for ${l.qtyBilled}, but ${l.qtyCameBack} came back - ${x} more than came back.`);
    } else if (l.qtyBilled < l.qtyCameBack) {
      const x = l.qtyCameBack - l.qtyBilled;
      out.push(`${l.itemName}: ${l.qtyCameBack} came back but ${l.qtyBilled} billed - ${x} not on the bill.`);
    }
    if (l.agreedRatePaise === null) {
      out.push(`${l.itemName}: no rate was agreed for this laundry, so the ${inr(l.ratePaise)} cannot be checked.`);
    } else if (l.ratePaise > l.agreedRatePaise) {
      out.push(`${l.itemName}: billed at ${inr(l.ratePaise)} a piece, agreed ${inr(l.agreedRatePaise)} - ${inr(l.ratePaise - l.agreedRatePaise)} more a piece.`);
    } else if (l.ratePaise < l.agreedRatePaise) {
      out.push(`${l.itemName}: billed at ${inr(l.ratePaise)} a piece, agreed ${inr(l.agreedRatePaise)} - ${inr(l.agreedRatePaise - l.ratePaise)} less a piece.`);
    }
  }
  for (const m of cameBackNotBilled) {
    out.push(`${m.itemName}: ${m.quantity} came back and it is not on the bill.`);
  }
  return out;
}

/** What the agreed rates make of what came back; an item with no agreed rate
    cannot be valued, and the sum then says so rather than leaving it out. */
export function expectedPaise(lines: BillLine[]): { paise: number; complete: boolean } {
  let paise = 0; let complete = true;
  for (const l of lines) {
    if (l.agreedRatePaise === null) { complete = false; continue; }
    paise += l.qtyCameBack * l.agreedRatePaise;
  }
  return { paise, complete };
}

/** The receipts of one laundry that no bill has taken, with their items. */
outside.get("/:code/laundry/outside/unbilled", (c) => door(c, async (client, hotelId) => {
  const laundryId = c.req.query("laundryId");
  if (!laundryId) return refuse("Choose the laundry.");
  const { rows: receipts } = await client.query(
    `select b.id::text, b.number, b.received_on::text as "receivedOn", n.number as "noteNumber",
            (select json_agg(json_build_object('itemId', sl.stock_item_id, 'itemName', sl.item_name, 'quantity', bl.quantity)
                             order by lower(sl.item_name))
               from laundry_back_lines bl join laundry_sent_lines sl on sl.id = bl.sent_line_id
              where bl.back_note_id = b.id) as lines
       from laundry_back_notes b join laundry_sent_notes n on n.id = b.sent_note_id
      where b.hotel_id = $1 and n.laundry_id = $2::uuid and b.bill_id is null
      order by b.number`, [hotelId, laundryId]);
  const { rows: rates } = await client.query(
    `select stock_item_id::text as "itemId", rate_paise::float8 as "ratePaise"
       from outside_laundry_rates where hotel_id = $1 and laundry_id = $2::uuid`, [hotelId, laundryId]);
  return { receipts, rates };
}));

outside.post("/:code/laundry/outside/bills", (c) => door(c, async (client, hotelId) => {
  const input = (await c.req.json().catch(() => ({}))) as {
    laundryId?: string; billNumber?: string; billDate?: string; notes?: string;
    receiptIds?: string[]; lines?: Array<{ itemId?: string; qtyBilled?: unknown; ratePaise?: unknown }>;
  };
  const number = input.billNumber?.trim();
  if (!input.laundryId) return refuse("Choose the laundry that sent the bill.");
  if (!number) return refuse("Type the bill's number as the laundry wrote it.");
  const billDate = dateOf(input.billDate);
  if (!billDate) return refuse("Choose the date on the bill.");
  const receiptIds = [...new Set(input.receiptIds ?? [])];
  if (!receiptIds.length) return refuse("Tick at least one receipt of linen that came back, for this bill to be checked against.");
  const lines = input.lines ?? [];
  if (!lines.length) return refuse("The bill needs at least one line.");

  const parsed: Array<{ itemId: string; qty: number; rate: number }> = [];
  const seen = new Set<string>();
  for (const l of lines) {
    const q = countOf(l.qtyBilled); const r = paiseOf(l.ratePaise);
    if (!l.itemId || q === null) return refuse("Every line of the bill needs an item and a count of one or more.");
    if (r === null) return refuse("Every line needs the rate the laundry billed. A blank or zero rate is not a rate.");
    if (seen.has(l.itemId)) return refuse("An item is on the bill twice. Put it on one line.");
    seen.add(l.itemId);
    parsed.push({ itemId: l.itemId, qty: q, rate: r });
  }

  const { rows: lau } = await client.query(
    "select 1 from outside_laundries where hotel_id = $1 and id = $2::uuid", [hotelId, input.laundryId]);
  if (!lau[0]) return refuse("That laundry is not on this property's list.");

  /* What came back on the ticked receipts, per item - worked out here, never
     taken from the screen. Only unbilled receipts of THIS laundry count. */
  const { rows: cameBack } = await client.query<{ item_id: string; item_name: string; qty: number }>(
    `select sl.stock_item_id::text as item_id, sl.item_name, sum(bl.quantity)::int as qty
       from laundry_back_lines bl
       join laundry_back_notes b on b.id = bl.back_note_id
       join laundry_sent_notes n on n.id = b.sent_note_id
       join laundry_sent_lines sl on sl.id = bl.sent_line_id
      where b.hotel_id = $1 and b.id = any($2::uuid[]) and b.bill_id is null and n.laundry_id = $3::uuid
      group by 1, 2`, [hotelId, receiptIds, input.laundryId]);
  const { rows: counted } = await client.query<{ n: string }>(
    `select count(*)::text as n from laundry_back_notes b join laundry_sent_notes n on n.id = b.sent_note_id
      where b.hotel_id = $1 and b.id = any($2::uuid[]) and b.bill_id is null and n.laundry_id = $3::uuid`,
    [hotelId, receiptIds, input.laundryId]);
  if (Number(counted[0]!.n) !== receiptIds.length) {
    return refuse("One of those receipts is already on a bill, or is from another laundry.");
  }

  const { rows: rates } = await client.query<{ item_id: string; rate: string }>(
    `select stock_item_id::text as item_id, rate_paise::text as rate
       from outside_laundry_rates where hotel_id = $1 and laundry_id = $2::uuid`, [hotelId, input.laundryId]);
  const { rows: names } = await client.query<{ id: string; name: string }>(
    `select id::text, name from stock_items where hotel_id = $1 and id = any($2::uuid[])`,
    [hotelId, parsed.map((p) => p.itemId)]);
  if (names.length !== parsed.length) return refuse("One of those items is not on this property's store list.");

  const { rows: made } = await client.query<{ id: string }>(
    `insert into laundry_bills (hotel_id, laundry_id, bill_number, bill_date, notes, created_by)
     values ($1, $2::uuid, $3, $4::date, $5, app.current_user_id()) returning id::text`,
    [hotelId, input.laundryId, number, billDate, input.notes?.trim() || null]);
  const billId = made[0]!.id;
  for (const p of parsed) {
    await client.query(
      `insert into laundry_bill_lines
         (hotel_id, bill_id, stock_item_id, item_name, qty_billed, rate_paise, agreed_rate_paise, qty_came_back)
       values ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)`,
      [hotelId, billId, p.itemId, names.find((n) => n.id === p.itemId)!.name, p.qty, p.rate,
       rates.find((r) => r.item_id === p.itemId)?.rate ?? null,
       cameBack.find((x) => x.item_id === p.itemId)?.qty ?? 0]);
  }
  /* Linen that came back and is not on the bill at all has no line (a line
     is billed by definition); readBill says it in words from the receipts. */
  await client.query(
    "update laundry_back_notes set bill_id = $3::uuid where hotel_id = $1 and id = any($2::uuid[])",
    [hotelId, receiptIds, billId]);
  return { ok: true as const, data: { id: billId } };
}));

const BILL_FIELDS = `bi.id::text, bi.bill_number as "billNumber", bi.bill_date::text as "billDate", bi.notes,
  bi.laundry_id::text as "laundryId", l.name as laundry`;

async function readBill(client: Client, hotelId: string, id: string) {
  const { rows } = await client.query(
    `select ${BILL_FIELDS} from laundry_bills bi join outside_laundries l on l.id = bi.laundry_id
      where bi.hotel_id = $1 and bi.id = $2::uuid`, [hotelId, id]);
  if (!rows[0]) return null;
  const { rows: lines } = await client.query<{
    itemName: string; qtyBilled: number; ratePaise: number; agreedRatePaise: number | null;
    qtyCameBack: number; amountPaise: number; itemId: string;
  }>(
    `select stock_item_id::text as "itemId", item_name as "itemName", qty_billed as "qtyBilled",
            rate_paise::float8 as "ratePaise", agreed_rate_paise::float8 as "agreedRatePaise",
            qty_came_back as "qtyCameBack", amount_paise::float8 as "amountPaise"
       from laundry_bill_lines where bill_id = $1::uuid order by lower(item_name)`, [id]);
  /* Came back on this bill's receipts and left off the bill altogether. */
  const { rows: missing } = await client.query<{ itemName: string; quantity: number }>(
    `select sl.item_name as "itemName", sum(bl.quantity)::int as quantity
       from laundry_back_notes b
       join laundry_back_lines bl on bl.back_note_id = b.id
       join laundry_sent_lines sl on sl.id = bl.sent_line_id
      where b.bill_id = $1::uuid
        and sl.stock_item_id not in (select stock_item_id from laundry_bill_lines where bill_id = $1::uuid)
      group by 1 order by lower(sl.item_name)`, [id]);
  const billed = lines.reduce((a, l) => a + l.amountPaise, 0);
  const exp = expectedPaise(lines);
  const diffs = differencesOf(lines, missing);
  if (exp.complete && billed !== exp.paise) {
    diffs.push(billed > exp.paise
      ? `The bill comes to ${inr(billed)}; the agreed rates on what came back make ${inr(exp.paise)} - ${inr(billed - exp.paise)} more.`
      : `The bill comes to ${inr(billed)}; the agreed rates on what came back make ${inr(exp.paise)} - ${inr(exp.paise - billed)} less.`);
  }
  const { rows: receipts } = await client.query(
    `select b.number, b.received_on::text as "receivedOn" from laundry_back_notes b
      where b.bill_id = $1::uuid order by b.number`, [id]);
  return {
    ...rows[0], lines, receipts, billedPaise: billed,
    expectedPaise: exp.complete ? exp.paise : null,
    differences: diffs,
  };
}

outside.get("/:code/laundry/outside/bills", (c) => door(c, async (client, hotelId) => {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from laundry_bills where hotel_id = $1 order by bill_date desc, created_at desc limit 200", [hotelId]);
  const bills = [];
  for (const r of rows) bills.push(await readBill(client, hotelId, r.id));
  return { bills };
}));

outside.get("/:code/laundry/outside/bills/:id", (c) => door(c, async (client, hotelId) => {
  const bill = await readBill(client, hotelId, c.req.param("id"));
  return bill ? { ok: true as const, data: bill } : refuse("No such bill.");
}));
