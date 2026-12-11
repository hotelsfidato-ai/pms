import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { Plus } from "lucide-react";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, Switch, Skeleton, ErrorState,
  EmptyState, Dialog, DialogContent, toast,
} from "@/components/ui";
import { getStore } from "@/modules/stores/data/stores";
import {
  closeAsk, getAskers, getAsks, saveAsk, setAsker, type Ask,
} from "@/modules/stores/data/documents";
import { DocumentLines, blankLine, typed, type EditLine } from "@/modules/stores/components/DocumentLines";

/* ══════════════════════════════════════════════════════════════════
   THE KITCHEN AND HOUSEKEEPING ASK THE STORE (release 43; FLOWS-20 item 16)

   An ask is many lines, from a store (the kitchen's) or a department, to a
   store. The store keeper issues all or part of it with a note; what is not
   issued stays here, pending, until it is issued or closed. The GM sees
   every pending ask. Who may ask is a setting per property (as who may ask
   to buy is): shown to everybody, switched by the owner or an administrator.
   The bar's asks stay on Bar stock.
   ══════════════════════════════════════════════════════════════════ */

const qty = (n: number) => String(Math.round(n * 1000) / 1000);

export default function StoreAsksPage() {
  const { code = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [closing, setClosing] = useState<Ask | null>(null);
  const q = useQuery({ queryKey: ["store-asks", code, all], queryFn: () => getAsks(code, all), enabled: !!code });
  const askers = useQuery({ queryKey: ["store-askers", code], queryFn: () => getAskers(code), enabled: !!code });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["store-asks", code] });

  const flip = async (role: string, may: boolean) => {
    const out = await setAsker(code, role, may);
    if (!out.ok) { toast.error("Not changed", out.reason); return; }
    void qc.invalidateQueries({ queryKey: ["store-askers", code] });
    void qc.invalidateQueries({ queryKey: ["store-asks", code] });
  };

  return (
    <Page>
      <PageHeader title="Asks"
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, { label: "Asks" }]}
        description="What the kitchen and housekeeping have asked the store for, and what is still to issue."
        actions={<>
          <Button variant="secondary" size="sm" onClick={() => setAll(!all)}>{all ? "Pending only" : "Show issued and closed"}</Button>
          {q.data?.mayAsk && <Button variant="primary" onClick={() => setAsking(true)}><Plus className="size-4" />Ask the store</Button>}
        </>}
      />
      <div className="space-y-5">
        {q.data === undefined ? (
          q.isError ? <ErrorState title="The asks did not load" error={q.error} onRetry={() => void q.refetch()} />
            : <Skeleton className="h-48" />
        ) : q.data.asks.length === 0 ? (
          <EmptyState title={all ? "No asks yet" : "Nothing is waiting"}
            description={all ? "An ask made here shows until it is issued or closed." : "Every ask has been issued or closed."} />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2" data-asks>
            {q.data.asks.map((a) => (
              <Card key={a.id}>
                <CardBody className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link to={`/h/${code}/stores/doc/${a.id}`} className="text-base font-semibold text-ink-900 hover:underline">
                      {a.toStore ?? a.department} asks {a.store}
                    </Link>
                    <span className="text-sm text-grey-500 tabular">{a.number}</span>
                  </div>
                  <p className="text-sm text-grey-600">{a.who ?? "-"}, {a.at}
                    {a.state !== "pending" && <>, {a.state === "closed" ? `closed: ${a.closeReason}` : "all issued"}</>}</p>
                  {a.note && <p className="text-sm text-ink-900">{a.note}</p>}
                  <table className="w-full text-sm">
                    <thead><tr className="text-xs text-grey-500"><th className="text-left font-medium pb-1">Item</th>
                      <th className="text-right font-medium pb-1">Issued of asked</th>
                      <th className="text-right font-medium pb-1">Still asked</th></tr></thead>
                    <tbody>
                      {a.lines.map((l) => (
                        <tr key={l.itemId} className="border-t border-grey-100">
                          <td className="py-1.5">{l.item}</td>
                          <td className="py-1.5 text-right tabular">{l.issued ? qty(l.issued) : "-"} of {qty(l.quantity)} {l.unit}</td>
                          <td className="py-1.5 text-right tabular font-medium">{l.pending ? qty(l.pending) : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {a.state === "pending" && (
                    <div className="flex flex-wrap gap-2">
                      {q.data.mayIssue && (
                        <Button variant="primary" size="sm"
                          onClick={() => navigate(`/h/${code}/stores/note/${a.toStore ? "transfer" : "issue"}?ask=${a.id}`)}>
                          Issue
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" onClick={() => setClosing(a)}>Close</Button>
                    </div>
                  )}
                </CardBody>
              </Card>
            ))}
          </div>
        )}

        <Card>
          <CardBody className="space-y-3">
            <h2 className="text-base font-semibold text-ink-900">Who may ask the store</h2>
            <p className="text-sm text-grey-600">
              {askers.data?.mayChange ? "Switch a role on or off. The bar asks from Bar stock."
                : "The owner or an administrator switches these. The bar asks from Bar stock."}
            </p>
            {askers.data === undefined ? (
              askers.isError ? <ErrorState title="The setting did not load" error={askers.error} onRetry={() => void askers.refetch()} />
                : <Skeleton className="h-24" />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {askers.data.roles.map((r) => (
                  <Switch key={r.role} checked={r.may} disabled={!askers.data.mayChange}
                    label={ROLE_LABELS[r.role as Role] ?? r.role} onCheckedChange={(v) => void flip(r.role, v)} />
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
      <AskDialog open={asking} onOpenChange={setAsking} code={code} onDone={refresh} />
      <CloseDialog ask={closing} onClose={() => setClosing(null)} code={code} onDone={refresh} />
    </Page>
  );
}

function AskDialog({ open, onOpenChange, code, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; code: string; onDone: () => void;
}) {
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: open });
  const [storeId, setStoreId] = useState("");
  const [from, setFrom] = useState("");
  const [department, setDepartment] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<EditLine[]>([blankLine()]);
  const [busy, setBusy] = useState(false);
  const stores = (store.data?.stores ?? []).filter((s) => s.isActive);
  const main = stores.find((s) => s.isMain)?.id ?? stores[0]?.id ?? "";
  const asked = storeId || main;
  const go = async () => {
    setBusy(true);
    const filled = lines.filter((l) => l.itemId || l.quantity);
    const out = await saveAsk(code, {
      storeId: asked, fromStoreId: from && from !== "dept" ? from : null,
      department: from === "dept" ? department.trim() || null : null, note: note.trim() || null,
      lines: filled.map((l) => ({ itemId: l.itemId, quantity: typed(l.quantity) ?? 0 })),
    });
    setBusy(false);
    if (!out.ok) { toast.error("Not sent", out.reason); return; }
    toast.success(`Ask ${out.number} sent`);
    setLines([blankLine()]); setNote("");
    onOpenChange(false);
    onDone();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" title="Ask the store" description="What you need, and how much. The store issues it, all or part."
        footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => void go()} disabled={busy}>{busy ? "Sending…" : "Send the ask"}</Button></>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ask">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={asked} onChange={(e) => setStoreId(e.target.value)}>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label="For">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="">Pick a store or a department</option>
                  {stores.filter((s) => s.id !== asked).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  <option value="dept">A department</option>
                </NativeSelect>
              )}
            </Field>
            {from === "dept" && (
              <Field label="Which department">
                {(f) => <Input {...fieldProps(f)} value={department} maxLength={60} placeholder="Housekeeping"
                  onChange={(e) => setDepartment(e.target.value)} />}
              </Field>
            )}
            <Field label="Note">
              {(f) => <Input {...fieldProps(f)} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </div>
          <DocumentLines items={store.data?.items ?? []} lines={lines} onChange={setLines}
            note={(_l, item) => item ? `${stores.find((s) => s.id === asked)?.name ?? "The store"} holds ${item.byStore[asked] ?? 0} ${item.unit}` : null} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({ ask, onClose, code, onDone }: { ask: Ask | null; onClose: () => void; code: string; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const go = async () => {
    const out = await closeAsk(code, ask!.id, reason);
    if (!out.ok) { toast.error("Not closed", out.reason); return; }
    toast.success(`Ask ${ask!.number} closed`);
    setReason("");
    onClose();
    onDone();
  };
  return (
    <Dialog open={ask !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`Close ask ${ask?.number ?? ""}?`} description="What is still asked for will not be issued."
        footer={<><Button variant="secondary" onClick={onClose}>Keep it</Button>
          <Button variant="primary" onClick={() => void go()} disabled={!reason.trim()}>Close it</Button></>}>
        <Field label="Why">
          {(f) => <Input {...fieldProps(f)} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
