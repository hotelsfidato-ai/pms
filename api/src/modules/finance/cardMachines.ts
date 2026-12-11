import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { roleAt } from "./deposits.ts";

/* ══════════════════════════════════════════════════════════════════
   CARD MACHINES AND THE CARD RECONCILIATION (release 44 lane FIN2,
   migration 330; HotelMate's card machines, pan-old-soft gap 9)

   The hotel's card machines (name, bank, the commission % the bank keeps),
   set up in Accounts › Setup by the owner, an administrator and the GM
   (roleGate MONEY_SETTING). A card payment at the desk (postings.ts) or the
   restaurant (pos till.ts) may name one; the hotel's switch makes it
   compulsory, off by default.

   The reconciliation is a CHECK, like the cash count: per day and machine,
   the card money taken, the bank's credit typed by accounts, the commission
   (typed from the statement, or worked out from the machine's %), and what is
   short or over. Nothing posts to the ledger. Money is counted in paise; a
   figure nobody typed is null (a dash), never a zero.
   ══════════════════════════════════════════════════════════════════ */

export const cardMachines = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isPaise = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
/* Who reads the reconciliation (Cash deposits' list) and who types into it. */
export const READERS = ["owner", "admin", "gm", "finance", "read_only"];
const TYPERS = ["owner", "admin", "gm", "finance"];

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

type Result = { ok: true; id?: string } | { ok: false; reason: string } | null;
const answer = (c: { json: (b: unknown, s?: number) => Response }, r: Result) =>
  !r ? c.json({ error: "No such property." }, 404) : c.json(r, r.ok ? 200 : 409);

/* Is a machine used: a payment or a restaurant tender names it, or a credit was typed. */
const USED = `(exists (select 1 from payments p where p.card_machine_id = m.id)
            or exists (select 1 from pos_order_tenders t where t.card_machine_id = m.id)
            or exists (select 1 from card_bank_credits b where b.machine_id = m.id))`;

/* ── The list, and the hotel's switch ─────────────────────────────── */

cardMachines.get("/:code/card-machines", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows } = await client.query(
      `select m.id::text, m.name, m.bank, m.commission_pct::float8 as "commissionPct",
              m.is_active as "isActive", ${USED} as used
         from card_machines m where m.hotel_id = $1 order by lower(m.name)`, [hotelId]);
    const { rows: [h] } = await client.query<{ required: boolean }>(
      "select card_machine_required as required from hotels where id = $1", [hotelId]);
    return { machines: rows, required: h!.required };
  });
  return body ? c.json(body) : c.json({ error: "No such property." }, 404);
});

type MachineInput = { name?: unknown; bank?: unknown; commissionPct?: unknown; isActive?: unknown };

function machineProblem(input: MachineInput, partial: boolean) {
  if ((!partial || input.name !== undefined)
      && !(typeof input.name === "string" && input.name.trim() && input.name.trim().length <= 60)) {
    return "Name the machine, as it is known at the desk: \"HDFC counter\" (up to 60 letters).";
  }
  if (input.bank !== undefined && input.bank !== null
      && !(typeof input.bank === "string" && input.bank.trim().length <= 60)) return "The bank's name, up to 60 letters.";
  if (input.commissionPct !== undefined && input.commissionPct !== null
      && !(typeof input.commissionPct === "number" && input.commissionPct >= 0 && input.commissionPct < 100
           && Math.abs(input.commissionPct * 100 - Math.round(input.commissionPct * 100)) < 1e-6)) {
    return "The commission is a % from 0 to 99.99, or left blank when it is not agreed.";
  }
  if (input.isActive !== undefined && typeof input.isActive !== "boolean") return "A machine is On or Off.";
  return null;
}
const taken = (e: unknown, name: string) => {
  if ((e as { code?: string })?.code === "23505") return refuse(`"${name}" is already on the list.`);
  throw e;
};

cardMachines.post("/:code/card-machines", async (c) => {
  const input = await c.req.json<MachineInput>().catch(() => ({}) as MachineInput);
  const problem = machineProblem(input, false);
  if (problem) return c.json(refuse(problem), 409);
  const name = (input.name as string).trim();
  return answer(c, await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    try {
      const { rows: [m] } = await client.query<{ id: string }>(
        `insert into card_machines (hotel_id, name, bank, commission_pct) values ($1, $2, $3, $4) returning id::text`,
        [hotelId, name, typeof input.bank === "string" && input.bank.trim() ? input.bank.trim() : null,
         input.commissionPct ?? null]);
      return { ok: true as const, id: m!.id };
    } catch (e) { return taken(e, name); }
  }));
});

