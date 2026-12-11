import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Plus, Receipt } from "lucide-react";
import { dateShort } from "@/lib/format";
import {
  Page, PageHeader, Card, Button, Skeleton, EmptyState, ErrorState, Dialog, DialogContent,
  Field, fieldProps, Input, NativeSelect, Checkbox, toast, ReadFailed, readProblem,
} from "@/components/ui";
import {
  getBills, getLaundries, getUnbilled, addBill, paiseOf, rupees, type Bill,
} from "@/modules/laundry/data/outside";

/* ══════════════════════════════════════════════════════════════════
   THE LAUNDRY'S BILL, against what came back

   The bill is typed as the laundry wrote it: a count and a rate per item.
   It is compared with what came back on the receipts it covers and with
   the rate agreed for that laundry, and every difference is said in words.
   Nothing is guessed: a rate left blank is refused, never made zero.
   ══════════════════════════════════════════════════════════════════ */

export default function OutsideBillsPage() {
  const { code = "" } = useParams<{ code: string }>();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["laundry", "outside", "bills", code], queryFn: () => getBills(code), enabled: !!code });

  if (readProblem(q.error)?.kind === "refused") {
    return <Page><PageHeader title="Laundry bills" /><ReadFailed error={q.error} what="the laundry bills" onRetry={() => void q.refetch()} /></Page>;
  }
  return (
    <Page>
      <PageHeader
        title="Laundry bills"
        description="What the outside laundries billed, checked against the linen that came back and the rate agreed."
        breadcrumbs={[{ label: "Laundry", to: `/h/${code}/laundry` }, { label: "Laundry bills" }]}
        primary={<Button variant="primary" leadingIcon={<Plus />} onClick={() => setAdding(true)}>Enter a bill</Button>}
      />
      {q.data === undefined ? (
        q.isError ? <Card><ErrorState title="The bills did not load" error={q.error} onRetry={() => void q.refetch()} /></Card>
          : <Skeleton className="h-48 rounded-lg" />
      ) : q.data.bills.length === 0 ? (
        <Card><EmptyState icon={<Receipt />} title="No laundry bill entered yet"
          description="When a laundry sends its bill, enter it here. It is checked against what came back."
          action={<Button variant="primary" onClick={() => setAdding(true)}>Enter the first bill</Button>} /></Card>
      ) : (
        <div className="space-y-4">{q.data.bills.map((b) => <BillCard key={b.id} bill={b} />)}</div>
      )}
      {adding && <BillDialog code={code} onClose={() => setAdding(false)} />}
    </Page>
  );
}

