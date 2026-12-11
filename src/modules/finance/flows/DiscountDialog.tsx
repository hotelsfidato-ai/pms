import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { moneyPrecise } from "@/lib/format";
import {
  Button, Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, Textarea, toast,
} from "@/components/ui";
import { getDiscountView, giveDiscount } from "@/modules/finance/data/receipts";

/* ══════════════════════════════════════════════════════════════════
   A DISCOUNT AT CHECK-OUT (release 42, lane FIN item 2)

   A percentage of the stay's room charges, with a reason from the hotel's
   list. Up to the hotel's cap the desk gives it; above, the same press
   sends it to the GM, who approves it in Approvals - the dialog says which
   before it is pressed. It is a discount line on the bill, before the tax
   invoice; the server refuses it after one, and refuses whatever this
   screen would let through.
   ══════════════════════════════════════════════════════════════════ */

export function DiscountDialog({ hotelId, stayId, onDone, onClose }: {
  hotelId: string; stayId: string; onDone: () => void; onClose: () => void;
}) {
  const view = useQuery({
    queryKey: ["bill-discount", hotelId, stayId],
    queryFn: () => getDiscountView(hotelId, stayId),
    staleTime: 0,
  });
  const [reason, setReason] = useState("");
  const [percent, setPercent] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const v = view.data;
  const n = Number(percent);
  const valid = percent.trim() !== "" && Number.isFinite(n) && n > 0 && n <= 100;
  const toGm = !!v && !v.anyAmount && valid && v.given + n > v.cap;
  const off = v && valid ? Math.round(v.roomCharges * n) / 100 : null;
  const closed = v?.invoice ? `This stay has tax invoice ${v.invoice}: a discount is given before it, never after.`
    : v?.pending ? `A discount is with the GM already: ${v.pending}.` : null;

  const submit = async () => {
    setBusy(true);
    const res = await giveDiscount(hotelId, stayId,
      { percent: n, reason, ...(note.trim() ? { note: note.trim() } : {}) }, key);
    setBusy(false);
    if (!res.ok) return void toast.error("No discount given", res.reason);
    if (res.data?.asked) toast.success("Sent to the GM", `${n}% for ${reason}. It goes on the bill when the GM approves.`);
    else toast.success(`${n}% discount given`, `${moneyPrecise(res.data?.amount ?? 0)} off the room charges, before GST.`);
    onClose();
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        title="Discount"
        description={v ? `On the room charges, ${moneyPrecise(v.roomCharges)} before GST` : undefined}
        size="sm"
        footer={
          <div className="flex gap-2 w-full justify-end">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!v || !!closed || !valid || !reason}
              onClick={() => void submit()} data-discount-submit>
              {toGm ? "Ask the GM" : "Give discount"}
            </Button>
          </div>
        }
      >
        {!v ? (
          <p className="text-sm text-grey-600">{view.isError ? "The bill could not be read. Try again." : "One moment…"}</p>
        ) : closed ? (
          <p className="text-sm text-grey-700" data-discount-closed>{closed}</p>
        ) : (
          <div className="space-y-4">
            <Field label="Reason" required>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Choose one…</option>
                  {v.reasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label="Percent off the room charges" required
              hint={v.anyAmount ? "You may give any percentage."
                : `The desk gives up to ${v.cap}%${v.given ? ` (${v.given}% given on this stay already)` : ""}; above it, the GM approves.`}>
              {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" placeholder="-" value={percent}
                onChange={(e) => setPercent(e.target.value)} />}
            </Field>
            <Field label="Note" hint="Optional. Kept with the discount, for the GM.">
              {(f) => <Textarea {...fieldProps(f)} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
            <p className="text-sm text-ink-900 tabular" data-discount-preview>
              {off === null ? "Off the room charges: -" : `${moneyPrecise(off)} off the room charges, and the GST on it.`}
            </p>
            {toGm && (
              <p className="text-sm text-grey-700" data-discount-to-gm>
                Above the hotel's {v.cap}%: this goes to the GM, and onto the bill once they approve.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
