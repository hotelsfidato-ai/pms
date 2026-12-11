import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Plus, Truck } from "lucide-react";
import {
  Page, PageHeader, Card, Button, Skeleton, EmptyState, ErrorState, Dialog, DialogContent,
  Field, fieldProps, Input, NativeSelect, toast, ReadFailed, readProblem,
} from "@/components/ui";
import {
  getLaundries, addLaundry, setLaundry, setRate, paiseOf, rupees,
  type OutsideLaundry, type LinenItem,
} from "@/modules/laundry/data/outside";

/* ══════════════════════════════════════════════════════════════════
   THE OUTSIDE LAUNDRIES, and the rate each charges per piece of linen

   A rate is what that laundry charges for one piece of one linen item. It
   is never blank and never zero: an item with no rate here has none, and
   a bill for it is checked against "no rate was agreed". Linen items come
   from the store's item list - nothing is typed twice.
   ══════════════════════════════════════════════════════════════════ */

export default function OutsideLaundriesPage() {
  const { code = "" } = useParams<{ code: string }>();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["laundry", "outside", "laundries", code], queryFn: () => getLaundries(code), enabled: !!code });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["laundry", "outside"] });

  if (readProblem(q.error)?.kind === "refused") {
    return (
      <Page>
        <PageHeader title="Outside laundries" />
        <ReadFailed error={q.error} what="the outside laundries" onRetry={() => void q.refetch()} />
      </Page>
    );
  }

  const laundries = q.data?.laundries ?? [];
  return (
    <Page>
      <PageHeader
        title="Outside laundries"
        description="The laundries the linen goes to, and the rate each charges for one piece of each item."
        breadcrumbs={[{ label: "Sent to laundry", to: `/h/${code}/laundry/outside/sent` }, { label: "Laundries" }]}
        primary={<Button variant="primary" leadingIcon={<Plus />} onClick={() => setAdding(true)}>Add a laundry</Button>}
      />
      {q.data === undefined ? (
        q.isError
          ? <Card><ErrorState title="The laundries did not load" error={q.error} onRetry={() => void q.refetch()} /></Card>
          : <Skeleton className="h-48 rounded-lg" />
      ) : laundries.length === 0 ? (
        <Card>
          <EmptyState icon={<Truck />} title="No outside laundry yet"
            description="Add the laundry the hotel sends linen to, then set its rate for each item."
            action={<Button variant="primary" onClick={() => setAdding(true)}>Add the first laundry</Button>} />
        </Card>
      ) : (
        <div className="space-y-4">
          {laundries.map((l) => (
            <LaundryCard key={l.id} code={code} laundry={l} items={q.data.items} onSaved={refresh} />
          ))}
        </div>
      )}
      {adding && <AddDialog code={code} onClose={() => setAdding(false)} onAdded={refresh} />}
    </Page>
  );
}

function LaundryCard({ code, laundry, items, onSaved }: {
  code: string; laundry: OutsideLaundry; items: LinenItem[]; onSaved: () => void;
}) {
  const [itemId, setItemId] = useState("");
  const [rate, setRateText] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const paise = paiseOf(rate);
    if (!itemId) { toast.error("Choose the linen item."); return; }
    if (paise === null) { toast.error("Type the rate for one piece, like 12 or 12.50. A blank or zero rate is not a rate."); return; }
    setSaving(true);
    const out = await setRate(code, laundry.id, { itemId, ratePaise: paise });
    setSaving(false);
    if (!out.ok) { toast.error(out.reason); return; }
    setItemId(""); setRateText(""); onSaved();
  };

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-md font-semibold text-ink-900">
            {laundry.name}{!laundry.isActive && <span className="text-grey-500"> · not used now</span>}
          </p>
          {laundry.phone && <p className="text-sm text-grey-500">{laundry.phone}</p>}
        </div>
        <Button variant="secondary" size="sm" onClick={async () => {
          const out = await setLaundry(code, laundry.id, { isActive: !laundry.isActive });
          if (!out.ok) toast.error(out.reason); else onSaved();
        }}>{laundry.isActive ? "Stop using" : "Use again"}</Button>
      </div>

      <table className="w-full text-sm mt-3">
        <thead>
          <tr className="text-left text-2xs font-semibold uppercase tracking-wide text-grey-500">
            <th className="py-2">Linen item</th><th className="py-2 text-right">Rate for one piece</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-grey-100">
          {laundry.rates.length === 0 && (
            <tr><td colSpan={2} className="py-3 text-grey-500">No rate agreed yet.</td></tr>
          )}
          {laundry.rates.map((r) => (
            <tr key={r.itemId}>
              <td className="py-2">{r.itemName}</td>
              <td className="py-2 text-right tabular">{rupees(r.ratePaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap items-end gap-3 mt-3">
        <Field label="Linen item">
          {(p) => (
            <NativeSelect {...fieldProps(p)} value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Choose an item</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Rate for one piece (rupees)">
          {(p) => (
            <Input {...fieldProps(p)} inputMode="decimal" className="w-[140px]" value={rate}
                   onChange={(e) => setRateText(e.target.value)} placeholder="12.50" />
          )}
        </Field>
        <Button variant="secondary" loading={saving} onClick={() => void save()}>Set the rate</Button>
      </div>
    </Card>
  );
}

function AddDialog({ code, onClose, onAdded }: { code: string; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) { setProblem("What is the laundry called?"); return; }
    setSaving(true);
    const out = await addLaundry(code, { name: name.trim(), phone: phone.trim() });
    setSaving(false);
    if (!out.ok) { setProblem(out.reason); return; }
    onAdded(); onClose(); toast.success(`${name.trim()} is on the list.`);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="Add an outside laundry"
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>Add it</Button></>}>
        <div className="space-y-4">
          <Field label="Name">{(p) => <Input {...fieldProps(p)} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Phone (if you want it on the slip)">
            {(p) => <Input {...fieldProps(p)} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}
          </Field>
          {problem && <p role="alert" className="text-sm text-brand-red-700">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
