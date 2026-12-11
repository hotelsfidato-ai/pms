import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { Download } from "lucide-react";
import { dateShort, moneyPrecise } from "@/lib/format";
import { toCsv, downloadCsv, reportFilename } from "@/lib/csv";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, Skeleton, ErrorState, EmptyState,
} from "@/components/ui";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { getStore } from "@/modules/stores/data/stores";
import {
  getLedger, getRegister, REGISTER_COLUMNS, type Basis, type LedgerRow, type RegisterRow,
} from "@/modules/stores/data/documents";

/* ══════════════════════════════════════════════════════════════════
   THE STOCK REGISTER AND AN ITEM'S LEDGER (release 43; FLOWS-20 item 15)

   For any From-To, per store or all: what each item held at the start, what
   came in by kind, what went out by kind, and what it held at the end, in
   its unit and in rupees. Valued at the running (weighted) average the Store
   already keeps - each movement at its moment's average, a delivery at what
   was paid (app.stock_movement_costs). An item nobody priced is a dash.
   Tap an item for its ledger: every movement, its document, who, and the
   running balance. A movement and its undo are left out together.

   VALUED AT (release 44, decision 4): the running average (the default) or
   the last purchase cost - a delivery at what was paid, everything else at
   the last price paid before it. A switch on the report only: no stored
   cost changes.
   ══════════════════════════════════════════════════════════════════ */

const qty = (n: number | null) => (n === null ? "-" : String(Math.round(n * 1000) / 1000));
const rupees = (n: number | null) => (n === null ? "-" : moneyPrecise(n));
const KIND_WORDS: Record<string, string> = {
  opening: "Held at the start", receipt: "Received", issue: "Issued", wastage: "Wasted", breakage: "Broken",
  return: "Returned to supplier", adjustment: "Count corrected", transfer: "Moved",
};
const monthStart = (d: string) => `${d.slice(0, 8)}01`;

