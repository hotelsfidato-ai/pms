import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { cn } from "@/lib/cn";
import { addDays, dateShort, isoDate, moneyPrecise, parseAmount, amountError } from "@/lib/format";
import { useUi } from "@/lib/ui";
import {
  Page, PageHeader, Card, Button, Skeleton, EmptyState, ReadFailed, DatePicker, Field, fieldProps, Input,
  Dialog, DialogContent, toast,
} from "@/components/ui";
import { getCardReconciliation, setCardCredit, type CardDay } from "@/modules/finance/data/money";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* ══════════════════════════════════════════════════════════════════
   CARD RECONCILIATION (release 44 FIN2, migration 330)

   Per day and card machine: the card money taken (the desk's payments and
   the restaurant's settled bills), the bank's credit typed by accounts from
   the statement, the commission - typed from the statement, and worked out
   from the machine's % beside it - and the difference in words. A check,
   like the cash count: nothing posts to the ledger. Every figure nobody
   has is a dash. Who reads it and who types is the server's rule.
   ══════════════════════════════════════════════════════════════════ */

const dash = (v: number | null) => (v === null ? "-" : moneyPrecise(v));

/** The difference in words: "Matches", "₹12.40 short", "₹5.00 more than expected". */
export function differenceWords(d: CardDay): string {
  if (d.credit === null) return d.machineId ? "Bank credit not typed yet" : "No machine named: cannot be matched";
  if (d.expected === null) return "Type the commission, or set the machine's %";
  if (d.difference === 0) return "Matches";
  return d.difference! < 0 ? `${moneyPrecise(-d.difference!)} short` : `${moneyPrecise(d.difference!)} more than expected`;
}

const EXPORT: ExportColumn<CardDay>[] = [
  { label: "Day", value: (x) => x.day, kind: "date" },
  { label: "Machine", value: (x) => x.machine },
  { label: "Bank", value: (x) => x.bank },
  { label: "Card taken", value: (x) => x.taken, kind: "money" },
  { label: "Commission %", value: (x) => x.commissionPct, kind: "percent" },
  { label: "Commission at %", value: (x) => x.commissionAtPct, kind: "money" },
  { label: "Commission typed", value: (x) => x.commissionTyped, kind: "money" },
  { label: "Expected credit", value: (x) => x.expected, kind: "money" },
  { label: "Bank credit", value: (x) => x.credit, kind: "money" },
  { label: "Difference", value: (x) => x.difference, kind: "money" },
  { label: "In words", value: (x) => differenceWords(x) },
];

export default function CardReconciliationPage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params["code"] ?? fallback;
  const today = isoDate(new Date());
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [typing, setTyping] = useState<CardDay | null>(null);
  const view = useQuery({
    queryKey: ["card-reconciliation", hotelId, from, to],
    queryFn: () => getCardReconciliation(hotelId, from, to),
    enabled: !!from && !!to && from <= to,
  });
  const days = view.data?.days;

  return (
    <Page>
      <PageHeader title="Card reconciliation"
        description="Each day's card money per machine against the bank's credit, less its commission. A check only: nothing here posts to the books." />
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <Field label="From">{(f) => <DatePicker id={f.id} value={from} onChange={setFrom} />}</Field>
        <Field label="To">{(f) => <DatePicker id={f.id} value={to} onChange={setTo} />}</Field>
        <span className="ml-auto"><ExportButtons screen="card-reconciliation" rows={days} columns={EXPORT} /></span>
      </div>
      {from > to ? <p className="text-sm text-brand-red-700">From is after To.</p>
        : view.isError ? (
          <Card><ReadFailed error={view.error} what="the card reconciliation" onRetry={() => void view.refetch()} /></Card>
        ) : !days ? <Skeleton className="h-64" />
        : days.length === 0 ? (
          <Card><EmptyState compact title="No card money taken and no bank credit typed in these days." /></Card>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm" data-card-reconciliation>
              <thead className="text-left text-grey-600 border-b border-grey-200">
                <tr>
                  <th className="px-3 py-2 font-medium">Day</th>
                  <th className="px-3 py-2 font-medium">Machine</th>
                  <th className="px-3 py-2 font-medium text-right">Card taken</th>
                  <th className="px-3 py-2 font-medium text-right">Commission</th>
                  <th className="px-3 py-2 font-medium text-right">Expected</th>
                  <th className="px-3 py-2 font-medium text-right">Bank credit</th>
                  <th className="px-3 py-2 font-medium">Difference</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-grey-200">
                {days.map((d) => (
                  <tr key={`${d.day}-${d.machineId ?? "none"}`}>
                    <td className="px-3 py-2 tabular whitespace-nowrap">{dateShort(d.day)}</td>
                    <td className="px-3 py-2">
                      <p className="text-ink-900">{d.machine}</p>
                      {d.bank && <p className="text-xs text-grey-500">{d.bank}</p>}
                    </td>
                    <td className="px-3 py-2 text-right tabular">{moneyPrecise(d.taken)}</td>
                    <td className="px-3 py-2 text-right tabular">
                      {/* Both ways (the brief): as typed, and at the machine's %. */}
                      <p>{d.commissionTyped !== null ? `${moneyPrecise(d.commissionTyped)} typed` : "-"}</p>
                      <p className="text-xs text-grey-500">
                        {d.commissionPct === null ? "no % set" : `${dash(d.commissionAtPct)} at ${d.commissionPct}%`}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right tabular">{dash(d.expected)}</td>
                    <td className="px-3 py-2 text-right tabular">{dash(d.credit)}</td>
                    <td className={cn("px-3 py-2",
                      d.difference !== null && d.difference < 0 ? "text-brand-red-700"
                        : d.difference === 0 ? "text-success" : "text-grey-700")}>
                      {differenceWords(d)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {view.data!.mayType && d.machineId && (
                        <Button variant="ghost" size="sm" onClick={() => setTyping(d)}>
                          {d.credit === null ? "Type credit" : "Change"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      {typing && <CreditDialog hotelId={hotelId} day={typing} onClose={() => setTyping(null)} />}
    </Page>
  );
}

function CreditDialog({ hotelId, day: d, onClose }: { hotelId: string; day: CardDay; onClose: () => void }) {
  const qc = useQueryClient();
  const [credit, setCredit] = useState(d.credit === null ? "" : String(d.credit));
  const [commission, setCommission] = useState(d.commissionTyped === null ? "" : String(d.commissionTyped));
  const [busy, setBusy] = useState(false);
  const save = async (clear: boolean) => {
    setBusy(true);
    const res = await setCardCredit(hotelId, {
      machineId: d.machineId!, day: d.day,
      credit: clear ? null : parseAmount(credit), commission: clear ? null : parseAmount(commission),
    });
    setBusy(false);
    if (!res.ok) return void toast.error("Not saved", res.reason);
    toast.success(clear ? "Bank credit cleared" : "Bank credit saved", `${d.machine}, ${dateShort(d.day)}`);
    await qc.invalidateQueries({ queryKey: ["card-reconciliation", hotelId] });
    onClose();
  };
  const wrong = amountError(credit) ?? amountError(commission);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={`${d.machine}, ${dateShort(d.day)}`}
        description={`${moneyPrecise(d.taken)} taken by card`}
        footer={
          <>
            {d.credit !== null && (
              <Button variant="secondary" className="mr-auto" disabled={busy} onClick={() => void save(true)}>Clear</Button>
            )}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!credit.trim() || !!wrong} onClick={() => void save(false)}>
              Save
            </Button>
          </>
        }>
        <div className="space-y-4">
          <Field label="Bank credit" error={amountError(credit)} hint="As the bank statement shows it, for this machine and day.">
            {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={credit} placeholder="-"
              onChange={(e) => setCredit(e.target.value)} />}
          </Field>
          <Field label="Commission" error={amountError(commission)}
            hint={d.commissionPct === null
              ? "From the statement. This machine has no % set."
              : `From the statement. Left blank: ${dash(d.commissionAtPct)}, at ${d.commissionPct}%.`}>
            {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={commission} placeholder="-"
              onChange={(e) => setCommission(e.target.value)} />}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
