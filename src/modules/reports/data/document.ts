import { api, ApiError, downloadFile } from "@/lib/api";

/** The GSTR-1 file for a month (D27-383): the GST offline tool's JSON, made on
    the server from the GSTR-1 screen's own figures. Resolves to the file's name;
    a refusal throws with the server's sentences. */
export const downloadGstr1 = (hotelId: string, month: string) =>
  downloadFile(`/api/hotels/${hotelId}/reports/gstr-1.json?month=${month}`);

/* ══════════════════════════════════════════════════════════════════
   A REPORT, AS ONE OBJECT — the web's copy of the contract

   The server builds every report in the eZee layout as one document
   (api/src/modules/reports/document.ts, agreed with the master on
   17 September). The screen draws it with ReportView; the master's
   PDF, .xlsx and CSV routes take the same object on the server. These
   types are a copy of the server's. Change both, or neither.

   Values are raw: money in rupees, percent 0 to 100, dates
   "YYYY-MM-DD". A null is a figure this system does not hold, and
   prints "-", never 0.
   ══════════════════════════════════════════════════════════════════ */

export type CellKind =
  | "text" | "money" | "count" | "ratio" | "percent" | "date" | "datetime"
  /* Money with the ₹, as a list screen's file shows it (D27-383 item 1). */
  | "rupees";

export type Cell = string | number | null;

export interface ReportColumn {
  key: string;
  label: string;
  kind: CellKind;
  group?: string;
  /** false: a running figure, never added into a "Shown" total (audit 13). */
  sum?: false;
}

export interface ReportRow {
  kind: "row" | "total" | "band";
  indent?: 0 | 1 | 2 | 3;
  unit?: CellKind;
  cells: Record<string, Cell>;
  /** Column key -> the app's own path: that cell is drawn as a link (2 December). */
  links?: Record<string, string>;
}

export interface ReportSection {
  key: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  empty?: string;
  note?: string;
}

export interface ReportFact {
  label: string;
  value: Cell;
  kind: CellKind;
}

export interface ReportChart {
  kind: "bar";
  title: string;
  x: string[];
  unit: CellKind;
  series: Array<{ label: string; values: Array<number | null> }>;
}

export type ReportKey =
  | "night-audit" | "manager" | "city-ledger" | "no-show"
  | "monthly-occupancy" | "monthly-statistics" | "yearly-statistics"
  | "lodging-tax"
  /* The Store and the equipment register (phase 3A, D27-238, D27-240). */
  | "stock-on-hand" | "stock-movements" | "stock-consumption" | "stock-wastage"
  | "stock-count-differences" | "stock-dead" | "stock-cover" | "supplier-spend" | "equipment"
  | "bar-stock"
  | "voids"
  /* The restaurant's NC bills and each item sold, over any days (16 November). */
  | "nc-bills" | "item-sales"
  /* The excise registers, as the bar keeps them on paper (D27-361). */
  | "flr-daily" | "flr-monthly"
  /* What we owe suppliers, and what was paid (D27-370). */
  | "supplier-dues"
  /* TDS deducted from suppliers, and one supplier's statement (D27-372). */
  | "tds" | "supplier-statement"
  /* The petty cash book (D27-370). */
  | "petty-cash"
  /* The cash taken, to deposit and deposited, day by day (the owner, 2 December). */
  | "cash-reconciliation"
  /* Money owed by age, a statement of account, commission owed (D27-383 items 2, 3). */
  | "dues-by-age" | "company-statement" | "commission"
  /* GSTR-1, input tax credit, GST on advances (D27-383 item 4). */
  | "gstr-1" | "input-tax-credit" | "gst-advances"
  /* Every day use, its hours and its price (the owner's D7-1, 301). */
  | "day-use"
  /* Business, settlement and collection over any days (release 42, build 9). */
  | "business-activity";

export interface ReportDoc {
  /* ⚠ Kept identical to the server's copy, as the note at the top of both
     files insists. Widened by one word for purchasing (D18-3): a purchase
     order is drawn by the shared renderer rather than a second one, and it
     is NOT in REPORT_KEYS because it is not a report anybody runs.
     A group's rooming list likewise (D27-383 item 8). A list screen's file too (D27-383 item 1). */
  report: ReportKey | "purchase-order" | "rooming-list" | `group-${string}` | "list";
  title: string;
  property: { code: string; name: string; address: string | null; gstin: string | null; timezone?: string };
  orientation: "portrait" | "landscape";
  facts: ReportFact[];
  sections: ReportSection[];
  chart?: ReportChart;
  footnotes: string[];
  /** What a report's own filters offer, by parameter (Item sales: outlet,
      takenBy, kitchen); the screen draws its pickers from it. */
  choices?: Record<string, Array<{ value: string; label: string }>>;
}

