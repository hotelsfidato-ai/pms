import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import type { Client } from "../../db.ts";
import { COMPANIES_SPEC, importRows } from "../../importFiles.ts";
import { inr } from "../../reportRender.ts";
import { fileDate } from "../reservations/index.ts";
import { companyFrom, companyProblem } from "../contracts/index.ts";
import { roleAt } from "./deposits.ts";

/* ══════════════════════════════════════════════════════════════════
   A COMPANY'S OPENING BILLS (release 42, lane FIN item 3; migration 316)

   What a company owed the hotel before Fidato: its unpaid bills from the
   old system, each with its old number, date and amount. They are an
   opening balance - never revenue, never tax, never a sale (they are kept
   out of the ledger, in company_opening_bills). BTC bills lists them and
   they are paid like any BTC bill; the City ledger, the statement and Money
   owed by age count them; the credit limit counts them (app.company_owes).

   POST /:code/opening-bills                 { companyId, reference, billDate, amount }
   POST /:code/opening-bills/:id/take-back   { reason } - a mistake, while nothing is paid on it
   POST /:code/companies/import              the Companies template: companies and their opening bills

   Who: an opening bill - the owner, an Admin, the GM or the accountant (the
   four of D27-125, who reverse money); the import - the owner, an Admin or
   the GM, who give companies credit (C-6). Every refusal before the first
   write; 316's guard asks the same under a lock.
   ══════════════════════════════════════════════════════════════════ */

export const openingBills = new Hono<{ Variables: { subject: string } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const FOUR = ["owner", "admin", "gm", "finance"];
const THREE = ["owner", "admin", "gm"];
const WHO_FOUR = "Opening bills are brought in by the owner, an administrator, the general manager or the accountant.";
const WHO_THREE = "Companies are brought in by the owner, an administrator or the general manager.";

const amountOf = (raw: unknown): number | null => {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw.replace(/[,₹\s]/g, "")) : Number.NaN;
  return Number.isFinite(n) && n > 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : null;
};

async function hotelIdFor(client: Client, code: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = upper($1) and is_active", [code]);
  return rows[0]?.id ?? null;
}

async function firstDay(client: Client, hotelId: string): Promise<string> {
  const { rows: [d] } = await client.query<{ day: string }>("select app.backfill_first_day($1)::text as day", [hotelId]);
  return d!.day;
}

/* 316's guard said it in words: a race the checks above it could not see. */
const dbRefusal = (err: unknown) => {
  const e = err as { code?: string; message?: string };
  if (e.code === "23514" && e.message && !e.message.includes("violates")) return refuse(e.message);
  throw err;
};

/** Why this bill may not be brought in, or null. Reads only. */
async function billProblem(client: Client, hotelId: string, companyId: string, reference: string, day: string) {
  const first = await firstDay(client, hotelId);
  if (day >= first) {
    return `An opening bill is from before the hotel's first day on Fidato, ${first}. A bill from then on is billed here.`;
  }
  const { rows } = await client.query(
    `select 1 from company_opening_bills o
      where o.hotel_id = $1 and o.company_id = $2::uuid and lower(btrim(o.reference)) = lower(btrim($3))
        and app.opening_bill_stands(o.id)`, [hotelId, companyId, reference]);
  return rows.length ? `This company already has opening bill ${reference}.` : null;
}

openingBills.post("/:code/opening-bills", async (c) => {
  const input = await c.req.json<{ companyId?: unknown; reference?: unknown; billDate?: unknown; amount?: unknown }>()
    .catch(() => ({}) as Record<string, unknown>);
  const companyId = typeof input.companyId === "string" && UUID.test(input.companyId) ? input.companyId : null;
  const reference = typeof input.reference === "string" ? input.reference.trim() : "";
  const day = typeof input.billDate === "string" && ISO.test(input.billDate) ? input.billDate : null;
  const amount = amountOf(input.amount);
  if (!companyId) return c.json(refuse("Choose the company."), 409);
  if (!reference || reference.length > 60) return c.json(refuse("Type the old bill's number, as the old system has it."), 409);
  if (!day) return c.json(refuse("Type the old bill's date."), 409);
  if (amount === null) return c.json(refuse("Type what is unpaid on it, in rupees: more than 0."), 409);

  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!FOUR.includes((await roleAt(client, hotelId)) ?? "")) return refuse(WHO_FOUR);
    const { rows: [co] } = await client.query("select 1 from companies where id = $1::uuid and is_active", [companyId]);
    if (!co) return refuse("That company is not on the list.");
    const problem = await billProblem(client, hotelId, companyId, reference, day);
    if (problem) return refuse(problem);
    const { rows: [o] } = await client.query<{ id: string }>(
      `insert into company_opening_bills (hotel_id, company_id, reference, bill_date, amount, recorded_by)
       values ($1, $2::uuid, $3, $4::date, $5, app.current_user_id()) returning id::text`,
      [hotelId, companyId, reference, day, amount.toFixed(2)]);
    return { ok: true as const, id: o!.id };
  }).catch(dbRefusal);
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

