import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { businessDateFor } from "../../businessDate.ts";

/* ══════════════════════════════════════════════════════════════════
   CASH DEPOSITS - the owner's D27-190 and D27-191, 30 September

   Every cash point counts out at its close and keeps a float; the rest is
   cash to deposit (app.cash_to_deposit, 163). Each morning the GM banks
   the days before and records each deposit: the day it banks, amount,
   date, bank, slip number and a photo of the slip (the shared attachments
   route, table `cash_deposits`). The owner or the accountant verifies.

   Per day: cash to deposit less what was deposited is the difference. It
   stays red until somebody who records explains it, and a red day takes no
   verification. Append-only: a wrong line is reversed by its own line, a
   verified one never.

   Who (D27-191): record, reverse and explain - the owner, an administrator
   and the GM (not the hotel manager); verify - the owner and the
   accountant only; see - all of those and the Viewer; not reception. No
   single grant in the matrix is exactly these, so the routes decide them
   (roleGate.ts `own`).

   A BANK HOLIDAY (the owner, 2 December): a deposit is day by day - one
   day's cash, its own slip - or collective: several days on one slip, one
   line per day under it, written together (POST .../cash-deposits/slip).
   A slip is reversed and verified whole. The cash and the deposits side by
   side: the cash reconciliation report (reports/builders/cashReconciliation.ts).
   ══════════════════════════════════════════════════════════════════ */

export const deposits = new Hono<{ Variables: { subject: string } }>();

const RECORD = ["owner", "admin", "gm"];
const VERIFY = ["owner", "finance"];
export const SEE = [...RECORD, "finance", "read_only"];

const refuse = (reason: string) => ({ ok: false as const, reason });

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

/* The person's role here, as the website reads it: a group administrator is
   the owner everywhere. A copy of accounting/routes.ts's (a service may not
   import another's insides; hoisting it is the master's). */
