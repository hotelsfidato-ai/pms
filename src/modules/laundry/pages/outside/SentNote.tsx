import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Printer } from "lucide-react";
import { dateShort, dateTime } from "@/lib/format";
import { printPage } from "@/lib/printPage";
import {
  Page, PageHeader, Card, Button, Skeleton, ErrorState, Dialog, DialogContent, Input,
  StatusPill, toast, ReadFailed, readProblem, DocMasthead, DocFacts, DocLabel, DocSignature,
  DocFooter, DOC_TH, DOC_TD,
} from "@/components/ui";
import {
  getSentNote, receiveLinen, cancelNote, closeShort, type SentNoteDetail, type SentLine,
} from "@/modules/laundry/data/outside";

/* ══════════════════════════════════════════════════════════════════
   ONE NOTE — what was sent, what has come back, what is still out, and
   the slip that goes with the bundle.

   A short item stays pending: only counts are recorded, and what is
   still out is the difference. Nothing comes back that was not sent.
   Linen that will not come back is closed short on its line, with how
   many and why (migration 337); it then stops being pending.
   ══════════════════════════════════════════════════════════════════ */

export default function SentNotePage() {
  const { code = "", id = "" } = useParams<{ code: string; id: string }>();
  const qc = useQueryClient();
  const [receiving, setReceiving] = useState(false);
  const [closing, setClosing] = useState<SentLine | null>(null);
  const q = useQuery({ queryKey: ["laundry", "outside", "note", code, id], queryFn: () => getSentNote(code, id), enabled: !!code && !!id });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["laundry", "outside"] });

  if (readProblem(q.error)?.kind === "refused") {
    return <Page><PageHeader title="Note" /><ReadFailed error={q.error} what="the note" onRetry={() => void q.refetch()} /></Page>;
  }
  if (q.data === undefined) {
    return (
      <Page>
        <PageHeader title="Note" breadcrumbs={[{ label: "Sent to laundry", to: `/h/${code}/laundry/outside/sent` }, { label: "Note" }]} />
        {q.isError
          ? <Card><ErrorState title="The note did not load" error={q.error} onRetry={() => void q.refetch()} /></Card>
          : <Skeleton className="h-64 rounded-lg" />}
      </Page>
    );
  }
  const n = q.data;
  const open = n.status === "open";

  return (
    <>
      {/* The screen: what the person works with. Not printed. */}
      <div className="print:hidden">
        <Page>
          <PageHeader
            title={`Note ${n.number}`}
            description={`${n.laundry} · sent ${dateShort(n.sentOn)}`}
            breadcrumbs={[{ label: "Sent to laundry", to: `/h/${code}/laundry/outside/sent` }, { label: n.number }]}
            primary={open && n.pending > 0
              ? <Button variant="primary" onClick={() => setReceiving(true)}>Record what came back</Button> : undefined}
            actions={<Button variant="secondary" leadingIcon={<Printer />} onClick={() => void printPage()}>Print the slip</Button>}
          />
          <Card className="p-4 mb-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <StatusPill tone={!open ? "danger" : n.pending > 0 ? "info" : "success"}>
                {!open ? "Cancelled" : n.pending > 0 ? `${n.pending} still out` : "All back"}
              </StatusPill>
              {n.notes && <span className="text-sm text-grey-600">{n.notes}</span>}
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-2xs font-semibold uppercase tracking-wide text-grey-500">
                  <th className="py-2 text-left">Linen item</th>
                  <th className="py-2 text-right">Sent</th><th className="py-2 text-right">Back</th>
                  <th className="py-2 text-right">Closed short</th><th className="py-2 text-right">Pending</th>
                  {open && <th className="py-2"><span className="sr-only">Close short</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-grey-100">
                {n.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2">{l.itemName}</td>
                    <td className="py-2 text-right tabular">{l.sent}</td>
                    <td className="py-2 text-right tabular">{l.back}</td>
                    <td className="py-2 text-right tabular">{l.short || "-"}</td>
                    <td className={`py-2 text-right tabular ${open && l.pending > 0 ? "font-semibold text-ink-900" : "text-grey-500"}`}>{open ? l.pending : 0}</td>
                    {open && (
                      <td className="py-2 pl-3 text-right">
                        {l.pending > 0 && <Button variant="ghost" size="sm" onClick={() => setClosing(l)}>Close short</Button>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {open && n.receipts.length === 0 && n.shorts.length === 0 && (
              <div className="mt-4">
                <Button variant="secondary" size="sm" onClick={async () => {
                  const out = await cancelNote(code, id);
                  if (!out.ok) toast.error(out.reason); else { toast.success("The note is cancelled."); refresh(); }
                }}>Cancel this note</Button>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <p className="text-md font-semibold text-ink-900 mb-2">Back from the laundry</p>
            {n.receipts.length === 0 ? <p className="text-sm text-grey-500">Nothing has come back against this note yet.</p> : (
              <ul className="divide-y divide-grey-100 text-sm">
                {n.receipts.map((r) => (
                  <li key={r.id} className="py-2">
                    <span className="font-medium">{r.number}</span> · {dateShort(r.receivedOn)}
                    {r.billed && <span className="text-grey-500"> · on a bill</span>}
                    <span className="text-grey-600"> · {(r.lines ?? []).map((l) => `${l.itemName} ${l.quantity}`).join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
            {n.shorts.length > 0 && (
              <>
                <p className="text-md font-semibold text-ink-900 mt-4 mb-2">Closed short</p>
                <ul className="divide-y divide-grey-100 text-sm">
                  {n.shorts.map((x) => (
                    <li key={x.id} className="py-2">
                      <span className="font-medium">{x.itemName} {x.quantity}</span>
                      <span className="text-grey-600"> · {x.reason}</span>
                      <span className="text-grey-500"> · {x.by ?? "-"}, {dateTime(x.at)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="text-sm mt-3"><Link className="text-brand-orange-700" to={`/h/${code}/laundry/outside/bills`}>Laundry bills</Link></p>
          </Card>
        </Page>
      </div>

      {/* The slip: only this prints. */}
      <div className="hidden print:block">
        <Slip n={n} />
      </div>

      {receiving && <ReceiveDialog code={code} n={n} onClose={() => setReceiving(false)} onDone={refresh} />}
      {closing && <CloseShortDialog code={code} noteId={n.id} line={closing} onClose={() => setClosing(null)} onDone={refresh} />}
    </>
  );
}

function Slip({ n }: { n: SentNoteDetail }) {
  return (
    <article className="max-w-[210mm] mx-auto bg-white text-ink-700 [print-color-adjust:exact]">
      <DocMasthead name={n.hotelName} title="Linen sent to laundry" number={n.number} />
      <DocFacts items={[
        { label: "Laundry", value: n.laundry, note: n.laundryPhone ?? undefined },
        { label: "Sent on", value: dateShort(n.sentOn) },
        { label: "Pieces", value: String(n.sent), end: true, strong: true },
      ]} />
      <table className="w-full mt-5">
        <thead>
          <tr><th className={`${DOC_TH} text-left`}>Linen item</th><th className={`${DOC_TH} text-right`}>Count sent</th><th className={`${DOC_TH} text-right`}>Counted by the laundry</th></tr>
        </thead>
        <tbody>
          {n.lines.map((l) => (
            <tr key={l.id}>
              <td className={DOC_TD}>{l.itemName}</td>
              <td className={`${DOC_TD} text-right tabular`}>{l.sent}</td>
              <td className={`${DOC_TD} text-right`}>&nbsp;</td>
            </tr>
          ))}
        </tbody>
      </table>
      {n.notes && <div className="mt-4"><DocLabel>Note</DocLabel><p className="text-sm">{n.notes}</p></div>}
      <div className="grid grid-cols-2 gap-10 mt-6">
        <DocSignature label="Sent by (hotel)" />
        <DocSignature label="Received by (laundry)" />
      </div>
      <DocFooter name={n.hotelName} note="Please count the bundle and sign. Short or extra pieces are noted when the linen comes back." />
    </article>
  );
}

function ReceiveDialog({ code, n, onClose, onDone }: {
  code: string; n: SentNoteDetail; onClose: () => void; onDone: () => void;
}) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    setProblem(null);
    const lines: Array<{ lineId: string; quantity: number }> = [];
    for (const l of n.lines) {
      const t = (counts[l.id] ?? "").trim();
      if (t === "" || t === "0") continue;
      const q = Number(t);
      if (!Number.isInteger(q) || q < 1) { setProblem(`${l.itemName}: the count is a whole number.`); return; }
      if (q > l.pending) { setProblem(`${l.itemName}: ${q} came back but only ${l.pending} ${l.pending === 1 ? "is" : "are"} still out.`); return; }
      lines.push({ lineId: l.id, quantity: q });
    }
    if (!lines.length) { setProblem("Count at least one item that came back."); return; }
    setSaving(true);
    const out = await receiveLinen(code, n.id, { lines });
    setSaving(false);
    if (!out.ok) { setProblem(out.reason); return; }
    onDone(); onClose();
    toast.success(out.data.pending === 0 ? `${out.data.number}: everything is back.` : `${out.data.number} is kept. ${out.data.pending} still out.`);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title={`Back from the laundry: ${n.number}`}
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Keep the receipt</Button></>}>
        <p className="text-sm text-grey-600 mb-3">Count what came back today. An item left empty, or short, stays pending.</p>
        <div className="space-y-2">
          {n.lines.filter((l) => l.pending > 0).map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-3">
              <span className="text-sm min-w-0">{l.itemName} <span className="text-grey-500">· {l.pending} still out</span></span>
              <Input aria-label={`Came back: ${l.itemName}`} inputMode="numeric" className="w-[90px] text-right"
                     value={counts[l.id] ?? ""} onChange={(e) => setCounts({ ...counts, [l.id]: e.target.value })} />
            </div>
          ))}
        </div>
        {problem && <p role="alert" className="text-sm text-brand-red-700 mt-3">{problem}</p>}
      </DialogContent>
    </Dialog>
  );
}

/* Close short: these will not come back. How many (at most what is still
   out) and why, both asked; who and when are kept by the server. */
function CloseShortDialog({ code, noteId, line, onClose, onDone }: {
  code: string; noteId: string; line: SentLine; onClose: () => void; onDone: () => void;
}) {
  const [count, setCount] = useState(String(line.pending));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    setProblem(null);
    const q = Number(count.trim());
    if (!Number.isInteger(q) || q < 1) { setProblem("How many will not come back? A whole number, one or more."); return; }
    if (q > line.pending) { setProblem(`Only ${line.pending} ${line.pending === 1 ? "is" : "are"} still out.`); return; }
    if (!reason.trim()) { setProblem("Say why they will not come back."); return; }
    setSaving(true);
    const out = await closeShort(code, noteId, { lineId: line.id, quantity: q, reason: reason.trim() });
    setSaving(false);
    if (!out.ok) { setProblem(out.reason); return; }
    onDone(); onClose();
    toast.success(`${line.itemName}: ${q} closed short.`);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title={`Close short: ${line.itemName}`}
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Close short</Button></>}>
        <p className="text-sm text-grey-600 mb-3">
          {line.pending} still out. Those closed short stop being pending and are never billed as come back. This cannot be undone.
        </p>
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm">Will not come back</span>
            <Input aria-label="Will not come back" inputMode="numeric" className="w-[90px] text-right"
                   value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm">Why</span>
            <Input aria-label="Why" maxLength={300} value={reason} placeholder="Lost at the laundry, torn and thrown away"
                   onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
        {problem && <p role="alert" className="text-sm text-brand-red-700 mt-3">{problem}</p>}
      </DialogContent>
    </Dialog>
  );
}
