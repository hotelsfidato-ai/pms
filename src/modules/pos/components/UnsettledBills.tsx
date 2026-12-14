import { useState } from "react";
import { Card, CardBody, Button, Checkbox, toast } from "@/components/ui";
import { moneyPrecise } from "@/lib/format";
import { settleOrder } from "@/modules/pos/data/till";
import { AskDialog, type Ask } from "@/modules/pos/components/AskDialog";
import { CardMachineField } from "@/modules/finance";

/* ══════════════════════════════════════════════════════════════════
   UNSETTLED BILLS, SETTLED TOGETHER (release 44; HotelMate's Table
   occupancy panel and "Settle Selected Bills", pan-old-soft gap 3)

   Every open bill on the floor - tables and parcels - with its amount and
   the total. Tick several, and settle them all one way: Cash, Card or UPI.

   EACH BILL IS SETTLED ON ITS OWN, through the Till's one settle, so every
   check of a single settle holds for each (the day closed, a delivery with
   no phone, a UPI reference the hotel makes compulsory, cash over ₹1 lakh,
   cash rounded to the rupee). One refused does not stop the others; the
   screen names which and why. Decided under D27-396: not one all-or-nothing
   transaction, because a bill refused for its own reason (a function's
   bill) must not keep the rest of the night's bills open.
   ══════════════════════════════════════════════════════════════════ */

export interface OpenBill { orderId: string; orderNo: string | null; label: string; payable: number }

const WAYS = [
  { method: "cash", word: "Cash" },
  { method: "card", word: "Card" },
  { method: "upi", word: "UPI" },
] as const;

export function UnsettledBills({ hotelId, bills, onDone }: {
  hotelId: string; bills: OpenBill[]; onDone: () => void;
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  /* Which card machine took them, settled by card (330): the same one on each. */
  const [machine, setMachine] = useState("");
  /* A bill settled elsewhere since leaves the tick with it. */
  const chosen = bills.filter((b) => ticked.has(b.orderId));
  const sum = (list: OpenBill[]) => Math.round(list.reduce((a, b) => a + b.payable * 100, 0)) / 100;
  const tick = (id: string, on: boolean) => setTicked((t) => {
    const next = new Set(t);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const settle = async (method: "cash" | "card" | "upi", reference: string) => {
    const refused: string[] = [];
    let settled = 0;
    for (const b of chosen) {
      try {
        const res = await settleOrder(hotelId, b.orderId, method, undefined, undefined, {}, null, reference || undefined,
          machine || undefined);
        if (res.ok) settled += 1;
        else refused.push(`${b.label}: ${res.reason}`);
      } catch {
        refused.push(`${b.label}: the connection is down.`);
      }
    }
    setTicked(new Set());
    onDone();
    if (settled) toast.success(`${settled} bill${settled === 1 ? "" : "s"} settled`);
    if (refused.length) toast.error(`${refused.length} not settled`, refused.join(" "));
  };

  const askSettle = (method: "cash" | "card" | "upi", word: string) => setAsk({
    title: `Settle ${chosen.length} bill${chosen.length === 1 ? "" : "s"} by ${word}?`,
    body: `${moneyPrecise(sum(chosen))} in all: ${chosen.map((b) => b.label).join(", ")}. `
      + (method === "cash" ? "Each is rounded to the rupee, as at the Till." : "Each bill gets the same reference."),
    ...(method === "cash" ? {} : {
      field: { label: method === "upi" ? "UPI reference" : "Card approval", required: false,
               hint: "Blank if there is none." },
    }),
    confirm: `Settle by ${word}`,
    onConfirm: (text) => settle(method, text),
  });

  if (bills.length === 0) return null;
  const allTicked = bills.every((b) => ticked.has(b.orderId));

  return (
    <section className="mt-8" data-unsettled>
      <h2 className="text-md font-semibold text-ink-900 mb-3">Unsettled bills</h2>
      <Card>
        <CardBody>
          <ul className="divide-y divide-grey-100 border-b border-grey-100">
            <li className="flex items-center gap-3 py-2 text-sm">
              <Checkbox label="Tick all" checked={allTicked}
                        onCheckedChange={(on) => setTicked(on ? new Set(bills.map((b) => b.orderId)) : new Set())} />
            </li>
            {bills.map((b) => (
              <li key={b.orderId} className="flex items-center gap-3 py-2 text-sm">
                <Checkbox aria-label={`Tick ${b.label}`} checked={ticked.has(b.orderId)}
                          onCheckedChange={(on) => tick(b.orderId, on)} />
                <span className="flex-1 min-w-0 truncate">{b.label}</span>
                <span className="text-grey-600 tabular">{b.orderNo ?? "-"}</span>
                <span className="w-28 text-right tabular font-medium">{moneyPrecise(b.payable)}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-3 py-2 text-sm font-medium">
            <span className="flex-1">
              {chosen.length ? `${chosen.length} ticked: ${moneyPrecise(sum(chosen))}` : "Tick bills to settle them together."}
            </span>
            <span className="tabular" data-unsettled-total>All open: {moneyPrecise(sum(bills))}</span>
          </p>
          {/* WHICH CARD MACHINE (330): for Settle by Card; optional unless the hotel asks. */}
          <div className="mb-3 empty:hidden">
            <CardMachineField hotelId={hotelId} forCard value={machine} onChange={setMachine} />
          </div>
          <div className="flex gap-2 flex-wrap">
            {WAYS.map((w) => (
              <Button key={w.method} variant="secondary" disabled={chosen.length === 0}
                      onClick={() => askSettle(w.method, w.word)}>
                Settle by {w.word}
              </Button>
            ))}
          </div>
        </CardBody>
      </Card>
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </section>
  );
}
