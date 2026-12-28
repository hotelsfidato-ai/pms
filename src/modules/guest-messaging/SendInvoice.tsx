import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { Button, toast } from "@/components/ui";
import { getGuestMessages } from "./data/guestMessages";
import { sendInvoice } from "./data/settings";
import { NOTHING_SENT, useSendsNothing } from "@/lib/testHotel";
import { asksFirst, SendAnyway } from "./SendAnyway";

/* ══════════════════════════════════════════════════════════════════
   SEND INVOICE (D27-252, D27-261) - one button, for the Invoice page

   The tax invoice with its PDF to the stay's guest, by email only (D27-284),
   if it has not gone yet - a company's too (Q5), never a credit
   note (Q6). Where nothing can send, the button is off and the sender's own
   sentence says why (WhyInvoiceNotSent).
   ══════════════════════════════════════════════════════════════════ */

export function SendInvoice({ hotelId, number }: { hotelId: string; number: string }) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const state = useQuery({ queryKey: ["guest-messages", hotelId], queryFn: () => getGuestMessages(hotelId) });
  const connected = state.data?.connected ?? false;
  /* NOTHING LEAVES A TEST HOTEL (the owner's D27-296 (4)): off, with the
     sentence the server refuses a send with (409) - but the training hotel's
     goes, marked DEMO (288). */
  const test = useSendsNothing(hotelId);

  const send = async (anyway = false) => {
    setBusy(true);
    try {
      await sendInvoice(hotelId, number, anyway);
      setAsk(false);
      toast.success("Invoice sent to the guest");
    } catch (error) {
      if (asksFirst(error)) setAsk(true);
      else toast.error("Invoice not sent", error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (ask) {
    return (
      <div className="print:hidden">
        <SendAnyway busy={busy} onYes={() => void send(true)} onNo={() => setAsk(false)} />
      </div>
    );
  }

  return (
    <Button variant="secondary" className="print:hidden" loading={busy} disabled={!connected || test} onClick={() => void send()}>
      <Send className="size-4" /> Send invoice
    </Button>
  );
}

/** Why Send invoice is off: a full row of the page's bar, for under the buttons.
    Beside the button it was squeezed to the button's width. */
export function WhyInvoiceNotSent({ hotelId }: { hotelId: string }) {
  const state = useQuery({ queryKey: ["guest-messages", hotelId], queryFn: () => getGuestMessages(hotelId) });
  const test = useSendsNothing(hotelId);
  const why = test ? NOTHING_SENT : state.data && !state.data.connected ? state.data.notConnected : null;
  return why ? <p className="basis-full text-sm text-grey-500">{why}</p> : null;
}