openingBills.post("/:code/opening-bills/:id/take-back", async (c) => {
  const id = c.req.param("id");
  const input = await c.req.json<{ reason?: unknown }>().catch(() => ({}) as { reason?: unknown });
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason || reason.length > 300) return c.json(refuse("Say why it is taken back."), 409);
  if (!UUID.test(id)) return c.json(refuse("No such opening bill."), 409);
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return null;
    if (!FOUR.includes((await roleAt(client, hotelId)) ?? "")) return refuse(WHO_FOUR);
    const { rows: [o] } = await client.query<{ stands: boolean; paid: boolean }>(
      `select app.opening_bill_stands(o.id) as stands,
              exists (select 1 from company_payment_bills a where a.opening_bill_id = o.id
                        and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)) as paid
         from company_opening_bills o where o.id = $1::uuid and o.hotel_id = $2 and o.reverses_id is null`, [id, hotelId]);
    if (!o) return refuse("No such opening bill.");
    if (!o.stands) return refuse("This opening bill was taken back already.");
    if (o.paid) return refuse("The company has paid on this opening bill. Reverse that payment on Company accounts first.");
    await client.query(
      `insert into company_opening_bills (hotel_id, company_id, reference, bill_date, amount, reverses_id, reason, recorded_by)
       select hotel_id, company_id, reference, bill_date, amount, id, $2, app.current_user_id()
         from company_opening_bills where id = $1::uuid`, [id, reason]);
    return { ok: true as const };
  }).catch(dbRefusal);
  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, result.ok ? 200 : 409);
});

/* ── The Companies template (Settings, Import data) ─────────────────
   One row per opening bill; the company's details are read from its first
   row. A company already on the list (by name or GSTIN) is kept exactly as
   it is - the file never changes a record anybody has set credit on - and
   its bills are added. Check first (nothing saved), then import. */
