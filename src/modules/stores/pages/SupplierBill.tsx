import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import { Plus, X } from "lucide-react";
import { moneyPrecise } from "@/lib/format";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, Segmented, Skeleton, ErrorState, toast,
} from "@/components/ui";
import { attachDeliveryPhoto, getStore } from "@/modules/stores/data/stores";
import { getBillForm, saveBill } from "@/modules/stores/data/documents";
import { DocumentLines, blankLine, typed, type EditLine } from "@/modules/stores/components/DocumentLines";

/* ══════════════════════════════════════════════════════════════════
   THE SUPPLIER BILL AS ONE DOCUMENT (release 43; FLOWS-20 item 14)

   The bill as printed: the supplier, its number and date, an order if
   there is one, cash or credit; every line with its store, quantity, free
   quantity, rate, discount and GST %; expense lines for what is not stock;
   freight, packing, round-off and TDS; and the total printed on it. The
   screen works the bill out as it is typed and says by how much it differs
   from the printed total; the server checks the same, to the paisa, and
   saves only when they agree. A photo of the bill is optional.

   No default prices: a blank rate is a blank, and the server refuses it.
   ══════════════════════════════════════════════════════════════════ */

const paise = (s: string) => { const n = typed(s); return n === null || !Number.isFinite(n) ? 0 : Math.round(n * 100); };
type Expense = { key: number; description: string; amount: string; gst: string };
let expenseKey = 1;

