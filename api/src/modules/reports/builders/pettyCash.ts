import type { Client } from "../../../db.ts";
import { col, row, total, round2, reportDate, type Cell, type ReportDoc, type ReportRow, type ReportSection } from "../document.ts";
import { heading, type Property } from "../figures.ts";

/* ══════════════════════════════════════════════════════════════════
   THE PETTY CASH BOOK (the owner's D27-370, 27 October; its money in and
   its balance, 3 December)

   Per cash point - the front desk's drawers as one, each restaurant tin -
   every Cash in (money in, who gave it) and every expense (paid out, its
   category) in date order, with who recorded it, its yes, whether its
   photo is on it, and the balance after it; the opening and the closing
   balance; the money in and out. Then all the cash points together, and
   the expenses by category.

   A BALANCE COUNTS WHAT THE DRAWER COUNTS: an expense approved, or recorded
   before approvals began (app.cash_expense_counts, 189 - D27-242). One
   waiting for a yes or refused is listed and leaves the balance as it was.
   Money in always counts.

   THE BOOK STARTS AT ITS FIRST CASH IN THAT SAYS WHO GAVE IT (290). Before
   that, money in was change from the safe and the expenses came out of the
   takings: no fund was recorded, so there is no balance to carry, and none
   is assumed. Those lines are listed with a dash for the balance; the
   opening balance is a dash unless the book started before the first day
   asked; a cash point with no such Cash in yet says so and shows its
   movements only.

   The restaurant's by its business day; the front desk's by the business
   day its drawer opened on (cashier_shifts.business_date - a movement
   carries no date of its own).
   ══════════════════════════════════════════════════════════════════ */

const STATE: Record<string, string> = {
  pending: "Waiting", clarify: "Asked for more", approved: "Approved", rejected: "Refused",
};
const SOURCE: Record<string, string> = {
  owner: "The owner", office: "The office", bank: "Bank withdrawal", other: "Other",
};
const CATEGORIES = ["Kitchen", "Housekeeping", "Maintenance", "Office", "Other"];

type Line = {
  id: string; tbl: string; point: string; place: string; day: string; kind: "expense" | "top_up";
  category: string | null; source: string | null; reason: string; amount: string;
  by: string | null; status: string | null; counts: boolean; photo: boolean;
};

/** Where the report opens a line's photo (Ledgers.tsx's PettyCashPage). */
const photoLink = (l: Line) =>
  `/reports/petty-cash?photo=${l.tbl === "cashier_movements" ? "desk" : "till"}.${l.id}`;

const add = (vs: (number | null)[]) =>
  (vs.some((v) => v === null) ? null : round2(vs.reduce<number>((s, v) => s + v!, 0)));