export async function roleAt(client: Client, hotelId: string): Promise<string | null> {
  const { rows } = await client.query<{ role: string | null }>(
    `select case
              when exists (select 1 from staff s
                            where s.id = app.current_user_id()
                              and s.is_active and s.is_group_admin)
              then 'owner'
              else (select sh.role
                      from staff_hotels sh
                      join staff s on s.id = sh.staff_id
                     where sh.staff_id = app.current_user_id()
                       and sh.hotel_id = $1
                       and s.is_active
                     limit 1)
            end as role`,
    [hotelId]);
  return rows[0]?.role ?? null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cents = (n: number) => Math.round(n * 100) / 100;

/* ONE SLIP, SEVERAL DAYS (the owner, 2 December: "if cash is not deposited
   for 3 days it shows as a collective"). A slip covering several days is one
   line per day, same slip number (163). The lines written together are one
   slip: one statement, one transaction, so they share who recorded them and
   `recorded_at` (a transaction's now()), which the database never lets
   change (app.cash_deposit_verified_once). That is the slip's key - no
   column of its own. A day-by-day deposit is a slip of one line. Reversals
   written together (one reason) are one batch the same way. */
const BATCH = `md5(concat_ws('|', d.reverses_id is null, d.recorded_by, d.recorded_at,
                             d.slip_no, d.bank, d.deposited_on, d.reason))`;

type SlipLine = {
  id: string; d: string; reversal: boolean; verified: boolean; reversed: boolean; photo: boolean;
};

/** Every line of the slip that line `id` is on, locked, oldest day first; just
    the line itself when it is a reversal. Empty: no such line here. */
async function slipOf(client: Client, hotelId: string, id: string): Promise<SlipLine[]> {
  const { rows } = await client.query<SlipLine>(
    `select x.id::text, x.business_date::text as d, x.reverses_id is not null as reversal,
            x.verified_at is not null as verified,
            exists (select 1 from cash_deposits r where r.reverses_id = x.id) as reversed,
            exists (select 1 from attachments a
                     where a.hotel_id = x.hotel_id and a.subject_table = 'cash_deposits'
                       and a.subject_id = x.id) as photo
       from cash_deposits d
       join cash_deposits x on x.hotel_id = d.hotel_id
        and (x.id = d.id
             or (d.reverses_id is null and x.reverses_id is null
                 and (x.recorded_by, x.recorded_at, x.slip_no, x.bank, x.deposited_on)
                   = (d.recorded_by, d.recorded_at, d.slip_no, d.bank, d.deposited_on)))
      where d.id = $1::uuid and d.hotel_id = $2
      order by x.business_date
      for update of x`,
    [id, hotelId]);
  return rows;
}

export interface DepositDay {
  date: string;
  /** Per cash point; null where a close kept no figure (unknown, not zero). */
  points: { point: string; amount: number | null }[];
  toDeposit: number | null;
  deposited: number;
  difference: number | null;
  explanation: { reason: string; by: string | null; at: string } | null;
  /** The difference is not nil and nobody has explained it since the day's last entry. */
  red: boolean;
}

/** Every closed business day with cash to deposit or a deposit on it, newest first. */
async function loadDays(client: Client, hotelId: string, today: string): Promise<DepositDay[]> {
  const { rows: pts } = await client.query<{ d: string; point: string; amount: string | null }>(
    `select business_date::text as d, point, amount::text
       from app.cash_to_deposit($1) where business_date < $2::date
      order by business_date desc, point = 'Front desk' desc, point`,
    [hotelId, today]);
  const { rows: sums } = await client.query<{ d: string; total: string }>(
    `select business_date::text as d, sum(amount)::text as total
       from cash_deposits where hotel_id = $1 group by business_date`,
    [hotelId]);
  /* An explanation counts for the entries made before it; a later deposit
     on the day asks again. */
  const { rows: notes } = await client.query<{
    d: string; reason: string; by: string | null; at: string; current: boolean;
  }>(
    `select distinct on (n.business_date)
            n.business_date::text as d, n.reason, coalesce(s.full_name, hp.full_name) as by,
            app.hotel_clock(n.hotel_id, n.recorded_at, 'DD Mon, HH24:MI') as at,
            n.recorded_at > coalesce((select max(x.recorded_at) from cash_deposits x
                                       where x.hotel_id = n.hotel_id
                                         and x.business_date = n.business_date),
                                     '-infinity') as current
       from cash_deposit_notes n
       left join staff s on s.id = n.recorded_by
       left join app.hotel_people($1) hp on hp.id = n.recorded_by
      where n.hotel_id = $1
      order by n.business_date, n.recorded_at desc`,
    [hotelId]);

  const dates = new Set([...pts.map((p) => p.d), ...sums.map((s) => s.d)]);
  const days: DepositDay[] = [];
  for (const date of [...dates].sort().reverse()) {
    const points = pts.filter((p) => p.d === date)
      .map((p) => ({ point: p.point, amount: p.amount === null ? null : Number(p.amount) }));
    const sum = sums.find((s) => s.d === date);
    /* The log starts from the release (D27-191): a day whose closes all kept
       no figure, with nothing deposited against it, is not listed. */
    if (!sum && points.every((p) => p.amount === null)) continue;
    const toDeposit = points.some((p) => p.amount === null)
      ? null : cents(points.reduce((s, p) => s + p.amount!, 0));
    const deposited = cents(Number(sum?.total ?? 0));
    /* A day with no cash and no deposit is not listed either. */
    if (!sum && toDeposit === 0) continue;
    const difference = toDeposit === null ? null : cents(toDeposit - deposited);
    const note = notes.find((n) => n.d === date);
    const explained = Boolean(note?.current);
    days.push({
      date, points, toDeposit, deposited, difference,
      explanation: note ? { reason: note.reason, by: note.by, at: note.at } : null,
      red: (difference === null || Math.abs(difference) >= 0.01) && !explained,
    });
  }
  return days;
}

const SLIPS_A_PAGE = 10;

deposits.get("/:code/cash-deposits", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const role = await roleAt(client, hotelId);
    if (!role || !SEE.includes(role)) {
      return refuse("Cash deposits are for the owner, an administrator, the general manager, "
        + "the accountant or a viewer.");
    }
    const today = await businessDateFor(client, hotelId);

    /* TEN SLIPS A PAGE, NEWEST FIRST (the owner, 3 December): only that page
       is read - a slip whole, every day on it, however many lines that is.
       `slip` asks for one slip number (a report's link). */
    const page = Math.max(1, Math.floor(Number(c.req.query("page") ?? 1)) || 1);
    const slipNo = c.req.query("slip")?.trim() || null;

    const { rows } = await client.query<{
      id: string; d: string; amount: string; deposited_on: string | null;
      bank: string | null; slip_no: string | null; reverses_id: string | null;
      reason: string | null; recorded_by: string | null; recorded_at: string;
      verified_by: string | null; verified_at: string | null;
      reversed: boolean; slip: string | null; batch: string;
    }>(
      `with lines as (
         select d.*, ${BATCH} as batch from cash_deposits d
          where d.hotel_id = $1 and ($4::text is null or d.slip_no = $4)),
       pick as (
         select batch, max(recorded_at) as at from lines
          group by batch order by at desc, batch limit $2 offset $3)
       select d.id::text, d.business_date::text as d, d.amount::text, d.batch,
              d.deposited_on::text, d.bank, d.slip_no, d.reverses_id::text, d.reason,
              coalesce(rs.full_name, rh.full_name) as recorded_by,
              app.hotel_clock(d.hotel_id, d.recorded_at, 'DD Mon, HH24:MI') as recorded_at,
              coalesce(vs.full_name, vh.full_name) as verified_by,
              app.hotel_clock(d.hotel_id, d.verified_at, 'DD Mon, HH24:MI') as verified_at,
              exists (select 1 from cash_deposits r where r.reverses_id = d.id) as reversed,
              (select a.id::text from attachments a
                where a.hotel_id = d.hotel_id and a.subject_table = 'cash_deposits'
                  and a.subject_id = d.id order by a.uploaded_at desc limit 1) as slip
         from lines d
         join pick p on p.batch = d.batch
         left join staff rs on rs.id = d.recorded_by
         left join app.hotel_people($1) rh on rh.id = d.recorded_by
         left join staff vs on vs.id = d.verified_by
         left join app.hotel_people($1) vh on vh.id = d.verified_by
        order by p.at desc, p.batch, d.business_date`,
      [hotelId, SLIPS_A_PAGE, (page - 1) * SLIPS_A_PAGE, slipNo]);
    const { rows: [count] } = await client.query<{ n: number }>(
      `select count(distinct ${BATCH})::int as n from cash_deposits d
        where d.hotel_id = $1 and ($2::text is null or d.slip_no = $2)`, [hotelId, slipNo]);

    return {
      ok: true as const,
      businessDate: today,
      canRecord: RECORD.includes(role),
      canVerify: VERIFY.includes(role),
      days: await loadDays(client, hotelId, today),
      /* The slips on this page, and how many there are in all. */
      page, pageSize: SLIPS_A_PAGE, slips: count!.n,
      deposits: rows.map((r) => ({
        id: r.id, businessDate: r.d, amount: Number(r.amount),
        depositedOn: r.deposited_on, bank: r.bank, slipNo: r.slip_no,
        reversesId: r.reverses_id, reason: r.reason,
        recordedBy: r.recorded_by, recordedAt: r.recorded_at,
        verifiedBy: r.verified_by, verifiedAt: r.verified_at,
        reversed: r.reversed, slipId: r.slip, batch: r.batch,
      })),
    };
  });
  if (!body) return c.json({ error: "No such property." }, 404);
  return c.json(body, body.ok ? 200 : 403);
});

