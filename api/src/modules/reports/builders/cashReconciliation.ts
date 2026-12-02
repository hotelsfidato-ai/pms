import type { Client } from "../../../db.ts";
import { col, row, total, round2, reportDate, type Cell, type ReportDoc, type ReportRow } from "../document.ts";
import { heading, type Property } from "../figures.ts";

/* ══════════════════════════════════════════════════════════════════
   THE CASH RECONCILIATION (the owner, 2 December: "there needs to be a
   reconciliation report which shows the sum of the cash and the deposits")

   Per closed business day, and per cash point under it: the cash taken,
   what was paid out, the cash to deposit, what was deposited (with its
   slips), the difference, and the cash not yet banked, running.

     cash taken    the desk's cash receipts less the cash handed back on
                   refunds, and the restaurant's cash bills, cash tips and
                   dues collected in cash - from each close of the day, as
                   its drawer or tin counts them: what the close expected
                   (app.cashier_expected_cash, app.pos_expected_cash) less
                   the opening float, the change brought from the safe and
                   the expenses, plus what went to the safe. One derivation,
                   so this can never disagree with the drawer.
     paid out      the expenses that count (app.cash_expense_counts, 189).
     to deposit    app.cash_to_deposit (163): counted less the float kept,
                   plus to the safe, less change from it. Null where a close
                   kept no figure: a dash.
     deposited     every line banking that day, reversals netted.
     difference    to deposit less deposited: above nil is short (not yet
                   banked), below is over - the Cash deposits screen's sign.
     not yet banked the differences added up, from the first day a close
                   kept its float (the log's start, D27-191). A dash from a
                   day whose cash to deposit is unknown onwards.

   A collective slip shows against each day it covers. Only days the night
   audit has closed: the business date's cash is still being taken.
   ══════════════════════════════════════════════════════════════════ */

type Point = { d: string; point: string; taken: string | null; paid: string | null; due: string | null };

const n = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
const add = (vs: (number | null)[]) => (vs.some((v) => v === null) ? null : round2(vs.reduce<number>((s, v) => s + v!, 0)));