export default function SupplierBillPage() {
  const { code = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: !!code });
  const form = useQuery({ queryKey: ["bill-form", code], queryFn: () => getBillForm(code), enabled: !!code });
  const [supplierId, setSupplierId] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState("");
  const [orderId, setOrderId] = useState("");
  const [payment, setPayment] = useState<"cash" | "credit">("credit");
  const [dueOn, setDueOn] = useState("");
  const [claimable, setClaimable] = useState<"yes" | "no" | "">("");
  const [lines, setLines] = useState<EditLine[] | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [freight, setFreight] = useState("");
  const [packing, setPacking] = useState("");
  const [roundOff, setRoundOff] = useState("");
  const [tds, setTds] = useState("");
  const [total, setTotal] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  if (store.data === undefined || form.data === undefined) {
    return (
      <Page>
        <PageHeader title="Supplier bill" />
        {store.isError || form.isError
          ? <ErrorState title="This did not load" error={store.error ?? form.error}
              onRetry={() => { void store.refetch(); void form.refetch(); }} />
          : <Skeleton className="h-64" />}
      </Page>
    );
  }
  const data = store.data;
  const main = data.stores.find((s) => s.isMain)?.id ?? "";
  const shown = lines ?? [blankLine({ storeId: main })];
  const open = data.stores.filter((s) => s.isActive);
  const supplier = form.data.suppliers.find((s) => s.id === supplierId);
  /* Claimable starts from the supplier: one without a GSTIN charges none to claim. */
  const isClaimable = claimable === "" ? Boolean(supplier?.gstin) : claimable === "yes";

  /* The bill, worked as the server works it: paise, each line rounded. */
  const lineFigures = (l: EditLine) => {
    const q = typed(l.quantity) ?? 0;
    const taxable = Math.round(q * paise(l.rate)) - paise(l.discount);
    return { taxable, gst: Math.round((taxable * (typed(l.gst) ?? 0)) / 100) };
  };
  const filled = shown.filter((l) => l.itemId || l.quantity || l.rate);
  const made = filled.reduce((s, l) => { const f = lineFigures(l); return s + f.taxable + f.gst; }, 0)
    + expenses.reduce((s, e) => s + paise(e.amount) + Math.round((paise(e.amount) * (typed(e.gst) ?? 0)) / 100), 0)
    + paise(freight) + paise(packing) + paise(roundOff);
  const printed = typed(total) === null ? null : paise(total);
  const differs = printed === null ? null : printed - made;

  const save = async () => {
    if (!supplierId) { toast.error("Not saved", "Who is the bill from? Pick the supplier."); return; }
    setBusy(true);
    const out = await saveBill(code, {
      supplierId, billNo: billNo.trim(), billDate, payment, dueOn: payment === "credit" ? dueOn || null : null,
      purchaseRequestId: orderId || null, gstClaimable: isClaimable,
      lines: filled.map((l) => ({
        itemId: l.itemId, storeId: l.storeId, quantity: typed(l.quantity) ?? 0, freeQuantity: typed(l.free) ?? 0,
        rate: typed(l.rate), discount: typed(l.discount) ?? 0, gstRate: typed(l.gst), expiresOn: l.useBy || null,
      })),
      expenses: expenses.map((e) => ({ description: e.description, amount: typed(e.amount), gstRate: typed(e.gst) })),
      freight: typed(freight) ?? 0, packing: typed(packing) ?? 0, roundOff: typed(roundOff) ?? 0, tds: typed(tds) ?? 0,
      total: typed(total) ?? 0, note: null,
    });
    if (!out.ok) { setBusy(false); toast.error("Not saved", out.reason); return; }
    if (photo) {
      const sent = await attachDeliveryPhoto(code, out.id, photo);
      if (!sent.ok) toast.warning("The bill is saved; its photo is not", sent.reason);
    }
    setBusy(false);
    toast.success(`Supplier bill ${out.number} saved`);
    void qc.invalidateQueries({ queryKey: ["stores", code] });
    navigate(`/h/${code}/stores/doc/${out.id}`);
  };

  const money = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field label={label} hint={hint}>
      {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />}
    </Field>
  );

  return (
    <Page>
      <PageHeader title="Supplier bill"
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, { label: "Day book", to: `/h/${code}/stores/book` },
                      { label: "Supplier bill" }]}
        description="The whole bill on one page, as printed. Each line goes into its store when it is saved." />
      <div className="space-y-5 max-w-6xl">
        <Card>
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Supplier">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setOrderId(""); }}>
                  <option value="">Pick the supplier</option>
                  {form.data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label="Bill number">
              {(f) => <Input {...fieldProps(f)} value={billNo} maxLength={60} onChange={(e) => setBillNo(e.target.value)} />}
            </Field>
            <Field label="Bill date">
              {(f) => <Input {...fieldProps(f)} type="date" value={billDate} max={form.data.today}
                onChange={(e) => setBillDate(e.target.value)} />}
            </Field>
            <Field label="Against an order, if any">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                  <option value="">No order</option>
                  {form.data.orders.filter((o) => !supplierId || !o.supplierId || o.supplierId === supplierId)
                    .map((o) => <option key={o.id} value={o.id}>{o.reference}</option>)}
                </NativeSelect>
              )}
            </Field>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-ink-900">Paid</span>
              <Segmented<"cash" | "credit"> value={payment} onChange={setPayment}
                options={[{ value: "credit", label: "On credit" }, { value: "cash", label: "Cash" }]} />
            </div>
            {payment === "credit" && (
              <Field label="Due on">
                {(f) => <Input {...fieldProps(f)} type="date" value={dueOn} min={billDate || undefined}
                  onChange={(e) => setDueOn(e.target.value)} />}
              </Field>
            )}
            <Field label="GST can be claimed" hint={supplier && !supplier.gstin ? "This supplier has no GSTIN." : undefined}>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={isClaimable ? "yes" : "no"}
                  onChange={(e) => setClaimable(e.target.value as "yes" | "no")}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </NativeSelect>
              )}
            </Field>
            <Field label="Photo of the bill, if you have it">
              {(f) => <Input {...fieldProps(f)} type="file" accept="image/*,application/pdf"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />}
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-3">
            <h2 className="text-base font-semibold text-ink-900">Items</h2>
            <DocumentLines items={data.items} lines={shown} onChange={setLines} stores={open} startStoreId={main}
              fields={["store", "free", "rate", "discount", "gst", "useBy"]}
              note={(l, item) => {
                if (!item) return null;
                const f = lineFigures(l);
                return `${item.hsn ? `HSN ${item.hsn} · ` : ""}${typed(l.rate) === null ? "Rate as printed"
                  : `${moneyPrecise(f.taxable / 100)} + GST ${moneyPrecise(f.gst / 100)}`}${item.lastCost !== null && item.lastCost !== undefined
                  ? ` · last cost ${moneyPrecise(item.lastCost)}` : ""}`;
              }} />
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-3">
            <h2 className="text-base font-semibold text-ink-900">Expenses on the bill, not stock</h2>
            {expenses.map((e) => (
              <div key={e.key} className="grid grid-cols-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_40px] gap-3 items-end">
                <Field label="What for" className="col-span-2 sm:col-span-1">
                  {(f) => <Input {...fieldProps(f)} value={e.description} maxLength={120}
                    onChange={(ev) => setExpenses(expenses.map((x) => x.key === e.key ? { ...x, description: ev.target.value } : x))} />}
                </Field>
                <Field label="Amount before GST">
                  {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={e.amount}
                    onChange={(ev) => setExpenses(expenses.map((x) => x.key === e.key ? { ...x, amount: ev.target.value } : x))} />}
                </Field>
                <Field label="GST %">
                  {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={e.gst}
                    onChange={(ev) => setExpenses(expenses.map((x) => x.key === e.key ? { ...x, gst: ev.target.value } : x))} />}
                </Field>
                <button type="button" aria-label="Remove this expense" onClick={() => setExpenses(expenses.filter((x) => x.key !== e.key))}
                  className="size-11 sm:size-9 grid place-items-center rounded-md text-grey-500 hover:bg-grey-100">
                  <X className="size-4" />
                </button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm"
              onClick={() => setExpenses([...expenses, { key: expenseKey++, description: "", amount: "", gst: "" }])}>
              <Plus className="size-4" />Add an expense
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="grid gap-4 grid-cols-2 lg:grid-cols-6">
            {money("Freight", freight, setFreight)}
            {money("Packing", packing, setPacking)}
            {money("Round-off", roundOff, setRoundOff, "Minus if it rounds down.")}
            {money("TDS deducted", tds, setTds)}
            {money("Total printed on the bill", total, setTotal)}
            <div className="space-y-1 self-end pb-1 col-span-2 lg:col-span-1" data-bill-check>
              <p className="text-xs font-medium text-grey-500">Worked out</p>
              <p className="text-base font-semibold text-ink-900 tabular">{moneyPrecise(made / 100)}</p>
              <p className={differs ? "text-xs text-danger" : "text-xs text-grey-500"}>
                {differs === null ? "Type the printed total to check it."
                  : differs === 0 ? "Agrees with the bill."
                  : `Differs from the bill by ${moneyPrecise(Math.abs(differs) / 100)}.`}
              </p>
            </div>
          </CardBody>
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save the bill"}</Button>
          <Button variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
        </div>
      </div>
    </Page>
  );
}