type Answer = { ok: true; id?: string } | { ok: false; reason: string; forbidden?: true };

/** Runs `act` for somebody holding one of `roles` here; the refusal names who may. */
async function asRole(
  subject: string, code: string, roles: string[], who: string,
  act: (client: Client, hotelId: string, today: string) => Promise<Answer>,
): Promise<Answer | null> {
  return withSession(subject, async (client) => {
    const hotelId = await hotelIdFor(client, code);
    if (!hotelId) return null;
    const role = await roleAt(client, hotelId);
    if (!role || !roles.includes(role)) return { ...refuse(`That is for ${who}.`), forbidden: true as const };
    return act(client, hotelId, await businessDateFor(client, hotelId));
  });
}

const statusOf = (r: Answer) => (r.ok ? 200 : r.forbidden ? 403 : 409);
const reply = (r: Answer) => (r.ok ? r : { ok: false as const, reason: r.reason });

const RECORDERS = "the owner, an administrator or the general manager";

deposits.post("/:code/cash-deposits", async (c) => {
  type Body = { businessDate?: string; amount?: unknown; depositedOn?: string;
                bank?: string; slipNo?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const amount = input.amount;
  if (!input.businessDate || !ISO.test(input.businessDate)) {
    return c.json(refuse("Which day's cash does this bank?"), 409);
  }
  /* In paise, as it is written: 0.004 is no deposit (audit 15), not a 500. */
  if (typeof amount !== "number" || !Number.isFinite(amount) || cents(amount) <= 0) {
    return c.json(refuse("How much was deposited?"), 409);
  }
  if (!input.depositedOn || !ISO.test(input.depositedOn)) {
    return c.json(refuse("On what date was it deposited?"), 409);
  }
  if (input.depositedOn < input.businessDate) {
    return c.json(refuse("A deposit cannot be made before the day whose cash it banks."), 409);
  }
  const bank = input.bank?.trim();
  const slipNo = input.slipNo?.trim();
  if (!bank) return c.json(refuse("Which bank?"), 409);
  if (!slipNo) return c.json(refuse("The slip number, as printed on the slip."), 409);

  const result = await asRole(c.get("subject"), c.req.param("code"), RECORD, RECORDERS, async (client, hotelId, today) => {
    if (input.businessDate! >= today) {
      return refuse("That day is still open. Its cash is deposited once the night audit has closed it.");
    }
    const { rows: closed } = await client.query(
      `select 1 from app.cash_to_deposit($1) where business_date = $2::date limit 1`,
      [hotelId, input.businessDate]);
    if (!closed.length) return refuse("No cash point closed on that day.");

    const { rows } = await client.query<{ id: string }>(
      `insert into cash_deposits (hotel_id, business_date, amount, deposited_on, bank, slip_no, recorded_by)
       values ($1, $2::date, $3, $4::date, $5, $6, app.current_user_id())
       returning id::text`,
      [hotelId, input.businessDate, amount.toFixed(2), input.depositedOn, bank, slipNo]);
    return { ok: true as const, id: rows[0]!.id };
  });
  return result ? c.json(reply(result), statusOf(result)) : c.json({ error: "No such property." }, 404);
});

/* A COLLECTIVE SLIP (the owner, 2 December): several days' cash banked on one
   slip, after a bank holiday. One line per day, each its typed amount - the
   screen offers the day's cash still to bank and the person accepts or types
   it; nothing is filled in here - and they add up to the slip's total. One
   statement, so all the days are written or none. */
deposits.post("/:code/cash-deposits/slip", async (c) => {
  type Body = { days?: unknown; total?: unknown; depositedOn?: string; bank?: string; slipNo?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const days = Array.isArray(input.days) ? (input.days as { businessDate?: unknown; amount?: unknown }[]) : [];
  if (!days.length) return c.json(refuse("Tick the days whose cash this slip banks."), 409);
  for (const d of days) {
    if (typeof d?.businessDate !== "string" || !ISO.test(d.businessDate)) {
      return c.json(refuse("Which days' cash does this slip bank?"), 409);
    }
    if (typeof d.amount !== "number" || !Number.isFinite(d.amount) || cents(d.amount) <= 0) {
      return c.json(refuse(`How much of ${d.businessDate}'s cash is on the slip?`), 409);
    }
  }
  const lines = (days as { businessDate: string; amount: number }[])
    .map((d) => ({ date: d.businessDate, amount: cents(d.amount) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (new Set(lines.map((l) => l.date)).size !== lines.length) {
    return c.json(refuse("A day is on the slip once."), 409);
  }
  const total = input.total;
  if (typeof total !== "number" || !Number.isFinite(total) || cents(total) <= 0) {
    return c.json(refuse("The slip's total, as printed on it."), 409);
  }
  /* In paise, so 0.1 + 0.2 is 0.30. */
  const sum = lines.reduce((s, l) => s + Math.round(l.amount * 100), 0);
  if (sum !== Math.round(total * 100)) {
    return c.json(refuse(`The days add up to ${(sum / 100).toFixed(2)}, not the slip's ${cents(total).toFixed(2)}.`), 409);
  }
  if (!input.depositedOn || !ISO.test(input.depositedOn)) {
    return c.json(refuse("On what date was it deposited?"), 409);
  }
  if (input.depositedOn < lines[lines.length - 1]!.date) {
    return c.json(refuse("A deposit cannot be made before the day whose cash it banks."), 409);
  }
  const bank = input.bank?.trim();
  const slipNo = input.slipNo?.trim();
  if (!bank) return c.json(refuse("Which bank?"), 409);
  if (!slipNo) return c.json(refuse("The slip number, as printed on the slip."), 409);

  const result = await asRole(c.get("subject"), c.req.param("code"), RECORD, RECORDERS, async (client, hotelId, today) => {
    const open = lines.find((l) => l.date >= today);
    if (open) return refuse(`${open.date} is still open. Its cash is deposited once the night audit has closed it.`);
    const { rows: closed } = await client.query<{ d: string }>(
      `select distinct business_date::text as d from app.cash_to_deposit($1)
        where business_date = any($2::date[])`,
      [hotelId, lines.map((l) => l.date)]);
    const shut = new Set(closed.map((r) => r.d));
    const none = lines.find((l) => !shut.has(l.date));
    if (none) return refuse(`No cash point closed on ${none.date}.`);

    const { rows } = await client.query<{ id: string }>(
      `insert into cash_deposits (hotel_id, business_date, amount, deposited_on, bank, slip_no, recorded_by)
       select $1, t.d, t.a, $4::date, $5, $6, app.current_user_id()
         from unnest($2::date[], $3::numeric[]) as t(d, a)
       returning id::text`,
      [hotelId, lines.map((l) => l.date), lines.map((l) => l.amount.toFixed(2)), input.depositedOn, bank, slipNo]);
    /* Any line carries the slip's photo; the first is as good as another. */
    return { ok: true as const, id: rows[0]!.id };
  });
  return result ? c.json(reply(result), statusOf(result)) : c.json({ error: "No such property." }, 404);
});

/* Reversing a line reverses its slip: every day on it, one reason, one
   statement. A day-by-day deposit is a slip of one line, as before. */
deposits.post("/:code/cash-deposits/:id/reverse", async (c) => {
  const input = await c.req.json<{ reason?: string }>().catch(() => ({}) as { reason?: string });
  const reason = input.reason?.trim();
  if (!reason) return c.json(refuse("Why is it being reversed? This is the line somebody asks about."), 409);

  const result = await asRole(c.get("subject"), c.req.param("code"), RECORD, RECORDERS, async (client, hotelId) => {
    const slip = await slipOf(client, hotelId, c.req.param("id"));
    if (!slip.length) return refuse("No such deposit.");
    if (slip[0]!.reversal) return refuse("That line is itself a reversal.");
    if (slip.some((l) => l.verified)) return refuse("A verified deposit cannot be reversed.");
    const left = slip.filter((l) => !l.reversed);
    if (!left.length) return refuse("That deposit is already reversed.");

    await client.query(
      `insert into cash_deposits (hotel_id, business_date, amount, reverses_id, reason, recorded_by)
       select hotel_id, business_date, -amount, id, $2, app.current_user_id()
         from cash_deposits where id = any($1::uuid[])`,
      [left.map((l) => l.id), reason]);
    return { ok: true as const };
  });
  return result ? c.json(reply(result), statusOf(result)) : c.json({ error: "No such property." }, 404);
});

deposits.post("/:code/cash-deposits/days/:date/explain", async (c) => {
  const input = await c.req.json<{ reason?: string }>().catch(() => ({}) as { reason?: string });
  const reason = input.reason?.trim();
  const date = c.req.param("date");
  if (!ISO.test(date)) return c.json(refuse("Which day?"), 409);
  if (!reason) return c.json(refuse("Why do the deposits differ from the cash to deposit?"), 409);

  const result = await asRole(c.get("subject"), c.req.param("code"), RECORD, RECORDERS, async (client, hotelId, today) => {
    const day = (await loadDays(client, hotelId, today)).find((d) => d.date === date);
    if (!day) return refuse("That day has no cash to deposit.");
    await client.query(
      `insert into cash_deposit_notes (hotel_id, business_date, reason, recorded_by)
       values ($1, $2::date, $3, app.current_user_id())`,
      [hotelId, date, reason]);
    return { ok: true as const };
  });
  return result ? c.json(reply(result), statusOf(result)) : c.json({ error: "No such property." }, 404);
});

deposits.post("/:code/cash-deposits/:id/verify", async (c) => {
  /* A slip is verified whole: every day on it, against the one photo. */
  const result = await asRole(c.get("subject"), c.req.param("code"), VERIFY, "the owner or the accountant", async (client, hotelId, today) => {
    const slip = await slipOf(client, hotelId, c.req.param("id"));
    if (!slip.length) return refuse("No such deposit.");
    if (slip[0]!.reversal) return refuse("A reversal is not verified; the deposit it takes back was wrong.");
    if (slip.some((l) => l.reversed)) return refuse("That deposit was reversed. Verify the one entered again.");
    if (slip.some((l) => l.verified)) return refuse("That deposit is already verified.");
    if (!slip.some((l) => l.photo)) return refuse("Add the photo of the bank's slip first.");
    const days = await loadDays(client, hotelId, today);
    const red = slip.find((l) => days.find((x) => x.date === l.d)?.red);
    if (red) {
      return refuse(`${slip.length > 1 ? `${red.d}'s` : "That day's"} deposits differ from its cash to deposit, `
        + "and nobody has explained why yet. It is verified once it is explained.");
    }
    await client.query(
      `update cash_deposits set verified_by = app.current_user_id(), verified_at = now()
        where id = any($1::uuid[])`, [slip.map((l) => l.id)]);
    return { ok: true as const };
  });
  return result ? c.json(reply(result), statusOf(result)) : c.json({ error: "No such property." }, 404);
});
