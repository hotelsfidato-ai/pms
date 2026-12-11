import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQueries } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { Printer } from "lucide-react";
import { getOrder, nextBillHeading, printBillHere, type BillHeading } from "@/modules/pos/data/till";
import { BillPaper } from "@/modules/pos/components/BillSlip";
import { printRoll } from "@/modules/pos/lib/printRoll";
import { ReadFailed, Button, NativeSelect, toast } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   THE BILL PAGE — the bill on this device

   It prints from the browser; there is no driver and no native app, which
   is the whole reason this system is web based. The paper is BillSlip,
   the same the bill printer prints (D27-292).

   "PRINT HERE" (the owner's D27-292): with a bill printer chosen, Print bill
   sends the bill there; this page is where it is printed on the device
   instead - with none chosen, or with the bill printer offline. Printing
   here takes a bill waiting at the bill printer off its list, and the paper
   says what it is: BILL, or BILL · DUPLICATE (D27-334).

   SEVERAL BILLS (release 44): Bill history's ticked bills open here as one
   page, `/bill/<id>,<id>`, one after the other on the roll. A paid bill
   printed again says why (328): the reason picked comes in `?reason=`; the
   page asks for one from the hotel's list when it did not.
   ══════════════════════════════════════════════════════════════════ */

export default function BillPage() {
  const { code, id } = useParams();
  const hotelId = code ?? "";
  const ids = (id ?? "").split(",").filter(Boolean);
  const [params] = useSearchParams();
  const [reason, setReason] = useState(params.get("reason") ?? "");
  /* What the server said each print is, once it has been asked. */
  const [printed, setPrinted] = useState<Record<string, BillHeading>>({});
  const [busy, setBusy] = useState(false);
  const slipRef = useRef<HTMLDivElement>(null);

  const orders = useQueries({
    queries: ids.map((orderId) => ({
      queryKey: ["bill", hotelId, orderId],
      queryFn: () => getOrder(hotelId, orderId),
      /* Asked each time: whether it is paid decides what it says it is. */
      staleTime: 0,
    })),
  });

  if (orders.some((o) => o.isLoading)) {
    return <p className="p-8 text-grey-500">Loading…</p>;
  }
  /* POS-4: every failure used to print "No such order." on the page a
     guest is handed. The server says that itself when it is true. */
  const failed = orders.find((o) => !o.data && o.error);
  if (failed) {
    return (
      <ReadFailed
        error={failed.error}
        what="this bill"
        onRetry={() => void failed.refetch()}
      />
    );
  }
  const bills = orders.flatMap((o) => (o.data ? [o.data] : []));
  if (bills.length === 0) {
    return <p className="p-8 text-grey-500">No such order.</p>;
  }

  /* A duplicate needs a reason from the list (328), picked here if it did not come with the page. */
  const duplicates = bills.some((o) => !printed[o.id] && nextBillHeading(o) === "duplicate");
  const reasons = bills.find((o) => o.reprintReasons?.length)?.reprintReasons ?? [];
  const needsReason = duplicates && !reason;

  /* Each print is written down first, so the bill printer does not print it
     too and the next one says DUPLICATE; then the paper. */
  const printHere = async () => {
    setBusy(true);
    const told: Record<string, BillHeading> = {};
    try {
      for (const o of bills) {
        const res = await printBillHere(hotelId, o.id, reason || undefined);
        if (!res.ok) return void toast.error(`Bill ${o.orderNo} not printed`, res.reason);
        told[o.id] = res.heading;
      }
    } catch {
      return void toast.error("Not printed", "The connection is down. Print it again when it is back.");
    } finally {
      setBusy(false);
    }
    flushSync(() => setPrinted(told));
    void printRoll(slipRef.current);
  };

  return (
    <div className="bg-grey-100 print:bg-white min-h-screen py-6 print:py-0 [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
      <style>{`
        @media print {
          .no-print { display: none !important; }
        }
      `}</style>

      <div className="no-print mx-auto mb-4 flex flex-wrap gap-2 px-3" style={{ maxWidth: "80mm" }}>
        {duplicates && (
          <NativeSelect aria-label="Why it is printed again" value={reason}
                        onChange={(e) => setReason(e.target.value)} className="basis-full">
            <option value="">Why is it printed again?</option>
            {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
          </NativeSelect>
        )}
        <Button loading={busy} disabled={needsReason} onClick={() => void printHere()}>
          <Printer className="size-4" />
          {bills.length > 1 ? `Print the ${bills.length} bills here` : "Print here"}
        </Button>
        <Button onClick={() => window.close()}>
          Close
        </Button>
      </div>

      <div ref={slipRef} className="space-y-6 print:space-y-0">
        {bills.map((o) => (
          <BillPaper key={o.id} order={o} heading={printed[o.id] ?? nextBillHeading(o)} />
        ))}
      </div>
    </div>
  );
}
