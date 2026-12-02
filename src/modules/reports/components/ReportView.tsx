import { Fragment } from "react";
import { Link } from "react-router";
import { useRole } from "@/lib/session";
import { mayReach } from "@/components/app/navigation";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList,
  ResponsiveContainer, Legend,
} from "recharts";
import { cn } from "@/lib/cn";
import { DOC_TH } from "@/components/ui";
import { moneyPrecise, number, percent, dateReport, dateTimeReport, isValidDate } from "@/lib/format";
import type {
  ReportDoc, ReportSection, ReportColumn, ReportRow, Cell, CellKind, ReportFact,
} from "@/modules/reports/data/document";

/* ══════════════════════════════════════════════════════════════════
   REPORT VIEW — draws any report document

   Every report in the owner's eZee layout (D17-62) arrives from the
   server as one ReportDoc, and this is the one thing that draws them on
   screen, in the Fidato look (D17-70): sections under a band, a header
   that spans its groups, totals ruled off, negatives in red, a dash for
   a figure this system does not hold. The header is the printed
   documents' (D27-52): small capitals over a 2px ink rule, and the
   table's outer columns sit flush with the masthead above them. The
   master's PDF and .xlsx draw the same object on the server, so what is
   on screen is what prints.
   ══════════════════════════════════════════════════════════════════ */

/** A figure nobody holds (D17-49): a short hyphen, never a zero. */
export const NO_FIGURE = "-";

/** Dates as the owner's eZee reports print them (D17-77): 25/08/2026. */
export function formatCell(value: Cell, kind: CellKind, timeZone = "Asia/Kolkata"): string {
  if (value === null || value === undefined || value === "") return NO_FIGURE;
  if (typeof value === "string") {
    /* A label in a date column ("Total") is words, not a broken date. */
    if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return dateReport(value);
    if (kind === "datetime" && isValidDate(value)) return dateTimeReport(value, timeZone);
    return value;
  }
  switch (kind) {
    case "money": case "rupees": return moneyPrecise(value);
    case "percent": return percent(value, 2);
    case "count": return number(value);
    case "ratio": return number(Math.round(value * 100) / 100);
    default: return String(value);
  }
}

const numeric = (kind: CellKind) => kind !== "text" && kind !== "date" && kind !== "datetime";

export function factsLine(facts: ReportFact[], timeZone?: string) {
  return facts.map((f) => `${f.label} ${formatCell(f.value, f.kind, timeZone)}`).join("   ");
}

/** The column the server sorted by (reports/view.ts), as the address says it. */
export type ReportSort = { key: string; dir: "asc" | "desc" } | null;

