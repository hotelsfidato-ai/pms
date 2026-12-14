import { useState, type ReactNode } from "react";
import { dateShort } from "@/lib/format";
import { Input, NativeSelect, Segmented } from "@/components/ui";
import { DocumentReport } from "@/modules/reports/components/DocumentReport";
import { monthOf } from "@/modules/reports/data/statistics";
import { BUSINESS_DATE } from "@/data/repositories";
import type { ReportDoc, ReportKey, ReportQuery } from "@/modules/reports/data/document";

/* ══════════════════════════════════════════════════════════════════
   VOIDS (the owner's D27-370)

   The restaurant's voided bills, orders closed unpaid and struck dishes
   over a range of days, by outlet and day. The range starts as the
   business month so far; the server builds the one document, so the screen,
   the PDF and the Excel cannot disagree. NC bills and Item sales (the
   owner, 16 November) are the restaurant's other two over a range of days,
   and read the same way.
   ══════════════════════════════════════════════════════════════════ */

export default function VoidsPage() {
  return <WindowReport report="voids" title="Voids" what="the voids report" />;
}
export const NcBillsPage = () => <WindowReport report="nc-bills" title="NC bills" what="the NC bills" />;
export function ItemSalesPage() {
  /* Release 44 (pan-old-soft gap 2): HotelMate's item summary - outlet, bill
     type, who took the order and kitchen, by group or every item. The
     pickers' choices come with the report (its `choices`). */
  const [f, setF] = useState<Pick<ReportQuery, "outlet" | "billType" | "takenBy" | "kitchen" | "till">>({});
  /* The time of day (release 45): asked only when both ends are given. */
  const [clock, setClock] = useState({ from: "", to: "" });
  const [mode, setMode] = useState<"detail" | "group">("detail");
  const pick = (key: "outlet" | "takenBy" | "kitchen" | "till", label: string, choices: Array<{ value: string; label: string }>) => (
    <label className="text-sm text-grey-600 flex flex-col gap-1">
      {label}
      <NativeSelect className="w-44" value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value || undefined })}>
        <option value="">All</option>
        {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </NativeSelect>
    </label>
  );
  return (
    <WindowReport report="item-sales" title="Item sales" what="the item sales" extra={{ ...f, mode, ...(clock.from && clock.to ? { timeFrom: clock.from, timeTo: clock.to } : {}) }}
      more={(doc) => (
        <>
          {pick("outlet", "Outlet", doc?.choices?.["outlet"] ?? [])}
          <label className="text-sm text-grey-600 flex flex-col gap-1">
            Bill type
            <NativeSelect className="w-44" value={f.billType ?? ""}
              onChange={(e) => setF({ ...f, billType: (e.target.value || undefined) as ReportQuery["billType"] })}>
              <option value="">All</option>
              <option value="dine_in">Dine-in</option>
              <option value="parcel">Parcel</option>
              <option value="room_service">Room service</option>
            </NativeSelect>
          </label>
          {pick("takenBy", "Taken by", doc?.choices?.["takenBy"] ?? [])}
          {pick("kitchen", "Kitchen", doc?.choices?.["kitchen"] ?? [])}
          {pick("till", "Till", doc?.choices?.["till"] ?? [])}
          <label className="text-sm text-grey-600 flex flex-col gap-1">
            Time from
            <Input type="time" value={clock.from} onChange={(e) => setClock({ ...clock, from: e.target.value })} />
          </label>
          <label className="text-sm text-grey-600 flex flex-col gap-1">
            Time to
            <Input type="time" value={clock.to} onChange={(e) => setClock({ ...clock, to: e.target.value })} />
          </label>
          <Segmented<"detail" | "group"> value={mode} onChange={setMode} options={[
            { value: "group", label: "By group" },
            { value: "detail", label: "Detailed" },
          ]} />
        </>
      )} />
  );
}
/* Every day use with its hours (the owner's D7-1): the same From-To. */
export const DayUsePage = () => <WindowReport report="day-use" title="Day use" what="the day use report" />;

/** A report over From-To; it opens on the month so far unless `start` says otherwise. */
export function WindowReport({ report, title, what, start = monthOf(BUSINESS_DATE).from, extra, more }: {
  report: ReportKey; title: string; what: string; start?: string;
  /** More of the question (Item sales' filters), and their controls, drawn from the document. */
  extra?: ReportQuery; more?: (doc: ReportDoc | undefined) => ReactNode;
}) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(BUSINESS_DATE);
  /* A cleared box asks for nothing odd: it falls back to the default end of the range. */
  const first = from || start;
  const last = to || BUSINESS_DATE;
  return (
    <DocumentReport
      report={report}
      title={title}
      period={first === last ? dateShort(last) : `${dateShort(first)} to ${dateShort(last)}`}
      query={{ ...extra, from: first, asOn: last }}
      what={what}
      controls={(doc) => (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-grey-600 flex flex-col gap-1">
            From
            <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm text-grey-600 flex flex-col gap-1">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
          {more?.(doc)}
        </div>
      )}
    />
  );
}