cardMachines.patch("/:code/card-machines/:id", async (c) => {
  const id = c.req.param("id");
  const input = await c.req.json<MachineInput>().catch(() => ({}) as MachineInput);
  const problem = machineProblem(input, true);
  if (problem || !UUID.test(id)) return c.json(refuse(problem ?? "No such card machine."), 409);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  return answer(c, await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    try {
      /* Bank and % may be cleared (null); absent, kept. */
      const { rowCount } = await client.query(
        `update card_machines set name = coalesce($3, name),
                bank = case when $4 then $5 else bank end,
                commission_pct = case when $6 then $7::numeric else commission_pct end,
                is_active = coalesce($8, is_active)
          where id = $2 and hotel_id = $1`,
        [hotelId, id, name || null,
         input.bank !== undefined, typeof input.bank === "string" && input.bank.trim() ? input.bank.trim() : null,
         input.commissionPct !== undefined, input.commissionPct ?? null,
         input.isActive ?? null]);
      return rowCount ? { ok: true as const } : refuse("No such card machine.");
    } catch (e) { return taken(e, name); }
  }));
});

cardMachines.delete("/:code/card-machines/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json(refuse("No such card machine."), 409);
  return answer(c, await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    const { rows: [m] } = await client.query<{ used: boolean }>(
      `select ${USED} as used from card_machines m where m.id = $2 and m.hotel_id = $1`, [hotelId, id]);
    if (!m) return refuse("No such card machine.");
    if (m.used) return refuse("Payments name this machine. Switch it Off instead.");
    await client.query("delete from card_machines where id = $2 and hotel_id = $1", [hotelId, id]);
    return { ok: true as const };
  }));
});

cardMachines.patch("/:code/card-machine-rules", async (c) => {
  const input = await c.req.json<{ required?: unknown }>().catch(() => ({}) as { required?: unknown });
  if (typeof input.required !== "boolean") return c.json(refuse("A switch is on or off."), 409);
  return answer(c, await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    await client.query("update hotels set card_machine_required = $2 where id = $1", [hotelId, input.required]);
    return { ok: true as const };
  }));
});

/** A card payment's machine, checked before anything is written. `machineId`
    absent: refused only where the hotel's switch is on. Used by the desk's
    payment door (postings.ts) and the restaurant's settle (pos, through
    finance's index). */
export async function cardMachineFor(
  client: Client, hotelId: string, machineId: unknown,
): Promise<{ ok: true; id: string | null } | { ok: false; reason: string }> {
  if (machineId === undefined || machineId === null || machineId === "") {
    const { rows: [h] } = await client.query<{ required: boolean }>(
      "select card_machine_required as required from hotels where id = $1", [hotelId]);
    return h?.required
      ? refuse("Say which card machine took this payment. This hotel asks for it on every card payment.")
      : { ok: true, id: null };
  }
  if (typeof machineId !== "string" || !UUID.test(machineId)) return refuse("That card machine is not one of this hotel's.");
  const { rows } = await client.query(
    "select 1 from card_machines where id = $1 and hotel_id = $2 and is_active", [machineId, hotelId]);
  return rows.length ? { ok: true, id: machineId } : refuse("That card machine is not one of this hotel's, or is switched off.");
}

/* ── The reconciliation ───────────────────────────────────────────── */

/** One day and one machine, every figure in rupees and paise; null is a dash. */
export interface CardDay {
  day: string;
  machineId: string | null;
  machine: string;
  bank: string | null;
  /** The card money taken: the desk's payments (none reversed) and the restaurant's settled bills. */
  taken: number;
  commissionPct: number | null;
  /** At the machine's %; null where no % is set. */
  commissionAtPct: number | null;
  /** As typed from the bank's statement; null where none was typed. */
  commissionTyped: number | null;
  /** What the bank should credit: taken less the typed commission, else the %. */
  expected: number | null;
  /** As typed by accounts; null where none was typed yet. */
  credit: number | null;
  /** The credit less what was expected: below 0 short, above 0 more. */
  difference: number | null;
}

/** The arithmetic, in paise. Exported for its test. */
export function cardDay(takenPaise: number, pct: number | null, typedPaise: number | null, creditPaise: number | null) {
  /* The % in hundredths, so 1.8% is 180 and nothing is a binary fraction. */
  const atPct = pct === null ? null : Math.round((takenPaise * Math.round(pct * 100)) / 10000);
  const commission = typedPaise ?? atPct;
  const expected = commission === null ? null : takenPaise - commission;
  const difference = expected === null || creditPaise === null ? null : creditPaise - expected;
  return { atPct, expected, difference };
}

