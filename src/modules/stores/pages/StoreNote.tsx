import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { moneyPrecise } from "@/lib/format";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, Skeleton, ErrorState, toast,
} from "@/components/ui";
import { getStore } from "@/modules/stores/data/stores";
import { getDocument, saveNote, DOC_TITLE } from "@/modules/stores/data/documents";
import { DocumentLines, blankLine, typed, type EditLine } from "@/modules/stores/components/DocumentLines";

/* ══════════════════════════════════════════════════════════════════
   AN ISSUE, MOVE OR WASTE NOTE (release 43; FLOWS-20 item 17)

   Pick the store (and where it goes), add lines by name or scan; each line
   shows what the store holds and what it is worth at the running average.
   Saved as one numbered note, each line the movement the Store already
   records. With ?ask=<id> it issues an ask (item 16): its store, its lines
   and what is still pending, filled in; the store keeper changes the
   quantities to issue part of it.

   A PREPARATION (release 44, migration 326): the same lines are what went
   in; it names what it made, how many (the yield) and the store it goes
   into. Its cost per unit is what went in, at the running average, divided
   by the yield - a dash when an input has no cost.
   ══════════════════════════════════════════════════════════════════ */

type Kind = "issue" | "transfer" | "waste" | "prep";
const NOT_AN_OUTLET = "__none";

