import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { dateShort } from "@/lib/format";
import {
  Page, PageHeader, Card, Skeleton, EmptyState, ErrorState, Field, fieldProps, Input,
  ReadFailed, readProblem,
} from "@/components/ui";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { getPending, getReport, rupees, type ReportRow } from "@/modules/laundry/data/outside";

/* ══════════════════════════════════════════════════════════════════
   PENDING, AND THE REPORT

   Pending: every item still out at an outside laundry, oldest first, with
   how long it has been out. The report: what was sent, came back and was
   billed over any From-To - each counted on its own date (the note's, the
   receipt's, the bill's). A cancelled note is left out. Paise, whole.
   ══════════════════════════════════════════════════════════════════ */

/* The report as a file (release 44): what the table shows; nothing billed is a dash. */
const REPORT_COLUMNS: ExportColumn<ReportRow>[] = [
  { label: "Laundry", value: (r) => r.laundry }, { label: "Item", value: (r) => r.itemName },
  { label: "Sent", value: (r) => r.sent, kind: "count" }, { label: "Came back", value: (r) => r.back, kind: "count" },
  { label: "Billed", value: (r) => r.billedQty, kind: "count" },
  { label: "Amount billed", value: (r) => (r.billedQty === 0 ? null : r.billedPaise / 100), kind: "money" },
];

const TH = "px-3 h-10 text-2xs font-semibold uppercase tracking-wide text-grey-500 whitespace-nowrap";

export default function OutsidePendingPage() {
  const { code = "" } = useParams<{ code: string }>();
  const pq = useQuery({ queryKey: ["laundry", "outside", "pending", code], queryFn: () => getPending(code), enabled: !!code });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const today = pq.data?.today ?? "";
  const f = from || (today ? `${today.slice(0, 7)}-01` : "");
  const t = to || today;
  const rq = useQuery({
    queryKey: ["laundry", "outside", "report", code, f, t],
    queryFn: () => getReport(code, f, t), enabled: !!code && !!f && !!t && f <= t,
  });

  if (readProblem(pq.error)?.kind === "refused") {
    return <Page><PageHeader title="Pending and report" /><ReadFailed error={pq.error} what="the pending linen" onRetry={() => void pq.refetch()} /></Page>;
  }

  return (
    <Page>
      <PageHeader
        title="Pending and report"
        description="What is still at an outside laundry, and what was sent, came back and was billed over any period."
        breadcrumbs={[{ label: "Sent to laundry", to: `/h/${code}/laundry/outside/sent` }, { label: "Pending and report" }]}
      />

      <p className="text-md font-semibold text-ink-900 mb-2">Still at the laundry</p>
      {pq.data === undefined ? (
        pq.isError ? <Card><ErrorState title="The pending list did not load" error={pq.error} onRetry={() => void pq.refetch()} /></Card>
          : <Skeleton className="h-40 rounded-lg" />
      ) : pq.data.rows.length === 0 ? (
        <Card><EmptyState title="Nothing is pending" description="Every piece sent to an outside laundry has come back." /></Card>
      ) : (
        <Card className="overflow-hidden mb-6">
          <div className="overflow-x-auto scrollbar-quiet">
            <table className="w-full text-sm">
              <thead className="bg-grey-50 border-b border-grey-200">
                <tr>
                  <th className={`${TH} text-left`}>Laundry</th><th className={`${TH} text-left`}>Item</th>
                  <th className={`${TH} text-left`}>Note</th><th className={`${TH} text-right`}>Sent</th>
                  <th className={`${TH} text-right`}>Pending</th><th className={`${TH} text-right`}>Days out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-grey-100">
                {pq.data.rows.map((r) => (
                  <tr key={`${r.noteId}${r.itemName}`}>
                    <td className="px-3 py-2">{r.laundry}</td>
                    <td className="px-3 py-2">{r.itemName}</td>
                    <td className="px-3 py-2"><Link className="text-brand-orange-700" to={`/h/${code}/laundry/outside/sent/${r.noteId}`}>{r.number}</Link> · {dateShort(r.sentOn)}</td>
                    <td className="px-3 py-2 text-right tabular">{r.sent}</td>
                    <td className="px-3 py-2 text-right tabular font-semibold">{r.pending}</td>
                    <td className="px-3 py-2 text-right tabular">{r.daysOut}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-3 py-2 text-sm text-grey-600 border-t border-grey-100">
            {pq.data.totals.map((x) => `${x.laundry}: ${x.itemName} ${x.pending}`).join(" · ")}
          </p>
        </Card>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 mb-2 mt-6">
        <p className="text-md font-semibold text-ink-900">Sent, back and billed</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From">{(p) => <Input {...fieldProps(p)} type="date" value={f} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{(p) => <Input {...fieldProps(p)} type="date" value={t} onChange={(e) => setTo(e.target.value)} />}</Field>
          <ExportButtons screen="laundry-outside-report" rows={f <= t ? rq.data?.rows : undefined} columns={REPORT_COLUMNS}
            facts={[["From", f], ["To", t]]} />
        </div>
      </div>
      {f > t ? (
        <Card><p className="p-4 text-sm text-brand-red-700">The From date is after the To date.</p></Card>
      ) : rq.data === undefined ? (
        rq.isError ? <Card><ErrorState title="The report did not load" error={rq.error} onRetry={() => void rq.refetch()} /></Card> : <Skeleton className="h-40 rounded-lg" />
      ) : rq.data.rows.length === 0 ? (
        <Card><EmptyState title="Nothing in these dates" description="No linen was sent, came back or was billed between these dates." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto scrollbar-quiet">
            <table className="w-full text-sm">
              <thead className="bg-grey-50 border-b border-grey-200">
                <tr>
                  <th className={`${TH} text-left`}>Laundry</th><th className={`${TH} text-left`}>Item</th>
                  <th className={`${TH} text-right`}>Sent</th><th className={`${TH} text-right`}>Came back</th>
                  <th className={`${TH} text-right`}>Billed</th><th className={`${TH} text-right`}>Amount billed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-grey-100">
                {rq.data.rows.map((r) => (
                  <tr key={`${r.laundry}${r.itemName}`}>
                    <td className="px-3 py-2">{r.laundry}</td><td className="px-3 py-2">{r.itemName}</td>
                    <td className="px-3 py-2 text-right tabular">{r.sent}</td><td className="px-3 py-2 text-right tabular">{r.back}</td>
                    <td className="px-3 py-2 text-right tabular">{r.billedQty}</td><td className="px-3 py-2 text-right tabular">{r.billedQty === 0 ? "-" : rupees(r.billedPaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold border-t border-grey-200">
                  <td className="px-3 py-2" colSpan={2}>Total</td>
                  <td className="px-3 py-2 text-right tabular">{rq.data.totals.sent}</td>
                  <td className="px-3 py-2 text-right tabular">{rq.data.totals.back}</td>
                  <td className="px-3 py-2 text-right tabular">{rq.data.totals.billedQty}</td>
                  <td className="px-3 py-2 text-right tabular">{rq.data.totals.billedQty === 0 ? "-" : rupees(rq.data.totals.billedPaise)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
    </Page>
  );
}
