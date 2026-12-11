import { useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button, DocPage, toast } from "@/components/ui";
import { useDocumentTitle } from "@/lib/documentTitle";
import { moneyPrecise, dateShort, amountInWords } from "@/lib/format";
import { printPage } from "@/lib/printPage";
import { placeLine } from "../place";
import { getAdvanceReceipt, type AdvanceReceipt } from "../data/receipts";

/* ══════════════════════════════════════════════════════════════════
   THE ADVANCE RECEIPT (release 42, lane FIN item 1)

   One page for money taken on a booking or a guest in house: its number
   from the hotel's own series, the hotel's name and GSTIN, the guest and
   the booking, the amount in figures and in words, each way it was paid
   with its reference, and who took it. A plain receipt: no tax is worked
   out on it, and it says so (rule 50's receipt voucher waits for the CA).
   It prints by itself when the advance is taken (`useReceiptPrinter`,
   from the bill's Settle), and again from the payment's line (this page).
   ══════════════════════════════════════════════════════════════════ */

export function ReceiptSheet({ r }: { r: AdvanceReceipt }) {
  return (
    <article className="space-y-5 text-ink-900" data-advance-receipt>
      <header className="space-y-0.5">
        <p className="text-lg font-semibold">{r.hotel.name}</p>
        <p className="text-sm text-grey-700">{placeLine(r.hotel.address, r.hotel.city, r.hotel.state)}</p>
        {r.hotel.phone && <p className="text-sm text-grey-700">{r.hotel.phone}</p>}
        {r.hotel.gstin && r.hotel.legalName && <p className="text-sm text-grey-700">{r.hotel.legalName}</p>}
        <p className="text-sm text-grey-700">GSTIN {r.hotel.gstin ?? "-"}</p>
      </header>
      <h1 className="text-xl font-semibold">Advance receipt</h1>
      {r.takenBack && (
        <p className="text-base font-semibold text-brand-red-700">A payment on this receipt was reversed.</p>
      )}
      <dl className="grid grid-cols-[10rem_1fr] gap-y-1.5 text-base">
        <dt className="text-grey-600">Receipt no.</dt><dd className="tabular">{r.number}</dd>
        <dt className="text-grey-600">Date</dt><dd>{dateShort(r.date)}</dd>
        <dt className="text-grey-600">Received from</dt><dd>{r.guest}</dd>
        <dt className="text-grey-600">Booking</dt>
        <dd>{r.booking}{r.room ? `, Room ${r.room}` : ""} · {dateShort(r.checkIn)} to {dateShort(r.checkOut)}</dd>
        <dt className="text-grey-600">Amount</dt>
        <dd className="font-semibold tabular">{moneyPrecise(r.amount)}</dd>
        <dt className="text-grey-600">In words</dt><dd>{amountInWords(r.amount)}</dd>
      </dl>
      <table className="w-full text-base">
        <thead>
          <tr className="text-left text-sm text-grey-600 border-b border-grey-200">
            <th className="py-1 font-medium">Paid by</th>
            <th className="py-1 font-medium">Reference</th>
            <th className="py-1 font-medium text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i} className="border-b border-grey-100">
              <td className="py-1">{l.method}{l.takenBack ? " (reversed)" : ""}</td>
              <td className="py-1">{l.reference ?? "-"}</td>
              <td className="py-1 text-right tabular">
                {moneyPrecise(l.amount)}
                {l.roundOff ? ` (cash ${moneyPrecise(l.amount + l.roundOff)})` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="grid grid-cols-[10rem_1fr] gap-y-1.5 text-base">
        <dt className="text-grey-600">Received by</dt><dd>{r.takenBy ?? "-"}</dd>
      </dl>
      <p className="text-sm text-grey-600">
        Received as an advance against the stay. It is set against the bill at check-out; the tax invoice is issued then.
      </p>
      <div className="grid grid-cols-2 gap-8 pt-10 text-sm text-grey-600">
        <p className="border-t border-grey-300 pt-1">Guest's signature</p>
        <p className="border-t border-grey-300 pt-1">For {r.hotel.legalName ?? r.hotel.name}</p>
      </div>
    </article>
  );
}

export default function AdvanceReceiptPage() {
  const { code = "", id = "", postingId = "" } = useParams();
  const receipt = useQuery({
    queryKey: ["advance-receipt", code, id, postingId],
    queryFn: () => getAdvanceReceipt(code, id, postingId),
  });
  useDocumentTitle("Advance receipt");
  const r = receipt.data;

  return (
    <DocPage
      toolbar={
        <Button variant="primary" onClick={() => void printPage()} disabled={!r}>
          <Printer className="size-4" />
          Print
        </Button>
      }
    >
      {r ? <ReceiptSheet r={r} />
        : receipt.isError ? <p className="text-sm text-brand-red-700">The receipt could not be read. Try again.</p>
        : r === null ? <p className="text-sm text-grey-600">This payment has no advance receipt.</p>
        : <p className="text-sm text-grey-600">One moment…</p>}
    </DocPage>
  );
}

/** Prints a payment's receipt where the payment was taken: read, drawn off
    screen, printed (the invoice's way, `useInvoicePrinter`). */
export function useReceiptPrinter(hotelId: string, stayId: string) {
  const [shown, setShown] = useState<AdvanceReceipt | null>(null);
  const print = async (postingId: string) => {
    const r = await getAdvanceReceipt(hotelId, stayId, postingId).catch(() => null);
    if (!r) {
      toast.error("The receipt did not print", "Print it from the payment's line on the bill.");
      return;
    }
    flushSync(() => setShown(r));
    try { await printPage(); } finally { setShown(null); }
  };
  const node = shown && createPortal(
    <div className="invoice-print" data-receipt-print><ReceiptSheet r={shown} /></div>, document.body);
  return { print, node };
}