export default function StoreNotePage() {
  const { code = "", kind: rawKind = "issue" } = useParams<{ code: string; kind: string }>();
  const kind: Kind = rawKind === "transfer" || rawKind === "waste" || rawKind === "prep" ? rawKind : "issue";
  const [params] = useSearchParams();
  const askId = params.get("ask");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: !!code });
  const ask = useQuery({
    queryKey: ["store-document", code, askId], queryFn: () => getDocument(code, askId!), enabled: !!code && !!askId,
  });
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [outlet, setOutlet] = useState("");
  const [department, setDepartment] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<EditLine[] | null>(null);
  const [madeItem, setMadeItem] = useState("");
  const [madeQty, setMadeQty] = useState("");
  const [busy, setBusy] = useState(false);

  if (store.data === undefined || (askId && ask.data === undefined)) {
    return (
      <Page>
        <PageHeader title={DOC_TITLE[kind]} />
        {store.isError || ask.isError
          ? <ErrorState title="This did not load" error={store.error ?? ask.error} onRetry={() => { void store.refetch(); void ask.refetch(); }} />
          : <Skeleton className="h-64" />}
      </Page>
    );
  }
  const data = store.data;
  const stores = data.stores.filter((s) => s.isActive || data.items.some((i) => (i.byStore[s.id] ?? 0) > 0));
  const main = data.stores.find((s) => s.isMain)?.id ?? data.stores[0]?.id ?? "";
  const a = ask.data;
  const fromId = from ?? a?.storeId ?? main;
  const toId = to ?? a?.toStoreId ?? "";
  /* An ask's pending lines start the note; otherwise one empty line. */
  const shown = lines ?? (a ? a.lines.filter((l) => (l.pending ?? 0) > 0)
    .map((l) => blankLine({ itemId: l.itemId!, quantity: String(l.pending) })) : [blankLine()]);
  const fromName = data.stores.find((s) => s.id === fromId)?.name ?? "the store";
  const hasOutlets = data.outlets.length > 0;
  /* A preparation goes into the store it came from unless another is picked. */
  const intoId = to ?? fromId;
  const yieldQty = typed(madeQty);
  const inputs = shown.filter((l) => l.itemId);
  const inputCost = inputs.reduce<number | null>((sum, l) => {
    const c = data.items.find((i) => i.id === l.itemId)?.unitCost ?? null;
    const q = typed(l.quantity);
    return sum === null || c === null || q === null ? null : sum + q * c;
  }, 0);
  const unitCost = inputs.length && inputCost !== null && yieldQty ? inputCost / yieldQty : null;

  const save = async () => {
    const filled = shown.filter((l) => l.itemId || l.quantity);
    const lineErr = filled.length === 0 ? "Add at least one item."
      : filled.some((l) => !l.itemId) ? "Pick the item on every line."
      : filled.some((l) => !(typed(l.quantity)! > 0)) ? "Every line needs how many: more than zero." : null;
    if (lineErr) { toast.error("Not saved", lineErr); return; }
    if (kind === "prep" && !madeItem) { toast.error("Not saved", "What does it make? Pick the prepared item."); return; }
    if (kind === "prep" && !(yieldQty! > 0)) { toast.error("Not saved", "How many did it make? More than zero."); return; }
    if (kind === "issue" && hasOutlets && !outlet && !a) {
      toast.error("Not saved", "Which outlet did it go to? Choose Not an outlet for housekeeping or a floor.");
      return;
    }
    setBusy(true);
    const out = await saveNote(code, {
      kind, storeId: fromId, ...(kind === "transfer" ? { toStoreId: toId } : {}),
      ...(kind === "prep" ? { toStoreId: intoId, madeItemId: madeItem, madeQuantity: yieldQty! } : {}),
      ...(kind === "issue" ? { outletId: outlet && outlet !== NOT_AN_OUTLET ? outlet : null,
                               department: a?.department ?? (department.trim() || null) } : {}),
      note: note.trim() || null, askId: askId ?? null,
      lines: filled.map((l) => ({ itemId: l.itemId, quantity: typed(l.quantity)! })),
    });
    setBusy(false);
    if (!out.ok) { toast.error("Not saved", out.reason); return; }
    toast.success(`${DOC_TITLE[kind]} ${out.number} saved`);
    void qc.invalidateQueries({ queryKey: ["stores", code] });
    void qc.invalidateQueries({ queryKey: ["store-asks", code] });
    navigate(`/h/${code}/stores/doc/${out.id}`);
  };

  return (
    <Page>
      <PageHeader
        title={a ? `Issue ask ${a.number}` : DOC_TITLE[kind]}
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, { label: "Day book", to: `/h/${code}/stores/book` },
                      { label: DOC_TITLE[kind] }]}
        description={a ? `Asked by ${a.createdBy ?? "-"} for ${a.toStore ?? a.department ?? "-"}. Issue all of it or part; the rest stays asked for.`
          : kind === "transfer" ? "Every line moves from one store to another."
          : kind === "waste" ? "Every line is written off from the store."
          : kind === "prep" ? "What went in comes out of the store; what it made goes in, at what went in divided by how many it made."
          : "Every line goes out of the store."}
      />
      <div className="space-y-5 max-w-5xl">
        <Card>
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={kind === "transfer" || kind === "prep" ? "From" : "Store"}>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={fromId} disabled={!!a} onChange={(e) => setFrom(e.target.value)}>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            {kind === "transfer" && (
              <Field label="To">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={toId} disabled={!!a} onChange={(e) => setTo(e.target.value)}>
                    <option value="">Pick a store</option>
                    {data.stores.filter((s) => s.isActive && s.id !== fromId).map((s) =>
                      <option key={s.id} value={s.id}>{s.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
            )}
            {kind === "prep" && <>
              <Field label="Makes">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={madeItem} onChange={(e) => setMadeItem(e.target.value)}>
                    <option value="">Pick the prepared item</option>
                    {data.items.filter((i) => !i.cylinder).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="How many it made" hint={madeItem ? data.items.find((i) => i.id === madeItem)?.unit : undefined}>
                {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={madeQty} onChange={(e) => setMadeQty(e.target.value)} />}
              </Field>
              <Field label="Goes into">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={intoId} onChange={(e) => setTo(e.target.value)}>
                    {data.stores.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
            </>}
            {kind === "issue" && hasOutlets && (
              <Field label="Outlet">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={outlet} onChange={(e) => setOutlet(e.target.value)}>
                    <option value="">Pick one</option>
                    {data.outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    <option value={NOT_AN_OUTLET}>Not an outlet</option>
                  </NativeSelect>
                )}
              </Field>
            )}
            {kind === "issue" && !a && (
              <Field label="Department, if any">
                {(f) => <Input {...fieldProps(f)} value={department} maxLength={60} placeholder="Housekeeping"
                  onChange={(e) => setDepartment(e.target.value)} />}
              </Field>
            )}
            <Field label="Note" className="sm:col-span-2 lg:col-span-1">
              {(f) => <Input {...fieldProps(f)} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <DocumentLines items={data.items} lines={shown} onChange={setLines}
              note={(l, item) => {
                if (!item) return null;
                const held = item.byStore[fromId] ?? 0;
                const q = typed(l.quantity);
                const pending = a?.lines.find((x) => x.itemId === item.id)?.pending;
                const worth = q !== null && item.unitCost !== null ? ` · worth ${moneyPrecise(q * item.unitCost)}` : "";
                return (
                  <span className={q !== null && q > held ? "text-danger" : undefined}>
                    {fromName} holds {held} {item.unit}{pending !== undefined ? ` · ${pending} asked for` : ""}{worth}
                  </span>
                );
              }} />
            {kind === "prep" && (
              <p className="mt-4 text-sm text-grey-700 tabular" data-prep-cost>
                Went in: {inputCost === null || !inputs.length ? "-" : moneyPrecise(inputCost)}.
                {" "}Each {data.items.find((i) => i.id === madeItem)?.unit ?? "unit"} made costs {unitCost === null ? "-" : moneyPrecise(unitCost)}.
              </p>
            )}
          </CardBody>
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : `Save the ${DOC_TITLE[kind].toLowerCase()}`}</Button>
          <Button variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
        </div>
      </div>
    </Page>
  );
}
