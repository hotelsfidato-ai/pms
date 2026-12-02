import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { Button, toast } from "@/components/ui";
import { getGuestMessages, sendCheckInLink } from "./data/guestMessages";
import { NOTHING_SENT, useSendsNothing } from "@/lib/testHotel";
import { asksFirst, SendAnyway } from "./SendAnyway";

/* ══════════════════════════════════════════════════════════════════
   SEND CHECK-IN LINK (D27-105) - one button, for whichever screen shows
   a booking

   Since D27-264 it RESENDS THE VOUCHER, whose PDF prints the guest's own
   check-in page as a link and a QR code - every way the guest can be
   reached (WhatsApp on the tick, and email). The server decides and refuses
   a booking still waiting for the hotel. Each press sends it again: a clerk
   who presses twice means it. Where nothing can send, the button is off and
   the sender's own sentence says why (D21-25), never a button that was
   never going to work. HIDDEN unless the hotel switched online check-in on
   (off by default since the owner's 2 December, migration 281).
   ══════════════════════════════════════════════════════════════════ */

export function SendCheckInLink({ hotelId, stayId }: { hotelId: string; stayId: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  /* The same read, and the same key, as the voucher beside it. */
  const sent = useQuery({
    queryKey: ["guest-messages", hotelId, stayId],
    queryFn: () => getGuestMessages(hotelId, stayId),
  });
  const connected = sent.data?.connected ?? false;
  /* NOTHING LEAVES A TEST HOTEL (the owner's D27-296 (4)): off, with the
     sentence the server refuses a send with (409) - but the training hotel's
     goes, marked DEMO (288). */
  const test = useSendsNothing(hotelId);
  if (!sent.data?.onlineCheckIn) return null;

  const send = async (anyway = false) => {
    setBusy(true);
    try {
      await sendCheckInLink(hotelId, stayId, anyway);
      setAsk(false);
      toast.success("Voucher sent again, with the check-in link");
      void qc.invalidateQueries({ queryKey: ["guest-messages", hotelId, stayId] });
    } catch (error) {
      if (asksFirst(error)) setAsk(true);
      else toast.error("Voucher not sent", error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };
  if (ask) return <SendAnyway busy={busy} onYes={() => void send(true)} onNo={() => setAsk(false)} />;

  return (
    <div className="space-y-1">
      <Button variant="secondary" loading={busy} disabled={!connected || test} onClick={() => void send()}>
        <Link2 className="size-4" /> Send check-in link
      </Button>
      {test ? (
        <p className="text-sm text-grey-500">{NOTHING_SENT}</p>
      ) : sent.data && !connected && (
        <p className="text-sm text-grey-500">{sent.data.notConnected}</p>
      )}
    </div>
  );
}
