import { useState } from "react";
import { toast } from "@/components/ui";
import { AskDialog, type Ask } from "@/modules/pos/components/AskDialog";
import { askBillPrint, BILL_TITLE } from "@/modules/pos/data/till";
import { useKotSetup } from "@/modules/pos/components/KotStation";

/* ══════════════════════════════════════════════════════════════════
   PRINT BILL, FROM ANY SCREEN (the owner's D27-292)

   With a bill printer chosen in Restaurant setup's KOT section, the bill
   goes there and prints silently, and the screen says where it went:
   "Bill sent to Bar PC". Offline, the screen offers Print here
   - the bill still waits there unless it is printed here. With none
   chosen, the bill opens on this device, as it always did (the owner).

   One flow for Tables, the Till and the Terminal, so the three cannot
   disagree about where a bill went.

   THE TAB OPENS IN THE TAP (UXO-19). It opened after the server answered,
   and Safari on an iPad - and a kiosk shell - refuse a tab opened once the
   tap is over: the bill silently did not appear. Where no bill printer is
   chosen (the KOT section every restaurant screen already reads), the tab
   opens at once and is pointed at the bill when the answer comes; a printer
   hotel opens none, so no tab flashes. A tab refused anyway is offered
   again as a button, whose own tap opens it.
   ══════════════════════════════════════════════════════════════════ */

export function useBillPrint(hotelId: string) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const setup = useKotSetup(hotelId);
  const url = (orderId: string) => `/pos/${hotelId}/bill/${orderId}`;
  const refused = (orderId: string) => setAsk({
    title: "Open the bill",
    body: "This browser did not open the bill by itself. It opens on this device from here.",
    confirm: "Open the bill",
    onConfirm: () => { window.open(url(orderId), "_blank"); },
  });
  const here = (orderId: string, tab?: Window | null) => {
    if (tab) return void (tab.location.href = url(orderId));
    if (!window.open(url(orderId), "_blank")) refused(orderId);
  };

  /** `after`: once the server has the print - the floor's "Bill printed". */
  const print = async (orderId: string, after?: () => void) => {
    const tab = setup.data && setup.data.billPrinter === null ? window.open("", "_blank") : undefined;
    let res: Awaited<ReturnType<typeof askBillPrint>>;
    try {
      res = await askBillPrint(hotelId, orderId);
    } catch {
      tab?.close();
      return void toast.error("Not printed", "The connection is down. Print it again when it is back.");
    }
    if (!res.ok) { tab?.close(); return void toast.error("Not printed", res.reason); }
    after?.();
    const what = BILL_TITLE[res.heading];
    /* NC stays in capitals in a sentence (D27-351). */
    const named = res.heading === "nc" ? "NC bill" : what.toLowerCase();
    if (!res.sentTo) return void (tab === null ? refused(orderId) : here(orderId, tab));
    tab?.close();
    if (res.sentTo.online) return void toast.success(`${what} sent to ${res.sentTo.name}`);
    const printer = res.sentTo.name;
    setAsk({
      title: `${printer} is offline`,
      body: `The bill printer has not been seen for a while. The ${named} waits there and prints when it is back - or print it here now.`,
      confirm: "Print here",
      onConfirm: () => { here(orderId); },
    });
  };

  return { print, dialog: <AskDialog ask={ask} onClose={() => setAsk(null)} /> };
}