export async function pettyCashReport(
  client: Client, property: Property, from: string, to: string,
): Promise<ReportDoc> {
  /* Every line to the last day: the balance needs the days before the window. */
  const { rows: all } = await client.query<Line>(
    `with e as (
       select m.business_date as day, o.id::text as point, o.name as place, m.kind, m.category, m.source,
              m.reason, m.amount, m.recorded_by, m.recorded_at, m.id, 'pos_cash_movements' as tbl
         from pos_cash_movements m join pos_outlets o on o.id = m.outlet_id
        where m.hotel_id = $1 and m.kind in ('expense', 'top_up') and m.business_date <= $2::date
       union all
       select cs.business_date, 'desk', 'Front desk', m.kind, m.category, m.source,
              m.reason, m.amount, m.recorded_by, m.recorded_at, m.id, 'cashier_movements'
         from cashier_movements m join cashier_shifts cs on cs.id = m.shift_id
        where m.hotel_id = $1 and m.kind in ('expense', 'top_up') and cs.business_date <= $2::date)
     select e.id::text, e.tbl, e.point, e.place, to_char(e.day, 'YYYY-MM-DD') as day, e.kind,
            e.category, e.source, e.reason, e.amount::text as amount,
            /* A colleague's name through app.colleague_name (096), as Cashier shift
               reads it: app.hotel_people left out the Owner, a group administrator
               rostered at no hotel (D19-2). */
            coalesce(s.full_name, app.colleague_name(e.recorded_by, $1)) as by,
            (select a.status from approvals a where a.subject_table = e.tbl and a.subject_id = e.id
              order by a.requested_at desc limit 1) as status,
            e.kind = 'top_up' or app.cash_expense_counts(e.tbl, e.id) as counts,
            exists (select 1 from attachments a where a.subject_table = e.tbl and a.subject_id = e.id) as photo
       from e
       left join staff s on s.id = e.recorded_by
      order by e.day, e.recorded_at`,
    [property.id, to]);

  const inWindow = (l: Line) => l.day >= from;
  const shown = all.filter(inWindow);

  /* The cash points: the front desk first, then the tins by name. */
  const points = [...new Map(all.map((l) => [l.point, l.place])).entries()]
    .sort(([a, x], [b, y]) => (a === "desk" ? -1 : b === "desk" ? 1 : x.localeCompare(y)));

  const summary: ReportRow[] = [];
  const books: ReportSection[] = [];
  const sums: { opening: number | null; in: number; out: number; closing: number | null }[] = [];

  for (const [point, place] of points) {
    const lines = all.filter((l) => l.point === point);
    const start = lines.findIndex((l) => l.kind === "top_up" && l.source !== null);
    /* The balance after each line: null before the book starts. */
    let balance: number | null = null;
    const after = lines.map((l, i) => {
      if (i === start) balance = 0;
      if (balance !== null && l.counts) balance = round2(balance + (l.kind === "top_up" ? 1 : -1) * Number(l.amount));
      return balance;
    });
    const firstShown = lines.findIndex(inWindow);
    const before = firstShown === -1 ? lines.length : firstShown;
    const opening = before > 0 ? after[before - 1]! : null;
    const mine = lines.slice(before);
    if (!mine.length && opening === null) continue;

    const counted = (kind: Line["kind"]) =>
      round2(mine.filter((l) => l.kind === kind && l.counts).reduce((s, l) => s + Number(l.amount), 0));
    const moneyIn = counted("top_up");
    const paidOut = counted("expense");
    const closing = mine.length ? after[lines.length - 1]! : opening;

    const rows: ReportRow[] = [row({ date: from, line: "Opening balance", balance: opening })];
    mine.forEach((l, i) => {
      const money = l.kind === "top_up";
      rows.push(row({
        date: l.day, line: money ? "Money in" : "Paid out",
        from: money ? (l.source ? SOURCE[l.source] ?? l.source : null) : l.category,
        reason: l.reason,
        in: money ? Number(l.amount) : null, out: money ? null : Number(l.amount),
        balance: after[before + i]!,
        by: l.by,
        approval: money ? null : l.status === null ? "Not asked" : STATE[l.status] ?? l.status,
        photo: l.photo ? "Yes" : "No",
      }, l.photo ? { links: { photo: photoLink(l) } } : {}));
    });
    rows.push(total({ date: to, line: "Closing balance", in: moneyIn, out: paidOut, balance: closing }));

    const note = start === -1
      ? "No Cash in here says who gave it yet, so this book has no balance: the movements only."
      : start >= before
        ? `The book starts at its first Cash in that says who gave it, on ${reportDate(lines[start]!.day)}: there is no balance before it.`
        : undefined;
    books.push({
      key: `book-${point}`,
      title: `${place}: the petty cash book`,
      columns: [
        col("date", "Date", "date"), col("line", "Line", "text"), col("from", "From, or category", "text"),
        col("reason", "What it was for", "text"), col("in", "Money in", "money"), col("out", "Paid out", "money"),
        { ...col("balance", "Balance", "money"), sum: false },
        col("by", "Recorded by", "text"), col("approval", "Approval", "text"), col("photo", "Photo", "text"),
      ],
      rows,
      ...(note ? { note } : {}),
    });
    summary.push(row({ point: place, opening, in: moneyIn, out: paidOut, closing }));
    sums.push({ opening, in: moneyIn, out: paidOut, closing });
  }
  if (summary.length) {
    summary.push(total({
      point: "All cash points", opening: add(sums.map((s) => s.opening)),
      in: round2(sums.reduce((s, x) => s + x.in, 0)), out: round2(sums.reduce((s, x) => s + x.out, 0)),
      closing: add(sums.map((s) => s.closing)),
    }));
  }

  /* By category: the window's expenses, the five, then those from before them (a dash). */
  const spent = shown.filter((l) => l.kind === "expense");
  const sum = (ls: Line[], keep: (l: Line) => boolean): Cell =>
    ls.some(keep) ? round2(ls.filter(keep).reduce((s, l) => s + Number(l.amount), 0)) : null;
  const waits = (l: Line) => l.status === "pending" || l.status === "clarify";
  const refused = (l: Line) => l.status === "rejected";
  const catRow = (category: string | null, ls: Line[]) => row({
    category, count: ls.length, counted: sum(ls, (l) => l.counts), waiting: sum(ls, waits), refused: sum(ls, refused),
  });
  const byCategory = [
    ...CATEGORIES.map((k) => catRow(k, spent.filter((r) => r.category === k))),
    ...(spent.some((r) => r.category === null) ? [catRow(null, spent.filter((r) => r.category === null))] : []),
  ];
  if (spent.length) byCategory.push({ ...catRow("Total", spent), kind: "total" });

  const empty = "Nothing went into or out of a drawer or a tin's petty cash in these days.";
  return {
    report: "petty-cash",
    title: "Petty cash",
    property: heading(property),
    orientation: "landscape",
    facts: [
      { label: "From", value: from, kind: "date" },
      { label: "To", value: to, kind: "date" },
      /* The proof (the owner, 3 December): what is still without it. */
      { label: "Expenses without a photo", value: spent.filter((l) => !l.photo).length, kind: "count" },
    ],
    sections: [
      {
        key: "in-all",
        title: "All cash points",
        columns: [
          col("point", "Cash point", "text"), { ...col("opening", "Opening balance", "money"), sum: false },
          col("in", "Money in", "money"), col("out", "Paid out", "money"),
          { ...col("closing", "Closing balance", "money"), sum: false },
        ],
        rows: summary,
        empty,
      },
      ...books,
      {
        key: "by-category",
        title: "By category",
        columns: [
          col("category", "Category", "text"), col("count", "Expenses", "count"),
          col("counted", "Counted", "money"), col("waiting", "Waiting for a yes", "money"),
          col("refused", "Refused", "money"),
        ],
        rows: spent.length ? byCategory : [],
        empty: "Nothing was paid out of a drawer or a tin in these days.",
      },
    ],
    footnotes: [
      "A balance and a total count an expense once it is approved, as the drawer and the tin count it; one recorded before approvals began counts as it is. One waiting for a yes or refused is listed and not taken off.",
      "A book starts at its first Cash in that says who gave it (from 3 December 2026). Before it there was no petty cash fund on record, so its lines show a dash for the balance and no opening balance is assumed.",
      "The restaurant's lines by their business day; the front desk's by the business day the drawer opened on.",
      "A dash for the category is an expense recorded before categories began (27 October 2026); a dash for who gave money in is a Cash in from before 3 December 2026.",
    ],
  };
}