cardMachines.get("/:code/card-reconciliation", async (c) => {
  const from = c.req.query("from") ?? "";
  const to = c.req.query("to") ?? "";
  if (!ISO.test(from) || !ISO.test(to) || from > to) return c.json(refuse("Choose a From and a To date."), 409);
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!READERS.includes((await roleAt(client, hotelId)) ?? "")) {
      return { denied: true as const };
    }
    const { rows } = await client.query<{
      day: string; machine_id: string | null; machine: string | null; bank: string | null; pct: string | null;
      taken: string; credit: string | null; commission: string | null;
    }>(
      `with taken as (
         select fp.business_date as day, p.card_machine_id as machine_id, -fp.amount as amount
           from payments p join folio_postings fp on fp.id = p.posting_id
          where p.hotel_id = $1 and p.method = 'card' and fp.business_date between $2::date and $3::date
            and fp.reverses_id is null
            and not exists (select 1 from folio_postings rev where rev.reverses_id = fp.id)
         union all
         select o.business_date, t.card_machine_id, t.amount
           from pos_order_tenders t join pos_orders o on o.id = t.order_id
          where t.hotel_id = $1 and t.method = 'card' and o.status = 'settled'
            and o.business_date between $2::date and $3::date
       ), days as (
         select day, machine_id, sum(amount) as taken from taken group by day, machine_id
       ), both_sides as (
         select coalesce(d.day, b.day) as day, coalesce(d.machine_id, b.machine_id) as machine_id,
                coalesce(d.taken, 0) as taken, b.credit, b.commission
           from days d
           full join (select * from card_bank_credits
                       where hotel_id = $1 and day between $2::date and $3::date) b
             on b.machine_id = d.machine_id and b.day = d.day
       )
       select x.day::text, x.machine_id::text, m.name as machine, m.bank, m.commission_pct::text as pct,
              x.taken::text, x.credit::text, x.commission::text
         from both_sides x left join card_machines m on m.id = x.machine_id
        order by x.day desc, m.name is null, lower(m.name)`,
      [hotelId, from, to]);
    const paise = (v: string | null) => (v === null ? null : Math.round(Number(v) * 100));
    const rupees = (p: number | null) => (p === null ? null : p / 100);
    const days: CardDay[] = rows.map((r) => {
      const takenP = paise(r.taken)!;
      const pct = r.pct === null ? null : Number(r.pct);
      const typed = paise(r.commission);
      const credit = paise(r.credit);
      const f = cardDay(takenP, pct, typed, credit);
      return {
        day: r.day, machineId: r.machine_id, machine: r.machine ?? "No machine named", bank: r.bank,
        taken: takenP / 100, commissionPct: pct, commissionAtPct: rupees(f.atPct), commissionTyped: rupees(typed),
        expected: rupees(f.expected), credit: rupees(credit), difference: rupees(f.difference),
      };
    });
    return { days, mayType: TYPERS.includes((await roleAt(client, hotelId)) ?? "") };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  if ("denied" in result) {
    return c.json({ error: "The owner, an administrator, the general manager, the accountant or the viewer reads the card reconciliation." }, 403);
  }
  return c.json(result);
});

/* What the bank credited one machine for one day, and its commission when the
   statement shows it. A credit left blank takes the row away (not typed yet). */
cardMachines.put("/:code/card-reconciliation", async (c) => {
  const input = await c.req.json<{ machineId?: unknown; day?: unknown; credit?: unknown; commission?: unknown }>()
    .catch(() => ({}) as { machineId?: unknown; day?: unknown; credit?: unknown; commission?: unknown });
  if (typeof input.machineId !== "string" || !UUID.test(input.machineId)) return c.json(refuse("Which machine?"), 409);
  if (typeof input.day !== "string" || !ISO.test(input.day)) return c.json(refuse("Which day?"), 409);
  if (input.credit !== null && !isPaise(input.credit)) {
    return c.json(refuse("The bank's credit is rupees and paise, 0 or more - or leave it blank."), 409);
  }
  if (input.commission !== undefined && input.commission !== null && !isPaise(input.commission)) {
    return c.json(refuse("The commission is rupees and paise, 0 or more - or leave it blank to work it out from the %."), 409);
  }
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!TYPERS.includes((await roleAt(client, hotelId)) ?? "")) return { denied: true as const };
    const { rows: [m] } = await client.query(
      "select 1 from card_machines where id = $1 and hotel_id = $2", [input.machineId, hotelId]);
    if (!m) return refuse("That card machine is not one of this hotel's.");
    if (input.credit === null) {
      await client.query("delete from card_bank_credits where hotel_id = $1 and machine_id = $2 and day = $3::date",
        [hotelId, input.machineId, input.day]);
      return { ok: true as const };
    }
    await client.query(
      `insert into card_bank_credits (hotel_id, machine_id, day, credit, commission, noted_by)
       values ($1, $2, $3::date, $4, $5, app.current_user_id())
       on conflict (machine_id, day) do update
          set credit = excluded.credit, commission = excluded.commission,
              noted_by = excluded.noted_by, noted_at = now()`,
      [hotelId, input.machineId, input.day, (input.credit as number).toFixed(2),
       input.commission === undefined || input.commission === null ? null : (input.commission as number).toFixed(2)]);
    return { ok: true as const };
  });
  if (result && "denied" in result) {
    return c.json(refuse("The owner, an administrator, the general manager or the accountant types the bank's credit."), 403);
  }
  return answer(c, result);
});
