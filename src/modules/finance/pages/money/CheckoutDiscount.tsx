import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useUi } from "@/lib/ui";
import { Page, PageHeader, Card, Skeleton, Button, Field, fieldProps, Input, toast } from "@/components/ui";
import { getDiscountRules, setDiscountRules, type DiscountRules } from "@/modules/finance/data/receipts";

/* ══════════════════════════════════════════════════════════════════
   DISCOUNT AT CHECK-OUT (release 42, lane FIN item 2): the % of the room
   charges the desk may take off a bill with a reason, and the reasons.
   Above the cap the desk's discount goes to the GM. The owner, an Admin or
   the GM change them (the server refuses anybody else).
   ══════════════════════════════════════════════════════════════════ */

export default function CheckoutDiscountPage() {
  const hotelId = useUi((s) => s.hotelId);
  const view = useQuery({ queryKey: ["discount-rules", hotelId], queryFn: () => getDiscountRules(hotelId) });
  return (
    <Page>
      <PageHeader title="Discount at check-out"
        description="What the desk may take off a guest's room charges, and why. Above the cap, the GM approves it." />
      {!view.data ? <Skeleton className="h-48" /> : <RulesForm key={JSON.stringify(view.data)} hotelId={hotelId} rules={view.data} />}
    </Page>
  );
}

function RulesForm({ hotelId, rules }: { hotelId: string; rules: DiscountRules }) {
  const qc = useQueryClient();
  const [cap, setCap] = useState(String(rules.cap));
  const [reasons, setReasons] = useState(rules.reasons);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const res = await setDiscountRules(hotelId, { cap: Number(cap), reasons });
    setBusy(false);
    if (!res.ok) return void toast.error("Not saved", res.reason);
    toast.success("Saved");
    await qc.invalidateQueries({ queryKey: ["discount-rules", hotelId] });
  };
  const add = () => {
    const r = adding.trim();
    if (r && !reasons.includes(r)) setReasons([...reasons, r]);
    setAdding("");
  };

  return (
    <Card className="p-4 space-y-5" data-checkout-discount-settings>
      <Field label="The desk gives up to" hint="A percentage of the room charges. Above it the discount is a request to the GM.">
        {(f) => (
          <div className="flex items-center gap-2 max-w-40">
            <Input {...fieldProps(f)} numeric inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} />
            <span className="text-base text-grey-600">%</span>
          </div>
        )}
      </Field>
      <div className="space-y-2">
        <p className="text-sm font-medium text-ink-900">Reasons</p>
        <ul className="divide-y divide-grey-100 border border-grey-200 rounded-lg">
          {reasons.map((r) => (
            <li key={r} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-base">{r}</span>
              <Button variant="ghost" className="h-9 w-9 p-0" aria-label={`Remove ${r}`}
                disabled={reasons.length === 1} onClick={() => setReasons(reasons.filter((x) => x !== r))}>
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2 max-w-md">
          <Input aria-label="A new reason" placeholder="A new reason" value={adding} maxLength={100}
            onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <Button variant="secondary" onClick={add} disabled={!adding.trim()}>Add</Button>
        </div>
      </div>
      <div className="flex justify-end">
        <Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button>
      </div>
    </Card>
  );
}