export interface ReportQuery {
  asOn?: string;
  month?: string;
  year?: number;
  from?: string;
  ignoreZero?: boolean;
  /** Supplier statement: the supplier's id (D27-372). */
  supplier?: string;
  /** Statement of account: the account as the City ledger names it (D27-383). */
  account?: string;
  /** Business activity (release 42): its tab, and a column per day or per month. */
  by?: "business" | "settlement" | "collection";
  per?: "day" | "month";
  /** Item sales (release 44): outlet, bill type, who took the order and
      kitchen (ids), and the group or detailed view. */
  outlet?: string;
  billType?: "dine_in" | "parcel" | "room_service";
  takenBy?: string;
  kitchen?: string;
  mode?: "group" | "detail";
  /** Release 45: the till (the cashier who took payment), and a time of day "HH:MM" each day. */
  till?: string;
  timeFrom?: string;
  timeTo?: string;
}

/** Item sales' filters, as the server's routes read them. */
export const FILTER_KEYS = ["outlet", "billType", "takenBy", "kitchen", "mode", "till", "timeFrom", "timeTo"] as const;

/** The search and the sort, made on the server (api reports/view.ts, 2 December):
    the screen and the files ask the same, so the file is what is on screen. */
export interface ReportViewQuery {
  q?: string;
  /** "column:asc" or "column:desc". */
  sort?: string;
}
export const viewParams = (view: ReportViewQuery): Record<string, string> => ({
  ...(view.q ? { q: view.q } : {}),
  ...(view.sort ? { sort: view.sort } : {}),
});

/**
 * One report for one property. Null when the property is not one this
 * person may see; any other failure throws, so the screen can say the
 * report did not load rather than print an empty one as if nothing
 * happened.
 */
export async function getReport(
  hotelId: string, key: ReportKey, query: ReportQuery = {}, view: ReportViewQuery = {},
): Promise<ReportDoc | null> {
  if (!hotelId) return null;
  const params = new URLSearchParams(viewParams(view));
  if (query.asOn) params.set("asOn", query.asOn);
  if (query.month) params.set("month", query.month);
  if (query.year) params.set("year", String(query.year));
  if (query.from) params.set("from", query.from);
  if (query.ignoreZero !== undefined) params.set("ignoreZero", query.ignoreZero ? "1" : "0");
  if (query.supplier) params.set("supplier", query.supplier);
  if (query.account) params.set("account", query.account);
  if (query.by) params.set("by", query.by);
  if (query.per) params.set("per", query.per);
  for (const k of FILTER_KEYS) if (query[k]) params.set(k, query[k]);
  const qs = params.toString();
  try {
    return await api<ReportDoc>(
      `/api/hotels/${hotelId}/reports/${key}${qs ? `?${qs}` : ""}`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/* ── Several properties in one report (D27-383 item 6) ──────────────── */

/** The group reports, in the order the screen offers them, and what each asks. */
export const GROUP_REPORTS = [
  { key: "manager", title: "Manager report", asks: "date", money: false },
  { key: "monthly-statistics", title: "Monthly statistics", asks: "month", money: false },
  { key: "room-revenue", title: "Room revenue and occupancy", asks: "range", money: false },
  { key: "dues-by-age", title: "Money owed by age", asks: "date", money: true },
  { key: "restaurant-sales", title: "Restaurant sales", asks: "date", money: false },
] as const;
export type GroupReportKey = (typeof GROUP_REPORTS)[number]["key"];

/** The question as the server takes it: the properties by code, and the dates. */
export function groupQuery(hotels: string[], query: ReportQuery): string {
  const params = new URLSearchParams({ hotels: hotels.join(",") });
  if (query.asOn) params.set("asOn", query.asOn);
  if (query.month) params.set("month", query.month);
  if (query.from) params.set("from", query.from);
  return params.toString();
}

/** One group report. A refusal throws, with the server's sentence naming the property. */
export const getGroupReport = (key: GroupReportKey, hotels: string[], query: ReportQuery) =>
  api<ReportDoc>(`/api/group/reports/${key}?${groupQuery(hotels, query)}`);
