import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { moneyPrecise } from "@/lib/format";
import {
  Page, PageHeader, Card, CardBody, Button, Checkbox, Field, fieldProps, Input, NativeSelect, Skeleton, ErrorState,
  EmptyState, toast,
} from "@/components/ui";
import { getStore, type StockItem } from "@/modules/stores/data/stores";
import { askToBuy } from "@/modules/stores/data/documents";

/* ══════════════════════════════════════════════════════════════════
   THE REORDER SHEET (release 43; FLOWS-20 item 18)

   Per store, as HotelMate keeps its levels: every item at or below its
   "warn me below" level there, with what the store holds, what is already
   asked for (an Ask to buy not yet ordered or refused), what is on order, the
   "fill up to" level (297's par, set in Set levels) and a suggested quantity:
   fill up to, less what is held, asked for and on order.
   No "fill up to" set: no suggestion, a dash, and a box to type one. Tick
   lines and they go to Ask to buy as one request for that store, for the GM
   to approve as today. Nothing is bought here.
   ══════════════════════════════════════════════════════════════════ */

const qty = (n: number) => String(Math.round(n * 1000) / 1000);

export default function ReorderPage() {
  const { code = "" } = useParams<{ code: string }>();
  const qc = useQueryClient();
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: !!code });
  const [storeId, setStoreId] = useState("");
  const [ticked, setTicked] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ id: string; reference: string } | null>(null);

  if (store.data === undefined) {
    return (
      <Page>
        <PageHeader title="Reorder sheet" />
        {store.isError ? <ErrorState title="The store did not load" error={store.error} onRetry={() => void store.refetch()} />
          : <Skeleton className="h-64" />}
      </Page>
    );
  }
  const stores = store.data.stores.filter((s) => s.isActive);
  const here = storeId || stores.find((s) => s.isMain)?.id || stores[0]?.id || "";
  const hereName = stores.find((s) => s.id === here)?.name ?? "this store";
  const rows = store.data.items
    .filter((i) => i.isActive && i.levels[here] !== undefined && (i.byStore[here] ?? 0) <= i.levels[here]!)
    .map((i) => {
      const held = i.byStore[here] ?? 0;
      const ordered = i.onOrder[here] ?? 0;
      const requested = i.requested?.[here] ?? 0;
      const par = i.pars?.[here];
      const suggested = par === undefined ? null : Math.max(0, Math.round((par - held - requested - ordered) * 1000) / 1000);
      return { item: i, held, requested, ordered, par, suggested };
    });
  const toggle = (i: StockItem, suggested: number | null, on: boolean) => {
    const next = { ...ticked };
    if (on) next[i.id] = suggested ? qty(suggested) : ""; else delete next[i.id];
    setTicked(next);
  };
  const send = async () => {
    const lines = Object.entries(ticked).map(([itemId, v]) => ({ itemId, quantity: Number(v) }));
    if (lines.some((l) => !(l.quantity > 0))) { toast.error("Not sent", "Every ticked line needs how many: more than zero."); return; }
    setBusy(true);
    const out = await askToBuy(code, { storeId: here, reason: reason.trim() || `Below level in ${hereName}`, lines });
    setBusy(false);
    if (!out.ok) { toast.error("Not sent", out.reason); return; }
    setSent(out.request);
    setTicked({});
    toast.success(`Ask to buy ${out.request.reference} made`, "It goes to the GM for approval.");
    void qc.invalidateQueries({ queryKey: ["stores", code] });
  };

  return (
    <Page>
      <PageHeader title="Reorder sheet"
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, { label: "Reorder sheet" }]}
        description="Items at or below their level in a store, and how many would fill it up." />
      <div className="space-y-5">
        <Card>
          <CardBody className="flex flex-wrap items-end gap-3">
            <Field label="Store" className="w-56">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={here} onChange={(e) => { setStoreId(e.target.value); setTicked({}); }}>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            {sent && <p className="text-sm text-ink-900 pb-2">Made <Link className="underline" to={`/h/${code}/purchasing/${sent.id}`}>{sent.reference}</Link>.</p>}
          </CardBody>
        </Card>
        {rows.length === 0 ? (
          <EmptyState title={`Nothing is below its level in ${hereName}`}
            description="An item shows here when a level is set for this store and it is at or below it. Set levels from the item's More." />
        ) : (
          <Card>
            <ul className="divide-y divide-grey-100" data-reorder>
              {rows.map(({ item, held, requested, ordered, par, suggested }) => {
                const on = item.id in ticked;
                return (
                  <li key={item.id} className="px-4 py-3 sm:px-5 grid gap-3 sm:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))_minmax(0,1.2fr)] sm:items-center">
                    <div className="flex items-start gap-3 min-w-0">
                      <Checkbox checked={on} onCheckedChange={(v) => toggle(item, suggested, v === true)} aria-label={`Ask to buy ${item.name}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink-900">{item.name}</p>
                        <p className="text-xs text-grey-500">{item.lastCost !== null && item.lastCost !== undefined
                          ? `Last ${moneyPrecise(item.lastCost)} a ${item.unit}${item.lastSupplier ? `, ${item.lastSupplier}` : ""}` : "Not bought yet"}</p>
                      </div>
                    </div>
                    <Figure label="Holds" value={`${qty(held)} ${item.unit}`} />
                    <Figure label="Warn at" value={qty(item.levels[here]!)} />
                    <Figure label="Asked for" value={requested ? qty(requested) : "-"} />
                    <Figure label="On order" value={ordered ? qty(ordered) : "-"} />
                    <Figure label="Fill up to" value={par === undefined ? "-" : qty(par)} />
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-grey-500">To buy{suggested !== null ? `, ${qty(suggested)} suggested` : ""}</span>
                      <Input numeric inputMode="decimal" value={ticked[item.id] ?? ""} disabled={!on}
                        onChange={(e) => setTicked({ ...ticked, [item.id]: e.target.value })} />
                    </label>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Why, for the GM" className="w-full sm:w-96">
              {(f) => <Input {...fieldProps(f)} value={reason} maxLength={200} placeholder={`Below level in ${hereName}`}
                onChange={(e) => setReason(e.target.value)} />}
            </Field>
            <Button variant="primary" onClick={() => void send()} disabled={busy || Object.keys(ticked).length === 0}>
              {busy ? "Sending…" : `Ask to buy ${Object.keys(ticked).length || ""} ticked`}
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-3 sm:block text-sm">
      <span className="text-xs font-medium text-grey-500 sm:block">{label}</span>
      <span className="tabular text-ink-900">{value}</span>
    </p>
  );
}