export async function cashReconciliationReport(
  client: Client, property: Property, from: string, to: string,
): Promise<ReportDoc> {
  const id = property.id;
  /* The last day: the one asked for, or the day before the business date. */
  const { rows: [lastRow] } = await client.query<{ last: string }>(
    "select least($1::date, $2::date - 1)::text as last", [to, property.businessDate]);
  const last = lastRow!.last;

  /* Every close up to the last day (the running figure needs the days before
     the window): its cash to deposit, and in the window its cash taken. */
  const { rows: points } = await client.query<Point>(
    `with fd as (
       select cs.business_date as d,
              sum(app.cashier_expected_cash(cs.id) - cs.opening_cash
                  - coalesce(m.top_up, 0) + coalesce(m.withdrawal, 0) + coalesce(m.expense, 0)) as taken,
              sum(coalesce(m.expense, 0)) as paid
         from cashier_shifts cs
         left join lateral (
           select sum(x.amount) filter (where x.kind = 'top_up') as top_up,
                  sum(x.amount) filter (where x.kind = 'withdrawal') as withdrawal,
                  sum(x.amount) filter (where x.kind = 'expense'
                                         and app.cash_expense_counts('cashier_movements', x.id)) as expense
             from cashier_movements x where x.shift_id = cs.id) m on true
        where cs.hotel_id = $1 and cs.closed_at is not null
          and cs.business_date between $2::date and $3::date
        group by cs.business_date),
     pos as (
       select e.business_date as d, o.name as point,
              app.pos_expected_cash(e.outlet_id, e.business_date)
                - coalesce(app.pos_opening_cash(e.outlet_id, e.business_date), 0)
                - coalesce(m.top_up, 0) + coalesce(m.withdrawal, 0) + coalesce(m.expense, 0) as taken,
              coalesce(m.expense, 0) as paid
         from pos_day_ends e
         join pos_outlets o on o.id = e.outlet_id
         left join lateral (
           select sum(x.amount) filter (where x.kind = 'top_up') as top_up,
                  sum(x.amount) filter (where x.kind = 'withdrawal') as withdrawal,
                  sum(x.amount) filter (where x.kind = 'expense'
                                         and app.cash_expense_counts('pos_cash_movements', x.id)) as expense
             from pos_cash_movements x
            where x.outlet_id = e.outlet_id and x.business_date = e.business_date) m on true
        where e.hotel_id = $1 and e.closed_at is not null
          and e.business_date between $2::date and $3::date)
     select t.business_date::text as d, t.point, t.amount::text as due,
            coalesce(fd.taken, pos.taken)::text as taken, coalesce(fd.paid, pos.paid)::text as paid
       from app.cash_to_deposit($1) t
       left join fd on t.point = 'Front desk' and fd.d = t.business_date
       left join pos on t.point <> 'Front desk' and pos.d = t.business_date and pos.point = t.point
      where t.business_date <= $3::date
      order by t.business_date, t.point = 'Front desk' desc, t.point`,
    [id, from, last]);

  const { rows: banked } = await client.query<{ d: string; sum: string }>(
    `select business_date::text as d, sum(amount)::text as sum from cash_deposits
      where hotel_id = $1 and business_date <= $2::date group by business_date`,
    [id, last]);

  /* The slips standing (not reversed) on the window's days, a slip being the
     lines written together (finance/deposits.ts). */
  /* WHOLE SLIPS (the audit of 2 December): every line of a slip that banks
     any day of the window, so a slip straddling its edge shows its full
     amount and all its days; By day takes only its own days' lines. */
  const { rows: slips } = await client.query<{
    d: string; slip: string; bank: string; on: string; amount: string; verified: boolean; batch: string;
  }>(
    `with standing as (
       select d.*, md5(concat_ws('|', d.recorded_by, d.recorded_at, d.slip_no, d.bank, d.deposited_on)) as batch
         from cash_deposits d
        where d.hotel_id = $1 and d.reverses_id is null
          and not exists (select 1 from cash_deposits r where r.reverses_id = d.id))
     select s.business_date::text as d, s.slip_no as slip, s.bank, s.deposited_on::text as on,
            s.amount::text, s.verified_at is not null as verified, s.batch
       from standing s
      where s.batch in (select batch from standing where business_date between $2::date and $3::date)
      order by s.deposited_on, s.recorded_at, s.business_date`,
    [id, from, last]);

  const { rows: notes } = await client.query<{ d: string; reason: string }>(
    `select distinct on (business_date) business_date::text as d, reason
       from cash_deposit_notes
      where hotel_id = $1 and business_date between $2::date and $3::date
      order by business_date, recorded_at desc`,
    [id, from, last]);

  const deposited = new Map(banked.map((b) => [b.d, round2(Number(b.sum))]));
  const dates = [...new Set([...points.map((p) => p.d), ...banked.map((b) => b.d)])].sort();
  const dueOf = (d: string) => {
    const ps = points.filter((p) => p.d === d);
    return ps.length ? add(ps.map((p) => n(p.due))) : null;
  };
  /* The log starts on the first day whose every close kept its float
     (D27-191). Not the first day ANY close did (the audit of 2 December): a
     day mixing a close from before the release with one after it has no
     whole figure, and starting there left every later day a dash. */
  const start = [...new Set(points.map((p) => p.d))].find((d) => dueOf(d) !== null) ?? null;

  /* Nil until the log starts; the figure on the eve of the window is the opening. */
  let running: number | null = 0;
  let opening: number | null | undefined;
  const days: ReportRow[] = [];
  const byPoint: ReportRow[] = [];
  const shown: { taken: number | null; paid: number | null; due: number | null; dep: number; diff: number | null }[] = [];
  for (const d of dates) {
    const inWindow = d >= from;
    if (inWindow && opening === undefined) opening = running;
    const due = dueOf(d);
    const dep = deposited.get(d) ?? 0;
    const diff = due === null ? null : round2(due - dep);
    if (start !== null && d >= start) running = running === null || diff === null ? null : round2(running + diff);
    if (!inWindow) continue;

    const ps = points.filter((p) => p.d === d);
    for (const p of ps) {
      byPoint.push(row({ date: d, point: p.point, taken: n(p.taken), paid: n(p.paid), due: n(p.due) }));
    }
    const taken = ps.length ? add(ps.map((p) => n(p.taken))) : null;
    const paid = ps.length ? add(ps.map((p) => n(p.paid))) : null;
    const mine = [...new Set(slips.filter((s) => s.d === d).map((s) => s.slip))];
    const note = notes.find((x) => x.d === d)?.reason ?? null;
    days.push(row({
      date: d, taken, paid, due, deposited: dep, slips: mine.length ? mine.join(", ") : null,
      difference: diff, open: start !== null && d >= start ? running : null, note,
    }, mine.length === 1 ? { links: { slips: slipPath(property.code, mine[0]!) } } : {}));
    shown.push({ taken, paid, due, dep, diff });
  }
  const sum = (k: "taken" | "paid" | "due" | "diff") => add(shown.map((s) => s[k]));
  if (days.length) {
    days.push(total({
      date: "Total", taken: sum("taken"), paid: sum("paid"), due: sum("due"),
      deposited: round2(shown.reduce((s, x) => s + x.dep, 0)), slips: null, difference: sum("diff"),
      open: days[days.length - 1]!.cells["open"] as Cell, note: null,
    }));
  }
  if (byPoint.length) {
    const cell = (k: string) => add(byPoint.map((r) => r.cells[k] as number | null));
    byPoint.push(total({ date: "Total", point: null, taken: cell("taken"), paid: cell("paid"), due: cell("due") }));
  }

  /* Each slip once, its days under it: a collective slip's days together. */
  const slipRows: ReportRow[] = [];
  for (const batch of [...new Set(slips.map((s) => s.batch))]) {
    const lines = slips.filter((s) => s.batch === batch);
    const first = lines[0]!;
    slipRows.push(row({
      slip: first.slip, bank: first.bank, on: first.on,
      days: lines.map((l) => `${reportDate(l.d)}${l.d < from || l.d > last ? " (outside this report)" : ""}`).join(", "),
      count: lines.length,
      amount: round2(lines.reduce((s, l) => s + Number(l.amount), 0)),
      verified: lines.every((l) => l.verified) ? "Verified" : "Not yet",
    }, { links: { slip: slipPath(property.code, first.slip) } }));
  }
  if (slipRows.length) {
    slipRows.push(total({
      slip: "Total", count: slips.length, amount: round2(slips.reduce((s, l) => s + Number(l.amount), 0)),
    }));
  }

  if (opening === undefined) opening = running;

  return {
    report: "cash-reconciliation",
    title: "Cash reconciliation",
    property: heading(property),
    orientation: "landscape",
    facts: [
      { label: "From", value: from, kind: "date" },
      { label: "To", value: last < from ? to : last, kind: "date" },
      { label: "Not yet banked before", value: start === null ? null : opening, kind: "money" },
      { label: "Not yet banked at the end", value: start === null ? null : running, kind: "money" },
    ],
    sections: [
      {
        key: "by-day",
        title: "By day",
        columns: [
          col("date", "Day", "date"), col("taken", "Cash taken"), col("paid", "Paid out"),
          col("due", "Cash to deposit"), col("deposited", "Deposited"), col("slips", "Slips", "text"),
          col("difference", "Difference"), { ...col("open", "Not yet banked"), sum: false }, col("note", "Why it differs", "text"),
        ],
        rows: days,
        empty: "No cash point closed and nothing was deposited in these days.",
      },
      {
        key: "by-point",
        title: "By cash point",
        columns: [
          col("date", "Day", "date"), col("point", "Cash point", "text"), col("taken", "Cash taken"),
          col("paid", "Paid out"), col("due", "Cash to deposit"),
        ],
        rows: byPoint,
        empty: "No cash point closed in these days.",
      },
      {
        key: "slips",
        title: "Deposit slips",
        columns: [
          col("slip", "Slip", "text"), col("bank", "Bank", "text"), col("on", "Deposited on", "date"),
          col("days", "Days it banks", "text"), col("count", "Days", "count"), col("amount", "Amount"),
          col("verified", "Verified", "text"),
        ],
        rows: slipRows,
        empty: "Nothing was deposited for these days.",
      },
    ],
    footnotes: [
      "Cash taken: the front desk's cash receipts less cash handed back on refunds, and the restaurant's cash bills, cash tips and dues collected in cash, from each close of the day as its drawer or tin counts them.",
      "Paid out: the expenses that count in the drawer or tin - approved, or recorded before approvals began.",
      "Cash to deposit: each close's count less the float kept, plus what went to the safe, less change brought from it. A dash: a close kept no figure.",
      "Difference: the cash to deposit less what was deposited for that day. Above nil the bank is short of it (not yet banked); below, over.",
      start === null
        ? "Not yet banked is added up from the first day every close kept its float; none has yet."
        : `Not yet banked is added up from ${reportDate(start)}, the first day every close kept its float.`,
      "A collective slip shows against each day it banks, and whole in Deposit slips: every day it banks, a day outside these marked. A reversed deposit and its reversal add to nothing and are left out of the slips.",
      "Only days the night audit has closed.",
    ],
  };
}

/** The slip on the Cash deposits screen. */
const slipPath = (code: string, slip: string) => `/h/${code}/cash-deposits?slip=${encodeURIComponent(slip)}`;