export default function StockRegisterPage() {
  const { code = "" } = useParams<{ code: string }>();
  /* The CSV asks what the PDF and Excel ask: the screen's export right. */
  const mayExport = can(useRole(), "export", "stock");
  const [params, setParams] = useSearchParams();
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: !!code });
  const today = store.data?.businessDate ?? "";
  const from = params.get("from") ?? (today ? monthStart(today) : "");
  const to = params.get("to") ?? today;
  const storeId = params.get("store") || null;
  const itemId = params.get("item");
  const basis: Basis = params.get("value") === "last" ? "last" : "average";
  const [draft, setDraft] = useState<{ from: string; to: string; store: string; basis: Basis } | null>(null);
  const shown = draft ?? { from, to, store: storeId ?? "", basis };
  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(params);
    next.set("from", shown.from); next.set("to", shown.to);
    if (shown.store) next.set("store", shown.store); else next.delete("store");
    if (shown.basis === "last") next.set("value", "last"); else next.delete("value");
    setParams(next);
    setDraft(null);
  };
  const reg = useQuery({
    queryKey: ["store-register", code, from, to, storeId, basis],
    queryFn: () => getRegister(code, from, to, storeId, basis), enabled: !!from && !!to && !itemId,
  });
  const ledger = useQuery({
    queryKey: ["store-ledger", code, itemId, from, to, storeId, basis],
    queryFn: () => getLedger(code, itemId!, from, to, storeId, basis), enabled: !!from && !!to && !!itemId,
  });
  const storeName = store.data?.stores.find((s) => s.id === storeId)?.name ?? "All stores";
  const facts: [string, string][] = [["Register", itemId ? `Item ledger: ${ledger.data?.item.name ?? ""}` : "Stock register"],
    ["From", from], ["To", to], ["Store", storeName], ["Valued at", basis === "last" ? "the last purchase cost" : "the running average cost"]];

  const regColumns: ExportColumn<RegisterRow>[] = [
    { label: "Item", value: (r) => r.name }, { label: "Unit", value: (r) => r.unit },
    { label: "Opening", value: (r) => r.opening.qty, kind: "count" }, { label: "Opening ₹", value: (r) => r.opening.value, kind: "money" },
    ...REGISTER_COLUMNS.flatMap(([k, label]): ExportColumn<RegisterRow>[] => [
      { label, value: (r) => r[k].qty, kind: "count" }, { label: `${label} ₹`, value: (r) => r[k].value, kind: "money" }]),
    { label: "Closing", value: (r) => r.closing.qty, kind: "count" }, { label: "Closing ₹", value: (r) => r.closing.value, kind: "money" },
  ];
  const ledgerColumns: ExportColumn<LedgerRow>[] = [
    { label: "Day", value: (r) => r.day, kind: "date" }, { label: "What", value: (r) => KIND_WORDS[r.kind] ?? r.kind },
    { label: "Document", value: (r) => r.doc }, { label: "Store", value: (r) => r.store }, { label: "Who", value: (r) => r.who },
    { label: "In or out", value: (r) => r.quantity, kind: "count" }, { label: "Value", value: (r) => r.value, kind: "money" },
    { label: "Balance", value: (r) => r.balance, kind: "count" }, { label: "Balance ₹", value: (r) => r.balanceValue, kind: "money" },
  ];
  const csv = () => {
    const [rows, cols] = itemId ? [ledger.data?.rows ?? [], ledgerColumns] as const : [reg.data?.items ?? [], regColumns] as const;
    downloadCsv(reportFilename(code, itemId ? "item ledger" : "stock register", `${from} to ${to}`),
      toCsv(cols.map((c) => c.label), (rows as unknown[]).map((r) => (cols as ExportColumn<unknown>[]).map((c) => {
        const v = c.value(r);
        return v === null || v === undefined ? "" : String(v);
      }))));
  };
  const openItem = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("item", id); else next.delete("item");
    next.set("from", from); next.set("to", to);
    setParams(next);
  };

  return (
    <Page>
      <PageHeader title={itemId ? (ledger.data?.item.name ?? "Item ledger") : "Stock register"}
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, ...(itemId
          ? [{ label: "Stock register", to: `/h/${code}/stores/register?from=${from}&to=${to}${storeId ? `&store=${storeId}` : ""}` }, { label: "Ledger" }]
          : [{ label: "Stock register" }])]}
        description={itemId ? "Every movement, with the balance after it." : "Held at the start, in and out by kind, held at the end."}
        actions={<>
          {itemId
            ? <ExportButtons screen="store" rows={ledger.data?.rows} columns={ledgerColumns} facts={facts} />
            : <ExportButtons screen="store" rows={reg.data?.items} columns={regColumns} facts={facts} />}
          <Button variant="secondary" size="sm" onClick={csv} disabled={!mayExport}><Download className="size-4" />CSV</Button>
        </>}
      />
      <div className="space-y-5">
        <Card>
          <CardBody>
            <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
              <Field label="From" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.from} onChange={(e) => setDraft({ ...shown, from: e.target.value })} />}
              </Field>
              <Field label="To" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.to} onChange={(e) => setDraft({ ...shown, to: e.target.value })} />}
              </Field>
              <Field label="Store" className="w-48">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={shown.store} onChange={(e) => setDraft({ ...shown, store: e.target.value })}>
                    <option value="">All stores</option>
                    {(store.data?.stores ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Valued at" className="w-52">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={shown.basis}
                    onChange={(e) => setDraft({ ...shown, basis: e.target.value === "last" ? "last" : "average" })}>
                    <option value="average">Running average</option>
                    <option value="last">Last purchase cost</option>
                  </NativeSelect>
                )}
              </Field>
              <Button type="submit" variant="primary">Show</Button>
              {itemId && <Button type="button" variant="secondary" onClick={() => openItem(null)}>Every item</Button>}
            </form>
          </CardBody>
        </Card>

        {itemId ? (
          ledger.data === undefined ? (
            ledger.isError ? <ErrorState title="The ledger did not load" error={ledger.error} onRetry={() => void ledger.refetch()} />
              : <Skeleton className="h-48" />
          ) : (
            <Card>
              <ul className="divide-y divide-grey-100" data-ledger>
                {ledger.data.rows.map((r) => (
                  <li key={r.id} className="px-4 py-3 sm:px-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-ink-900">{KIND_WORDS[r.kind] ?? r.kind}{r.doc ? `, ${r.doc}` : ""}</p>
                    <p className="text-sm text-right tabular font-medium">{r.quantity === null ? "" : `${r.quantity > 0 ? "+" : ""}${qty(r.quantity)}`}</p>
                    <p className="text-xs text-grey-500">{dateShort(r.day)}{r.at ? `, ${r.at}` : ""}{r.store ? `, ${r.store}` : ""}{r.who ? `, ${r.who}` : ""}</p>
                    <p className="text-xs text-grey-500 text-right tabular">holds {qty(r.balance)} {ledger.data.item.unit}, {rupees(r.balanceValue)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )
        ) : reg.data === undefined ? (
          reg.isError ? <ErrorState title="The register did not load" error={reg.error} onRetry={() => void reg.refetch()} />
            : <Skeleton className="h-48" />
        ) : reg.data.items.length === 0 ? (
          <EmptyState title="Nothing was held or moved" description="No item was in this store, or moved, in these days." />
        ) : (
          <Card>
            <div className="overflow-x-auto" data-register>
              <table className="w-full min-w-[1100px] text-sm">
                <thead>
                  <tr className="text-xs text-grey-500 text-right">
                    <th className="sticky left-0 bg-white text-left font-medium px-4 py-2.5">Item</th>
                    <th className="font-medium px-3 py-2.5">Opening</th>
                    {REGISTER_COLUMNS.map(([k, label]) => <th key={k} className="font-medium px-3 py-2.5">{label}</th>)}
                    <th className="font-medium px-4 py-2.5">Closing</th>
                  </tr>
                </thead>
                <tbody>
                  {reg.data.items.map((r) => (
                    <tr key={r.id} className="border-t border-grey-100 align-top">
                      <td className="sticky left-0 bg-white px-4 py-2.5">
                        <button type="button" className="text-left font-medium text-ink-900 hover:underline" onClick={() => openItem(r.id)}>
                          {r.name}</button>
                        <span className="block text-xs text-grey-500">{r.unit}</span>
                      </td>
                      {(["opening", ...REGISTER_COLUMNS.map(([k]) => k), "closing"] as const).map((k) => (
                        <td key={k} className="px-3 py-2.5 text-right tabular">
                          {r[k].qty ? qty(r[k].qty) : "-"}
                          <span className="block text-xs text-grey-500">{r[k].qty ? rupees(r[k].value) : ""}</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </Page>
  );
}
