import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { Plus, Trash2, Truck } from "lucide-react";
import { dateShort } from "@/lib/format";
import {
  Page, PageHeader, Button, EmptyState, Dialog, DialogContent, Field, fieldProps, Input,
  NativeSelect, DataTable, StatusPill, toast, type Column, ReadFailed, readProblem,
} from "@/components/ui";
import {
  getSent, getLaundries, sendLinen, type SentNote,
} from "@/modules/laundry/data/outside";

/* ══════════════════════════════════════════════════════════════════
   SENT TO LAUNDRY — a numbered note, many lines (linen item, count)

   Open first: what is still at a laundry is what somebody asks about.
   Pending is worked out from the receipts, never typed.
   ══════════════════════════════════════════════════════════════════ */

const STATE = (n: SentNote): { word: string; tone: "info" | "success" | "danger" } =>
  n.status === "cancelled" ? { word: "Cancelled", tone: "danger" }
    : n.pending > 0 ? { word: "Out", tone: "info" } : { word: "All back", tone: "success" };

export default function SentNotesPage() {
  const { code = "" } = useParams<{ code: string }>();
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["laundry", "outside", "sent", code], queryFn: () => getSent(code), enabled: !!code });

  if (readProblem(q.error)?.kind === "refused") {
    return (
      <Page>
        <PageHeader title="Sent to laundry" />
        <ReadFailed error={q.error} what="the linen sent to laundry" onRetry={() => void q.refetch()} />
      </Page>
    );
  }

  const notes = [...(q.data?.notes ?? [])].sort((a, b) =>
    Number(b.status === "open" && b.pending > 0) - Number(a.status === "open" && a.pending > 0));

  const columns: Column<SentNote>[] = [
    { key: "number", header: "Note", cell: (n) => <Link className="font-medium text-brand-orange-700" to={`/h/${code}/laundry/outside/sent/${n.id}`}>{n.number}</Link> },
    { key: "laundry", header: "Laundry", cell: (n) => n.laundry },
    { key: "state", header: "State", cell: (n) => { const s = STATE(n); return <StatusPill tone={s.tone}>{s.word}</StatusPill>; } },
    { key: "sent", header: "Sent", cell: (n) => String(n.sent), numeric: true },
    { key: "back", header: "Back", cell: (n) => String(n.back), numeric: true, hideBelow: "sm" },
    { key: "pending", header: "Pending", cell: (n) => String(n.pending), numeric: true },
    { key: "date", header: "Sent on", cell: (n) => dateShort(n.sentOn), hideBelow: "md" },
  ];

  return (
    <Page>
      <PageHeader
        title="Sent to laundry"
        description="Linen sent to an outside laundry on a numbered note, and what has come back against it."
        breadcrumbs={[{ label: "Laundry", to: `/h/${code}/laundry` }, { label: "Sent to laundry" }]}
        primary={<Button variant="primary" leadingIcon={<Plus />} onClick={() => setAdding(true)}>New note</Button>}
      />
      <DataTable
        columns={columns} rows={notes} rowKey={(n) => n.id}
        loading={q.data === undefined && !q.isError} error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        onRowClick={(n) => nav(`/h/${code}/laundry/outside/sent/${n.id}`)}
        empty={<EmptyState icon={<Truck />} title="Nothing has gone to an outside laundry yet"
          description="A note lists the linen sent - an item and a count on each line - and prints as a slip to go with the bundle."
          action={<Button variant="primary" onClick={() => setAdding(true)}>Make the first note</Button>} />}
      />
      {adding && <NewNote code={code} onClose={() => setAdding(false)} />}
    </Page>
  );
}

interface Row { itemId: string; quantity: string }

function NewNote({ code, onClose }: { code: string; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["laundry", "outside", "laundries", code], queryFn: () => getLaundries(code) });
  const [laundryId, setLaundryId] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<Row[]>([{ itemId: "", quantity: "" }]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const laundries = (q.data?.laundries ?? []).filter((l) => l.isActive);
  const items = q.data?.items ?? [];
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async () => {
    setProblem(null);
    if (!laundryId) { setProblem("Choose the laundry it is going to."); return; }
    const lines = rows.filter((r) => r.itemId || r.quantity.trim());
    if (!lines.length) { setProblem("Put at least one linen item on the note."); return; }
    const parsed: Array<{ itemId: string; quantity: number }> = [];
    for (const l of lines) {
      const n = Number(l.quantity);
      if (!l.itemId || !Number.isInteger(n) || n < 1) { setProblem("Every line needs an item and a count of one or more."); return; }
      parsed.push({ itemId: l.itemId, quantity: n });
    }
    setSaving(true);
    const out = await sendLinen(code, { laundryId, notes: notes.trim() || undefined, lines: parsed });
    setSaving(false);
    if (!out.ok) { setProblem(out.reason); return; }
    void qc.invalidateQueries({ queryKey: ["laundry", "outside"] });
    toast.success(`${out.data.number} is made. Print its slip to go with the bundle.`);
    onClose();
    nav(`/h/${code}/laundry/outside/sent/${out.data.id}`);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="New note: linen sent to laundry"
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Make the note</Button></>}>
        <div className="space-y-4">
          <Field label="Laundry" hint={laundries.length === 0 && q.data ? "No laundry is on the list yet. Add one under Outside laundries first." : undefined}>
            {(p) => (
              <NativeSelect {...fieldProps(p)} value={laundryId} onChange={(e) => setLaundryId(e.target.value)}>
                <option value="">Choose a laundry</option>
                {laundries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </NativeSelect>
            )}
          </Field>

          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="flex items-end gap-2">
                <Field label={i === 0 ? "Linen item" : ""} className="flex-1">
                  {(p) => (
                    <NativeSelect {...fieldProps(p)} aria-label={`Linen item, line ${i + 1}`} value={r.itemId} onChange={(e) => set(i, { itemId: e.target.value })}>
                      <option value="">Choose an item</option>
                      {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                    </NativeSelect>
                  )}
                </Field>
                <Field label={i === 0 ? "Count" : ""}>
                  {(p) => (
                    <Input {...fieldProps(p)} aria-label={`Count, line ${i + 1}`} inputMode="numeric" className="w-[90px] text-right"
                           value={r.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
                  )}
                </Field>
                <Button variant="secondary" size="sm" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1}
                        onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
            <Button variant="secondary" size="sm" leadingIcon={<Plus />} onClick={() => setRows([...rows, { itemId: "", quantity: "" }])}>Add a line</Button>
          </div>

          <Field label="Note for the slip (optional)">
            {(p) => <Input {...fieldProps(p)} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          {problem && <p role="alert" className="text-sm text-brand-red-700">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
