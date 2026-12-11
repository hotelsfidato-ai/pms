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

   A DUPLICATE SAYS WHY (328, release 44): a paid bill printed again is
   refused without a reason from the hotel's list, and the refusal carries
   the list - one button per reason, whose tap prints it (and opens the tab
   in that tap). Several ticked bills (Bill history) are asked once.
   ══════════════════════════════════════════════════════════════════ */

export function useBillPrint(hotelId: string) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const setup = useKotSetup(hotelId);
  /* The reason rides to the bill page, whose Print here records the duplicate. */
  const url = (orderId: string, reason?: string) =>
    `/pos/${hotelId}/bill/${orderId}${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`;
  const refused = (orderId: string) => setAsk({
    title: "Open the bill",
    body: "This browser did not open the bill by itself. It opens on this device from here.",
    confirm: "Open the bill",
    onConfirm: () => { window.open(url(orderId), "_blank"); },
  });
  const here = (orderId: string, tab?: Window | null, reason?: string) => {
    if (tab) return void (tab.location.href = url(orderId, reason));
    if (!window.open(url(orderId, reason), "_blank")) refused(orderId);
  };
  /** Why it is printed again: one button per reason on the hotel's list. */
  const askWhy = (reasons: string[], go: (reason: string) => void, many?: number) => setAsk({
    title: many ? `Why are the ${many} bills printed again?` : "Why is this bill printed again?",
    body: many ? "The paid ones print as BILL · DUPLICATE, each with this reason."
      : "It is paid, so it prints as BILL · DUPLICATE, with this reason in the Duplicate prints report.",
    confirm: "", onConfirm: () => undefined,
    choices: reasons.map((r) => ({ label: r, onChoose: () => { go(r); } })),
  });

  /** `after`: once the server has the print - the floor's "Bill printed".
      `reason`: why a paid bill is printed again, picked from the list (328). */
  const print = async (orderId: string, after?: () => void, reason?: string) => {
    const tab = setup.data && setup.data.billPrinter === null ? window.open("", "_blank") : undefined;
    let res: Awaited<ReturnType<typeof askBillPrint>>;
    try {
      res = await askBillPrint(hotelId, orderId, reason);
    } catch {
      tab?.close();
      return void toast.error("Not printed", "The connection is down. Print it again when it is back.");
    }
    if (!res.ok && res.reasons?.length && !reason) {
      tab?.close();
      return askWhy(res.reasons, (r) => void print(orderId, after, r));
    }
    if (!res.ok) { tab?.close(); return void toast.error("Not printed", res.reason); }
    after?.();
    const what = BILL_TITLE[res.heading];
    /* NC stays in capitals in a sentence (D27-351). */
    const named = res.heading === "nc" ? "NC bill" : what.toLowerCase();
    if (!res.sentTo) return void (tab === null ? refused(orderId) : here(orderId, tab, reason));
    tab?.close();
    if (res.sentTo.online) return void toast.success(`${what} sent to ${res.sentTo.name}`);
    const printer = res.sentTo.name;
    setAsk({
      title: `${printer} is offline`,
      body: `The bill printer has not been seen for a while. The ${named} waits there and prints when it is back - or print it here now.`,
      confirm: "Print here",
      onConfirm: () => { here(orderId, undefined, reason); },
    });
  };

  /** SEVERAL TICKED BILLS AT ONCE (release 44, HotelMate's Print Selected
      Bills): the reason asked once, then each bill asked of the bill printer
      in turn. With none chosen, or it offline, they open together on this
      device - one page, one Print here. `reasons`: the hotel's list. */
  const printMany = (orderIds: string[], reasons: string[], after?: () => void) => {
    const go = async (reason: string) => {
      const tab = setup.data && setup.data.billPrinter === null ? window.open("", "_blank") : undefined;
      const refusals: string[] = [];
      let sentTo: { name: string; online: boolean } | null = null;
      for (const id of orderIds) {
        try {
          const res = await askBillPrint(hotelId, id, reason);
          if (!res.ok) refusals.push(res.reason);
          else sentTo = res.sentTo;
        } catch {
          refusals.push("The connection is down.");
          break;
        }
      }
      after?.();
      const sent = orderIds.length - refusals.length;
      if (refusals.length) toast.error(`${refusals.length} not printed`, refusals[0]);
      if (sent === 0) return void tab?.close();
      const all = `/pos/${hotelId}/bill/${orderIds.join(",")}?reason=${encodeURIComponent(reason)}`;
      if (!sentTo) {
        if (tab) tab.location.href = all;
        else if (!window.open(all, "_blank")) toast.error("Not opened", "This browser did not open the bills. Tick them and print again.");
        return;
      }
      tab?.close();
      if (sentTo.online) return void toast.success(`${sent} bill${sent === 1 ? "" : "s"} sent to ${sentTo.name}`);
      setAsk({
        title: `${sentTo.name} is offline`,
        body: `The ${sent} bills wait there and print when it is back - or print them here now.`,
        confirm: "Print here",
        onConfirm: () => { if (!window.open(all, "_blank")) toast.error("Not opened", "This browser did not open the bills."); },
      });
    };
    askWhy(reasons, (r) => void go(r), orderIds.length);
  };

  return { print, printMany, dialog: <AskDialog ask={ask} onClose={() => setAsk(null)} /> };
}