function BillCard({ bill }: { bill: Bill }) {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-md font-semibold text-ink-900">{bill.laundry} · bill {bill.billNumber}</p>
        <p className="text-sm text-grey-500">{dateShort(bill.billDate)} · receipts {bill.receipts.map((r) => r.number).join(", ")}</p>
      </div>
      <div className="overflow-x-auto scrollbar-quiet"><table className="w-full min-w-[34rem] text-sm mt-3">
        <thead>
          <tr className="text-2xs font-semibold uppercase tracking-wide text-grey-500">
            <th className="py-2 text-left">Item</th><th className="py-2 text-right">Billed</th>
            <th className="py-2 text-right">Came back</th><th className="py-2 text-right">Rate billed</th>
            <th className="py-2 text-right">Rate agreed</th><th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-grey-100">
          {bill.lines.map((l) => (
            <tr key={l.itemId}>
              <td className="py-2">{l.itemName}</td>
              <td className="py-2 text-right tabular">{l.qtyBilled}</td>
              <td className="py-2 text-right tabular">{l.qtyCameBack}</td>
              <td className="py-2 text-right tabular">{rupees(l.ratePaise)}</td>
              <td className="py-2 text-right tabular">{rupees(l.agreedRatePaise)}</td>
              <td className="py-2 text-right tabular">{rupees(l.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="py-2" colSpan={5}>The laundry billed</td>
            <td className="py-2 text-right tabular">{rupees(bill.billedPaise)}</td>
          </tr>
          <tr className="text-grey-600">
            <td className="py-1" colSpan={5}>The agreed rates on what came back make</td>
            <td className="py-1 text-right tabular">{bill.expectedPaise === null ? "not known" : rupees(bill.expectedPaise)}</td>
          </tr>
        </tfoot>
      </table></div>
      {bill.differences.length === 0 ? (
        <p className="text-sm text-brand-green-700 mt-3">The bill matches what came back, at the agreed rates.</p>
      ) : (
        <ul className="mt-3 space-y-1 rounded-md bg-brand-yellow-50 ring-1 ring-inset ring-brand-yellow-100 px-3 py-2 text-sm text-ink-900">
          {bill.differences.map((d) => <li key={d}>{d}</li>)}
        </ul>
      )}
    </Card>
  );
}

interface Row { itemId: string; name: string; qty: string; rate: string }

function BillDialog({ code, onClose }: { code: string; onClose: () => void }) {
  const qc = useQueryClient();
  const laundriesQ = useQuery({ queryKey: ["laundry", "outside", "laundries", code], queryFn: () => getLaundries(code) });
  const [laundryId, setLaundryId] = useState("");
  const unbilledQ = useQuery({
    queryKey: ["laundry", "outside", "unbilled", code, laundryId],
    queryFn: () => getUnbilled(code, laundryId), enabled: !!laundryId,
  });
  const [ticked, setTicked] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /* Lines start from what came back on the ticked receipts, with the agreed
     rate where there is one - the person changes them to what the paper says.
     A line with no agreed rate starts with an EMPTY rate box. */
  const rebuild = (ids: string[]) => {
    setTicked(ids);
    const back = new Map<string, Row>();
    for (const r of unbilledQ.data?.receipts ?? []) {
      if (!ids.includes(r.id)) continue;
      for (const l of r.lines) {
        const have = back.get(l.itemId);
        const rate = unbilledQ.data!.rates.find((x) => x.itemId === l.itemId)?.ratePaise;
        back.set(l.itemId, {
          itemId: l.itemId, name: l.itemName,
          qty: String(Number(have?.qty ?? 0) + l.quantity),
          rate: rate === undefined ? "" : (rate / 100).toFixed(2),
        });
      }
    }
    setRows([...back.values()]);
  };
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async () => {
    setProblem(null);
    if (!laundryId) { setProblem("Choose the laundry that sent the bill."); return; }
    if (!number.trim()) { setProblem("Type the bill's number as the laundry wrote it."); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setProblem("Choose the date on the bill."); return; }
    if (!ticked.length) { setProblem("Tick the receipts this bill is for."); return; }
    const lines: Array<{ itemId: string; qtyBilled: number; ratePaise: number }> = [];
    for (const r of rows) {
      const q = Number(r.qty); const p = paiseOf(r.rate);
      if (!Number.isInteger(q) || q < 1) { setProblem(`${r.name}: the billed count is a whole number, one or more. Take the line off if it is not billed.`); return; }
      if (p === null) { setProblem(`${r.name}: type the rate the laundry billed, like 12 or 12.50. A blank or zero rate is not a rate.`); return; }
      lines.push({ itemId: r.itemId, qtyBilled: q, ratePaise: p });
    }
    if (!lines.length) { setProblem("The bill needs at least one line."); return; }
    setSaving(true);
    const out = await addBill(code, { laundryId, billNumber: number.trim(), billDate: date, receiptIds: ticked, lines });
    setSaving(false);
    if (!out.ok) { setProblem(out.reason); return; }
    void qc.invalidateQueries({ queryKey: ["laundry", "outside"] });
    toast.success("The bill is kept and checked.");
    onClose();
  };

  const receipts = unbilledQ.data?.receipts ?? [];
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="Enter a laundry bill"
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Keep the bill</Button></>}>
        <div className="space-y-4">
          <Field label="Laundry">
            {(p) => (
              <NativeSelect {...fieldProps(p)} value={laundryId} onChange={(e) => { setLaundryId(e.target.value); setTicked([]); setRows([]); }}>
                <option value="">Choose a laundry</option>
                {(laundriesQ.data?.laundries ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </NativeSelect>
            )}
          </Field>
          <div className="flex gap-3">
            <Field label="Bill number" className="flex-1">{(p) => <Input {...fieldProps(p)} value={number} onChange={(e) => setNumber(e.target.value)} />}</Field>
            <Field label="Bill date">{(p) => <Input {...fieldProps(p)} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          </div>

          {laundryId && (
            <div>
              <p className="text-sm font-medium text-ink-900 mb-1">Receipts this bill is for</p>
              {unbilledQ.data === undefined ? <Skeleton className="h-10 rounded-md" /> : receipts.length === 0 ? (
                <p className="text-sm text-grey-500">Nothing has come back from this laundry that is not on a bill already.</p>
              ) : receipts.map((r) => (
                <Checkbox key={r.id} checked={ticked.includes(r.id)}
                  onCheckedChange={(on) => rebuild(on ? [...ticked, r.id] : ticked.filter((x) => x !== r.id))}
                  label={`${r.number} · ${dateShort(r.receivedOn)} · ${r.lines.map((l) => `${l.itemName} ${l.quantity}`).join(", ")}`} />
              ))}
            </div>
          )}

          {laundryId && ticked.length > 0 && (
            <Field label="An item the laundry billed that is not listed below">
              {(p) => (
                <NativeSelect {...fieldProps(p)} value="" onChange={(e) => {
                  const it = laundriesQ.data?.items.find((x) => x.id === e.target.value);
                  if (!it || rows.some((r) => r.itemId === it.id)) return;
                  const rate = unbilledQ.data?.rates.find((x) => x.itemId === it.id)?.ratePaise;
                  setRows([...rows, { itemId: it.id, name: it.name, qty: "", rate: rate === undefined ? "" : (rate / 100).toFixed(2) }]);
                }}>
                  <option value="">Add an item</option>
                  {(laundriesQ.data?.items ?? []).filter((x) => !rows.some((r) => r.itemId === x.id))
                    .map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </NativeSelect>
              )}
            </Field>
          )}

          {rows.length > 0 && (
            <div>
              <p className="text-sm font-medium text-ink-900 mb-1">As the laundry billed it</p>
              <div className="space-y-2">
                {rows.map((r, i) => (
                  <div key={r.itemId} className="flex items-center gap-2">
                    <span className="flex-1 text-sm min-w-0">{r.name}</span>
                    <Input aria-label={`Billed count: ${r.name}`} inputMode="numeric" className="w-[80px] text-right" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} />
                    <Input aria-label={`Rate billed: ${r.name}`} inputMode="decimal" className="w-[100px] text-right" placeholder="rate" value={r.rate} onChange={(e) => set(i, { rate: e.target.value })} />
                    <Button variant="secondary" size="sm" aria-label={`Take ${r.name} off the bill`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Off</Button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-grey-500 mt-2">The counts and rates start from what came back and the agreed rate. Change them to what the bill says.</p>
            </div>
          )}
          {problem && <p role="alert" className="text-sm text-brand-red-700">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