openingBills.post("/:code/companies/import", async (c) => {
  type Row = Record<string, string | undefined>;
  const input = await c.req.json<{ rows?: Row[]; file?: unknown; dryRun?: boolean }>()
    .catch(() => ({}) as { rows?: Row[]; file?: unknown; dryRun?: boolean });
  const read = await importRows(COMPANIES_SPEC, input);
  if ("reason" in read) return c.json(refuse(read.reason), 409);
  const rows = read.rows as Row[];
  const dryRun = input.dryRun !== false;
  if (rows.length === 0) return c.json(refuse("There are no rows in that file."), 409);
  if (rows.length > 5000) return c.json(refuse(`That file has ${rows.length} rows. Five thousand is the limit.`), 409);

  const r = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelIdFor(client, c.req.param("code"));
    if (!hotelId) return { status: 404 as const, body: { error: "No such property." } };
    if (!THREE.includes((await roleAt(client, hotelId)) ?? "")) return { status: 403 as const, body: refuse(WHO_THREE) };
    const first = await firstDay(client, hotelId);
    const { rows: had } = await client.query<{ id: string; name: string; gstin: string | null }>(
      "select id::text, lower(btrim(name)) as name, upper(gstin) as gstin from companies where is_active");
    const { rows: bills } = await client.query<{ key: string }>(
      `select o.company_id::text || '|' || lower(btrim(o.reference)) as key from company_opening_bills o
        where o.hotel_id = $1 and app.opening_bill_stands(o.id)`, [hotelId]);
    const billed = new Set(bills.map((b) => b.key));

    type Verdict = { line: number; name: string; action: "create" | "update" | "rejected"; detail: string };
    const verdicts: Verdict[] = [];
    /* By the company's name in the file: its record (new) or its id (on the list). */
    const companies = new Map<string, { id: string | null; fields: ReturnType<typeof companyFrom> | null; bad: string | null }>();
    const toAdd: { company: string; reference: string; day: string; amount: number }[] = [];

    rows.forEach((raw, i) => {
      const line = read.lines[i] ?? i + 2;
      const name = raw["name"]?.trim() ?? "";
      const reject = (detail: string) => verdicts.push({ line, name: name || "(blank)", action: "rejected", detail });
      if (!name) return reject("No company name.");
      const key = name.toLowerCase();
      let co = companies.get(key);
      if (!co) {
        const credit = /^(y|yes|true|1)$/i.test(raw["creditAllowed"]?.trim() ?? "");
        const fields = companyFrom({
          name, gstin: raw["gstin"]?.replace(/\s+/g, ""), addressLine: raw["addressLine"], city: raw["city"],
          contactName: raw["contactName"], phone: raw["phone"], creditAllowed: credit,
          creditLimit: raw["creditLimit"]?.replace(/[,₹\s]/g, "") || null,
        });
        if (!credit && raw["creditLimit"]?.trim()) {
          co = { id: null, fields: null, bad: "A credit limit is set only with credit allowed: yes." };
        } else {
          const onFile = had.find((h) => h.name === key || (fields.gstin !== null && h.gstin === fields.gstin));
          co = onFile ? { id: onFile.id, fields: null, bad: null }
            : { id: null, fields, bad: companyProblem(fields) };
        }
        companies.set(key, co);
      }
      if (co.bad) return reject(co.bad);

      const ref = raw["reference"]?.trim() ?? "";
      const dayWord = raw["billDate"]?.trim() ?? "";
      const amountWord = raw["amount"]?.trim() ?? "";
      const who = co.id ? "on the list, kept as it is" : "new company";
      if (!ref && !dayWord && !amountWord) {
        return verdicts.push({ line, name, action: co.id ? "update" : "create", detail: `${who}; no opening bill` });
      }
      if (!ref) return reject("An opening bill needs its old bill number.");
      if (ref.length > 60) return reject("An old bill number is at most 60 characters.");
      const day = fileDate(dayWord);
      if (!day) return reject(`"${dayWord}" is not a date (write 30/11/2026).`);
      if (day >= first) return reject(`${day} is not before the hotel's first day on Fidato, ${first}.`);
      const amount = amountOf(amountWord);
      if (amount === null) return reject(`"${amountWord}" is not an amount above 0.`);
      const billKey = `${co.id ?? `new:${key}`}|${ref.toLowerCase()}`;
      if (billed.has(billKey)) return reject(`Opening bill ${ref} of ${name} is here already.`);
      billed.add(billKey);
      toAdd.push({ company: key, reference: ref, day, amount });
      verdicts.push({ line, name, action: co.id ? "update" : "create",
        detail: `${who}; opening bill ${ref} of ${day}, ₹${inr(amount)}` });
    });

    const tally = {
      creates: verdicts.filter((v) => v.action === "create").length,
      updates: verdicts.filter((v) => v.action === "update").length,
      rejected: verdicts.filter((v) => v.action === "rejected").length,
    };
    if (!dryRun) {
      for (const co of companies.values()) {
        if (co.id || co.bad || !co.fields) continue;
        const f = co.fields;
        const { rows: [made] } = await client.query<{ id: string }>(
          `insert into companies (name, kind, gstin, contact_name, phone, email, address_line,
                                  city, state, pincode, credit_allowed, credit_days, credit_limit)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id::text`,
          [f.name, f.kind, f.gstin, f.contactName, f.phone, f.email, f.addressLine,
           f.city, f.state, f.pincode, f.creditAllowed, f.creditDays, f.creditLimit]);
        co.id = made!.id;
      }
      for (const b of toAdd) {
        await client.query(
          `insert into company_opening_bills (hotel_id, company_id, reference, bill_date, amount, recorded_by)
           values ($1, $2::uuid, $3, $4::date, $5, app.current_user_id())`,
          [hotelId, companies.get(b.company)!.id, b.reference, b.day, b.amount.toFixed(2)]);
      }
    }
    return { status: 200 as const, body: { ok: true as const, dryRun, verdicts, unknown: read.unknown, ...tally } };
  }).catch((err: unknown) => ({ status: 409 as const, body: dbRefusal(err) }));
  return c.json(r.body, r.status);
});