export function ReportView({ doc, sort, onSort }: {
  doc: ReportDoc;
  /** With onSort, the headings sort the report (on the server: the files follow). */
  sort?: ReportSort;
  onSort?: (key: string) => void;
}) {
  const runs = runsOf(doc.sections);
  /* A link is drawn only where this person may go; else the words (mayReach fails closed). */
  const role = useRole();
  const reach = (path: string) => mayReach(role, path.split("?")[0]!);
  return (
    <div data-report={doc.report}>
      {runs.map((run) => (
        <table key={run[0]!.key} className="w-full border-collapse text-sm not-first:mt-6">
          <Head columns={run[0]!.columns} sort={sort ?? null} onSort={onSort} />
          {run.map((section) => (
            <SectionBody key={section.key} section={section} timeZone={doc.property.timezone ?? "Asia/Kolkata"} reach={reach} />
          ))}
        </table>
      ))}

      {doc.chart && <Chart doc={doc} />}

      {doc.footnotes.length > 0 && (
        <div className="mt-4 pt-3 border-t border-grey-200 space-y-1">
          {doc.footnotes.map((f) => (
            <p key={f} className="text-2xs text-grey-500 leading-relaxed">* {f}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sections with the same columns share one header, as the exports do. */
function runsOf(sections: ReportSection[]): ReportSection[][] {
  const same = (a: ReportColumn[], b: ReportColumn[]) =>
    a.length === b.length && a.every((c, i) => c.key === b[i]!.key && c.label === b[i]!.label);
  const runs: ReportSection[][] = [];
  for (const s of sections) {
    const last = runs.at(-1);
    if (last && same(last[0]!.columns, s.columns)) last.push(s);
    else runs.push([s]);
  }
  return runs;
}

/* On screen the column names read as words, darker (the owner, 2 December:
   "the headings are not very clear"); on paper the small capitals stay. */
export const SCREEN_TH = "normal-case tracking-normal text-grey-600 print:uppercase print:tracking-[0.08em] print:text-grey-500";
const TH = cn(DOC_TH, SCREEN_TH, "px-3 pt-2 align-bottom");

/** The table's first and last columns lose their outer padding, so the
    report lines up with the masthead and the footer's rule. */
const edge = (first: boolean, last: boolean) => cn(first && "pl-0", last && "pr-0");

function Head({ columns, sort, onSort }: { columns: ReportColumn[]; sort: ReportSort; onSort?: (key: string) => void }) {
  const grouped = columns.some((c) => c.group);
  const firstKey = columns[0]?.key;
  const lastKey = columns.at(-1)?.key;
  /* A heading that sorts says which way it does, to the eye and to a screen reader. */
  const ariaSort = (key: string) => !onSort ? undefined
    : sort?.key !== key ? "none" as const : sort.dir === "asc" ? "ascending" as const : "descending" as const;
  const label = (key: string, text: string) => !onSort ? text : (
    <button
      type="button"
      onClick={() => onSort(key)}
      className="inline-flex items-center gap-1 [text-transform:inherit] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange rounded-sm"
    >
      {text}
      <span aria-hidden className={cn("text-[0.6rem]", sort?.key !== key && "invisible")}>
        {sort?.key === key && sort.dir === "desc" ? "▼" : "▲"}
      </span>
    </button>
  );
  if (!grouped) {
    return (
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={c.key} scope="col" aria-sort={ariaSort(c.key)} className={cn(TH, numeric(c.kind) ? "text-right" : "text-left", edge(i === 0, i === columns.length - 1))}>
              {label(c.key, c.label)}
            </th>
          ))}
        </tr>
      </thead>
    );
  }

  /* Consecutive columns of one group get one heading across them. */
  const top: Array<{ label: string; span: number; group: boolean; kind: CellKind; key: string }> = [];
  for (const c of columns) {
    const last = top.at(-1);
    if (c.group && last?.group && last.label === c.group) last.span += 1;
    else top.push({ label: c.group ?? c.label, span: 1, group: Boolean(c.group), kind: c.kind, key: c.key });
  }
  return (
    <thead>
      <tr>
        {top.map((t, i) => (
          <th
            key={t.key}
            scope="col"
            colSpan={t.group ? t.span : undefined}
            rowSpan={t.group ? undefined : 2}
            aria-sort={t.group ? undefined : ariaSort(t.key)}
            className={cn(
              TH,
              /* A group's own label sits over a hairline; the ink rule is
                 under the columns it spans. */
              t.group ? "text-center border-b border-grey-200" : numeric(t.kind) ? "text-right" : "text-left",
              edge(i === 0, i === top.length - 1),
            )}
          >
            {t.group ? t.label : label(t.key, t.label)}
          </th>
        ))}
      </tr>
      <tr>
        {columns.filter((c) => c.group).map((c) => (
          <th key={c.key} scope="col" aria-sort={ariaSort(c.key)} className={cn(TH, numeric(c.kind) ? "text-right" : "text-left", edge(c.key === firstKey, c.key === lastKey))}>
            {label(c.key, c.label)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

type Reach = (path: string) => boolean;

function SectionBody({ section, timeZone, reach }: { section: ReportSection; timeZone: string; reach: Reach }) {
  const span = section.columns.length;
  return (
    <tbody>
      <tr>
        <th
          colSpan={span}
          scope="colgroup"
          className="pl-0 pr-3 pt-4 pb-1.5 text-left text-sm font-semibold text-brand-orange-700 border-b border-grey-200"
        >
          {section.title}
        </th>
      </tr>
      {section.rows.length === 0 ? (
        <tr>
          <td colSpan={span} className="px-0 py-3 text-sm text-grey-500">
            {section.empty ?? "Nothing to report."}
          </td>
        </tr>
      ) : (
        section.rows.map((r, i) => (
          <Line key={i} row={r} columns={section.columns} timeZone={timeZone} reach={reach} />
        ))
      )}
      {section.note && (
        <tr>
          <td colSpan={span} className="px-0 pb-3 pt-1 text-2xs text-grey-500 leading-relaxed">
            {section.note}
          </td>
        </tr>
      )}
    </tbody>
  );
}

/* Steps of 16px from the flush left edge. */
const INDENT = ["pl-0", "pl-4", "pl-8", "pl-12"];

function Line({ row, columns, timeZone, reach }: { row: ReportRow; columns: ReportColumn[]; timeZone: string; reach: Reach }) {
  if (row.kind === "band") {
    const first = columns[0]!;
    return (
      <tr>
        <td colSpan={columns.length} className="px-0 pt-3 pb-1 text-sm font-semibold text-ink-900">
          {formatCell(row.cells[first.key] ?? null, "text")}
        </td>
      </tr>
    );
  }
  const isTotal = row.kind === "total";
  return (
    <tr
      className={cn(
        isTotal
          ? "border-y border-dashed border-grey-400 font-semibold text-ink-900"
          : "border-b border-grey-100",
      )}
    >
      {columns.map((c, i) => {
        const kind = numeric(c.kind) && row.unit ? row.unit : c.kind;
        const value = row.cells[c.key] ?? null;
        const isNumber = numeric(c.kind);
        /* A total row leaves its empty words blank. A dash means "this
           system does not hold the figure", and a total has no guest. */
        const blank = value === null && !isNumber && isTotal;
        const text = blank ? "" : formatCell(value, kind, timeZone);
        /* A bill's number opens the bill (the owner, 2 December), in this tab. */
        const link = value !== null ? row.links?.[c.key] : undefined;
        return (
          <td
            key={c.key}
            className={cn(
              "px-3 py-1.5 align-top",
              isNumber ? "text-right tabular whitespace-nowrap" : "text-left",
              String(value ?? "").length <= 22 ? "whitespace-nowrap" : undefined,
              i === 0 && INDENT[row.indent ?? 0],
              i === columns.length - 1 && "pr-0",
              value === null && "text-grey-500",
              typeof value === "number" && value < 0 && kind === "money" && "text-brand-red",
            )}
          >
            {link && reach(link) ? (
              <Link to={link} className="text-brand-orange-700 hover:text-brand-orange-800 hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange rounded-sm">
                {text}
              </Link>
            ) : text}
          </td>
        );
      })}
    </tr>
  );
}

function Chart({ doc }: { doc: ReportDoc }) {
  const chart = doc.chart!;
  const series = chart.series[0];
  if (!series) return null;
  const data = chart.x.map((x, i) => ({ x, value: series.values[i] ?? 0 }));

  return (
    <Fragment>
      <p className="pt-5 text-center text-md font-semibold text-ink-900">{chart.title}</p>
      {/* A day's number stays readable: on a narrow screen the chart
          scrolls inside the report rather than squeezing 31 days. */}
      <div className="pb-4 h-80 min-w-[40rem]" role="img" aria-label={chart.title}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 24, right: 8, bottom: 4, left: -12 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--color-grey-200)" />
            <XAxis
              dataKey="x"
              interval={0}
              tick={{ fontSize: 12, fill: "var(--color-grey-600)" }}
              axisLine={{ stroke: "var(--color-grey-300)" }}
              tickLine={false}
            />
            <YAxis
              domain={chart.unit === "percent" ? [0, 120] : [0, "auto"]}
              ticks={chart.unit === "percent" ? [0, 20, 40, 60, 80, 100, 120] : undefined}
              tick={{ fontSize: 12, fill: "var(--color-grey-600)" }}
              axisLine={false}
              tickLine={false}
            />
            <Legend verticalAlign="top" align="right" iconType="square" wrapperStyle={{ fontSize: 12 }} />
            <Bar
              dataKey="value"
              name={series.label}
              fill="var(--color-brand-tangerine)"
              isAnimationActive={false}
            >
              <LabelList
                dataKey="value"
                position="top"
                style={{ fontSize: 12, fill: "var(--color-grey-700)" }}
                formatter={(v: unknown) => (typeof v === "number" ? String(v) : "")}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Fragment>
  );
}

/** Every section as CSV lines, one after another — until the master's
    server CSV and .xlsx replace this button. */
export function documentCsv(doc: ReportDoc) {
  const width = Math.max(1, ...doc.sections.map((s) => s.columns.length));
  const rows: unknown[][] = [];
  for (const s of doc.sections) {
    rows.push([s.title]);
    rows.push(s.columns.map((c) => (c.group ? `${c.group} ${c.label}` : c.label)));
    for (const r of s.rows) {
      rows.push(s.columns.map((c) => r.cells[c.key] ?? null));
    }
    rows.push([]);
  }
  if (doc.chart) {
    rows.push([doc.chart.title]);
    for (const s of doc.chart.series) {
      rows.push(["", ...doc.chart.x]);
      rows.push([s.label, ...s.values]);
    }
  }
  return {
    headers: [doc.title, ...Array(width - 1).fill("")] as string[],
    rows,
  };
}
