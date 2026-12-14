import { ReadyReasons, AskGmDialog } from "@/modules/front-desk";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Undo2, Plus, Receipt, LogOut, Printer, ArrowLeftRight, Pencil, Wallet, Building2,
  Split as SplitIcon, Percent,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useCurrentHotel, useRole } from "@/lib/session";
import { useUi } from "@/lib/ui";
import { can } from "@/lib/permissions";
import { money, moneyPrecise, dateShort, parseAmount, amountError } from "@/lib/format";
import {
  CHARGE_CATEGORIES, payingWays, canCheckOut,
  type ChargeCategory,
} from "@/lib/rules";
import { getRateBeforeGst, getTaxRate } from "@/modules/finance/data/tax";
import {
  Button, Checkbox, Combobox, Field, Input, NativeSelect, StatusPill, Tooltip, toast, Textarea, fieldProps,
  Dialog, DialogContent, DialogTrigger,
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, Menu, MenuItem,
} from "@/components/ui";
import { getFolioPostings, getFolioBalance, postCharge, reverseCharge, settle, reverseChargeAllowed, editCharge, changeRate, changePaymentMethod, type BillLine, type SettleInput } from "@/modules/finance/data/postings";
import { checkOut, earlyArrival, expressCheckIn, leavingEarly, LeavingEarlyStep, type StayRow } from "@/modules/front-desk";
import { type OperationResult, type Posting, type Stay, BTC_WORDS } from "@/data/repositories";
import { listStayFolios, openFolio, transferPosting, listBillingCompanies, type StayFolio } from "@/modules/finance/data/folios";
import { LateCheckOutFlow } from "@/modules/front-desk";
import { getStayBill } from "@/modules/finance/data/bill";
import { moveToCompany } from "@/modules/finance/data/btc";
import { getChargeList } from "@/modules/finance/data/money";
import { billSections, sectionsTotal } from "@/modules/finance/sections";
import { BillPrint } from "./BillPrint";
import { MoreWays, waysPayload, waysProblem, waysTotal, waysWords, type WayLine } from "./MoreWays";
import { CardMachineField, cardMachinePayload } from "./CardMachineField";
import { RefundStep } from "./RefundStep";
import { TaxInvoiceStep } from "./TaxInvoiceStep";
import { useGroupSettings } from "@/modules/admin";
import { useReceiptPrinter } from "../pages/AdvanceReceipt";
import { DiscountDialog } from "./DiscountDialog";

/* ══════════════════════════════════════════════════════════════════
   FLOWS B AND C — charge, settle, check out

   The ledger is append-only and this panel makes that legible rather
   than hiding it. A wrong posting is reversed; the reversal appears
   as its own line, in rose, and the original stays visible with a
   strike through it.

   Check-out is shown DISABLED with its reason while a balance is
   outstanding — never hidden. That is Rule 6, and it is the point of
   the whole departure flow.
   ══════════════════════════════════════════════════════════════════ */

/* No `const USER = "front desk"` (MEMORY 256, as FD-2 did for check-in and
   the walk-in): the server never read it. A line is signed by whoever is
   signed in (`posted_by`, 101), and the bill prints that person's name. */

export function FolioPanel({
  hotelId, stay, businessDate,
}: {
  hotelId: string;
  stay: Stay;
  businessDate: string;
}) {
  const qc = useQueryClient();
  const [lateOut, setLateOut] = useState(false);
  /* CHECKED OUT HERE (D27-341): the bill offers the tax invoice where Check
     out was. Every read is marked out of date but only this stay's are asked
     again now; the lists behind are asked when this panel closes. Asked at
     once, the guest left the list, and the panel with them, before the desk
     saw the option. */
  const [left, setLeft] = useState(false);
  const gone = left || stay.status === "checked-out";
  const leftRef = useRef(false);
  useEffect(() => () => { if (leftRef.current) void qc.invalidateQueries(); }, [qc]);
  const checkedOut = () => {
    leftRef.current = true;
    setLeft(true);
    void qc.invalidateQueries({ refetchType: "none" });
    void qc.invalidateQueries({ predicate: (q) => q.queryKey.includes(stay.id) });
  };
  /* Form III: where a foreign guest goes next, asked at check-out while
     they are at the desk (D27-25). The server refuses without it. */
  const [foreignCompanion, setForeignCompanion] = useState(false);
  const foreign = foreignCompanion || (stay.nationality ?? "IN").toUpperCase() !== "IN";
  const [nextDestination, setNextDestination] = useState("");
  /* A WRITE THAT CHANGES ONLY THE BILL ASKS AGAIN ONLY WHAT SHOWS IT (the
     owner's D27-316 (2)). It was `invalidateQueries()`: every read on screen
     asked again - 36 after one payment over In house on the 13 October copy,
     21 of them a bill per row. Now every read is marked out of date, to be
     asked again when next shown; this stay's own reads (their keys name it),
     the bell (who owes), the Rooms board and Folios are asked now, if shown;
     and In house and Due out take this stay's balance from its own read. A
     change of rate or a check-out changes the stay itself, and still asks
     everything again (`refreshAll`). */
  const refreshAll = () => qc.invalidateQueries();
  const refresh = async () => {
    void qc.invalidateQueries({ refetchType: "none" });
    void qc.invalidateQueries({ predicate: (q) => q.queryKey.includes(stay.id)
      || ["notifications", "stay-view", "open-folios"].includes(String(q.queryKey[0])) });
    const now = await qc.fetchQuery({
      queryKey: ["folio-balance", hotelId, stay.id],
      queryFn: () => getFolioBalance(hotelId, stay.id),
    }).catch(() => undefined);
    if (now === undefined) return;
    for (const list of ["in-house", "departures"]) {
      qc.setQueriesData<StayRow[]>({ queryKey: [list, hotelId] }, (rows) =>
        rows?.some((s) => s.id === stay.id && "balance" in s)
          ? rows.map((s) => (s.id === stay.id ? { ...s, balance: now ?? undefined } : s))
          : undefined);
    }
  };

  /* D24-18: each act only for a role the server's gate lets do it (roleGate,
     from the one matrix): a charge or a second bill is invoice create, a
     payment payment create, a reversal or a move invoice edit, the check-out
     reservation edit. The proforma bill is a read the server does not gate:
     whoever may see bills, invoice view (the owner's D25-29). */
  const role = useRole();
  const mayCharge = can(role, "create", "invoice");
  const mayChange = can(role, "edit", "invoice");
  const mayPay = can(role, "create", "payment");
  const mayPrint = can(role, "view", "invoice");
  const mayCheckOut = can(role, "edit", "reservation");
  /* D27-157: the owner, an administrator or the GM - `approve` on a booking,
     the three who correct a closed day (the server asks the same). */
  const mayEdit = can(role, "approve", "reservation");
  /* The advance receipt, printed as it is taken (release 42, FIN-1). */
  const receiptPrinter = useReceiptPrinter(hotelId, stay.id);

  const postings = useQuery({
    queryKey: ["folio-postings", hotelId, stay.id],
    queryFn: () => getFolioPostings(hotelId, stay.id),
  });
  const balance = useQuery({
    queryKey: ["folio-balance", hotelId, stay.id],
    queryFn: () => getFolioBalance(hotelId, stay.id),
  });
  /* The property's own clock and its late charge. Read here rather
     than passed down, because the dialog must show the real figure —
     a screen that says "₹1,000" while the property charges nothing is
     worse than one that says nothing. */
  const clock = useQuery({
    queryKey: ["early-arrival", hotelId],
    queryFn: () => earlyArrival(hotelId),
    enabled: !!hotelId,
  });

  /* CHECK OUT FOLLOWS THE BALANCE ON SCREEN (D27-313): the one rule on the
     balance above. It was a second question asked under a key holding the
     balance, so each payment began a new question with no answer, and the
     button greyed with no reason for ~4 s. Now it keeps its answer while the
     balance refetches and refuses the moment money is owed. No bill owes
     nothing (D17-16); no answer until the balance has loaded. */
  const checkoutPermitted = balance.isSuccess ? canCheckOut(stay, balance.data ?? 0, money) : undefined;
  const stayFolios = useQuery({
    queryKey: ["stay-folios", hotelId, stay.id],
    queryFn: () => listStayFolios(hotelId, stay.id),
  });

  /* null is every bill at once. A stay with one folio never sees the
     strip, so this stays null and the ledger reads exactly as before. */
  const [only, setOnly] = useState<string | null>(null);

  const folios = stayFolios.data ?? [];
  const all = postings.data ?? [];
  const lines = only === null ? all : all.filter((p) => p.folioId === only);
  /* null: no bill yet (D17-16). The header says so; settling and the
     invoice work on the zero they always did, since nothing is owed. */
  const billed = balance.data ?? null;
  const due = billed ?? 0;
  const toCome = useStayDue(hotelId, stay);
  /* Once overpaid, the refund step stays: the refund brings the bill to ₹0,
     and its receipt link must outlive the credit. It hides itself when
     nothing is owed back and nothing was given. */
  const [wasOverpaid, setWasOverpaid] = useState(false);
  if (due < 0 && !wasOverpaid) setWasOverpaid(true);
  /* THE ADVANCE BEFORE CHECK-IN (the owner's D27-328 (3)): the check-in
     sends the desk here for it, so Settle takes it before arrival - the
     server's own figure, the check-in's read (same key, one cache). */
  const advance = useQuery({
    queryKey: ["express-check-in", hotelId, stay.id, undefined],
    queryFn: () => expressCheckIn(hotelId, stay.id),
    enabled: stay.status === "due-in",
  });

  /* THE CHECK-OUT, ONE FUNCTION for the Check out button and for "Take
     payment and check out" (UXF-01). A refusal with a reason is read in the
     window that asked; the late reason and the next destination are other
     steps (`why` carries the server's words for the panel's line). */
  /* PAID, BUT NOT OUT (UXF-01): the payment stands - it is its own posting -
     and the panel says in red that the guest is still in the house, and why. */
  const [notOut, setNotOut] = useState<string | null>(null);
  const [more, setMore] = useState<"proforma" | "split" | "rate" | "discount" | null>(null);
  const shutMore = (o: boolean) => { if (!o) setMore(null); };
  const outFor = async (earlyReason?: string): Promise<{ ok: boolean; reason?: string; why?: string }> => {
    const res = await checkOut(hotelId, stay.id,
      earlyReason ? { earlyReason } : undefined, nextDestination.trim());
    if (res.ok) {
      setNotOut(null);
      toast.success(`${stay.guest} checked out`, `Room ${stay.roomNumber} is now dirty and on housekeeping's board.`);
      checkedOut();
      return { ok: true };
    }
    /* THE WAY THROUGH, not another toast.
       This refusal used to be a dead end: press, read why it
       will not work, press again. Five identical toasts stacked
       up in the owner's screenshot, which is what that loop
       looks like. Rule 6 says a blocked action is shown with
       its reason; it does not say the reason is the end of the
       conversation. */
    if (res.needs === "late-reason") {
      setLateOut(true);
      return { ok: false, why: res.reason };
    }
    /* A foreigner in the room under an Indian lead (D27-382): only the
       server knows, so its refusal opens the box. */
    if (res.needs === "next-destination") {
      setForeignCompanion(true);
      toast.error("Could not check out", res.reason);
      return { ok: false, why: res.reason };
    }
    /* Any other refusal is read INSIDE the dialog, which stays open
       with the leaving-early reason as typed (UXF-03, D27-400). */
    return { ok: false, reason: res.reason };
  };
  const mayLeave = mayCheckOut && !gone;
  const nextDestinationField = foreign && (
    <Field label="Next destination" required
      hint="Form III reports where a foreign guest goes next.">
      {({ id }) => (
        <Input id={id} value={nextDestination}
          onChange={(e) => setNextDestination(e.target.value)} />
      )}
    </Field>
  );

  return (
    <div className="space-y-5">
      {receiptPrinter.node}
      <BalanceHeader stay={stay} balance={billed} toCome={toCome} />

      {/* THE NEXT ACT, AT THE TOP (UXF-26): Settle while money is owed, Check
          out once it is not - full size, above the lines, never below the
          fold. The rarer acts sit under it, small. Rule 6: a blocked check-out
          stays in view, with its reason. */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {mayPay && (
            <SettleDialog
              payer={stay.guest}
              primary={due > 0 && stay.status !== "due-in"}
              size="md"
              balance={due}
              folios={folios}
              active={only}
              businessDate={businessDate}
              roundCash
              advance={stay.status === "due-in" && advance.data ? advance.data.advance?.owed ?? 0 : null}
              pay={(input, key) => settle(hotelId, stay.id, input, key)}
              onDone={refresh}
              onReceipt={(id) => void receiptPrinter.print(id)}
              {...(mayPrint ? { billPath: `/h/${hotelId}/stays/${stay.id}/bill` } : {})}
              {...(mayLeave && (stay.status === "in-house" || stay.status === "due-out") ? {
                thenCheckOut: {
                  hotelId, stayId: stay.id, fields: nextDestinationField,
                  ready: !foreign || Boolean(nextDestination.trim()),
                  run: async (earlyReason: string | undefined, taken: string) => {
                    let res: { ok: boolean; reason?: string; why?: string };
                    try {
                      res = await outFor(earlyReason);
                    } catch {
                      res = { ok: false, reason: "The check-out could not be sent. Press Check out again." };
                    }
                    if (!res.ok) {
                      const why = res.reason ?? res.why;
                      setNotOut(`${taken} received, but ${stay.guest} is not checked out${why ? `: ${why}` : "."}`);
                    }
                    return res;
                  },
                },
              } : {})}
            />
          )}
          {mayLeave && (
            <CheckOutButton
              allowed={(checkoutPermitted?.allowed ?? false)
                       && (!foreign || Boolean(nextDestination.trim()))}
              reason={checkoutPermitted?.reason}
              guest={stay.guest}
              room={stay.roomNumber}
              hotelId={hotelId}
              stayId={stay.id}
              onCheckOut={outFor}
            />
          )}
        </div>
        {mayLeave && nextDestinationField}
        {mayLeave && checkoutPermitted?.reason && (
          <p className="text-xs text-brand-red-700" data-checkout-reason>
            {checkoutPermitted.reason}
          </p>
        )}
        {mayLeave && notOut && (
          <p className="rounded-lg border border-brand-red-100 bg-brand-red-50 px-3 py-2.5 text-sm text-brand-red-700"
            role="alert" data-not-checked-out>
            {notOut}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {mayCharge && (
            <AddChargeDialog
              hotelId={hotelId}
              stay={stay}
              businessDate={businessDate}
              onDone={refresh}
            />
          )}
          {/* The rarer acts under one More (the owner, 2 December), as the
              Till's: the daily ones above stand out. */}
          {(mayPrint || mayCharge || mayEdit) && (
            <Menu label="More" align="start">
              {mayPrint && <MenuItem icon={Printer} onSelect={() => setMore("proforma")}>Proforma bill</MenuItem>}
              {mayCharge && <MenuItem icon={SplitIcon} onSelect={() => setMore("split")}>Split the bill</MenuItem>}
              {mayEdit && <MenuItem icon={Pencil} onSelect={() => setMore("rate")}>Change rate</MenuItem>}
              {/* Release 42, FIN-2: a discount at check-out, from the hotel's reasons. */}
              {mayCharge && stay.status !== "due-in" && !gone && (
                <MenuItem icon={Percent} onSelect={() => setMore("discount")}>Discount</MenuItem>
              )}
            </Menu>
          )}
        </div>
        {mayPrint && <InvoiceDialog hotelId={hotelId} stayId={stay.id}
          open={more === "proforma"} onOpenChange={shutMore} />}
        {mayCharge && <SplitBillDialog hotelId={hotelId} stayId={stay.id} onDone={refresh}
          open={more === "split"} onOpenChange={shutMore} />}
        {mayEdit && <ChangeRateDialog hotelId={hotelId} stay={stay} onDone={refreshAll}
          open={more === "rate"} onOpenChange={shutMore} />}
        {mayCharge && more === "discount" && <DiscountDialog hotelId={hotelId} stayId={stay.id} onDone={refresh}
          onClose={() => setMore(null)} />}
      </div>

      {/* BILL TO COMPANY (292): which way, said once above the bills. */}
      {stay.btc && (
        <p className="text-sm text-grey-600" data-btc-note>
          <span className="font-medium text-ink-900">Bill to company, {BTC_WORDS[stay.btc.type]}.</span>{" "}
          {stay.btc.type === "all"
            ? `Everything goes on ${stay.btc.company ?? "the company"}'s bill, settled with Bill to company.`
            : `The room and its GST${stay.btc.type === "room_travel" ? ", and a pickup or drop," : ""} go on `
              + `${stay.btc.company ?? "the company"}'s bill, settled with Bill to company; the rest is the guest's own bill.`}
        </p>
      )}
      <FolioStrip folios={folios} active={only} onPick={setOnly} />

      <LedgerList
        lines={lines}
        toCome={toCome}
        closing={closing(billed, toCome)}
        hotelId={hotelId}
        stayId={stay.id}
        folios={folios}
        mayChange={mayChange}
        mayEdit={mayEdit}
        mayAsk={mayCheckOut}
        stay={stay}
        onChanged={refresh}
      />

      {lateOut && (
        <LateCheckOutFlow
          hotelId={hotelId}
          stay={stay}
          checkOutTime={clock.data?.checkOutTime ?? "check-out time"}
          charge={clock.data?.lateCharge ?? null}
          nextDestination={nextDestination}
          open
          onOpenChange={(o) => { if (!o) setLateOut(false); }}
          onDone={(out) => (out ? checkedOut() : void refreshAll())}
        />
      )}

      {/* OVERPAID: the credit goes back before check-out (D27-315 B). */}
      {wasOverpaid && mayPrint && (
        <RefundStep hotelId={hotelId} stayId={stay.id} onDone={refreshAll} />
      )}

      {/* Once the guest has left, the tax invoice where Check out was (D27-341). */}
      {gone && mayPrint && (
        <div className="pt-4 border-t border-grey-200">
          <TaxInvoiceStep hotelId={hotelId} stayId={stay.id} mayIssue={mayCharge} auto={left} />
        </div>
      )}

    </div>
  );
}

/** The mark for a figure nobody has — the same one the stay table prints. */
const DASH_MARK = "-";

/** The bill's one closing figure and its word: the headline, and the last row
    under the sections (D27-200). */
function closing(balance: number | null, toCome: ToCome | null): { label: string; amount: number | null } {
  if (toCome) {
    const a = toCome.after;
    /* Everything to come paid already: "Paid in full" (the owner, 2 December). */
    return { label: a === null || a > 0 ? "Due" : a < 0 ? "Overpaid" : toCome.received > 0 ? "Paid in full" : "Settled", amount: a };
  }
  if (balance === null) return { label: "Balance", amount: null };
  return { label: balance > 0 ? "Outstanding" : balance < 0 ? "Overpaid" : "Settled", amount: balance };
}

function BalanceHeader({ stay, balance, toCome }: {
  stay: Stay; balance: number | null; toCome: ToCome | null;
}) {
  /* WHILE CHARGES ARE TO COME, THE HEADLINE IS WHAT IS DUE WITH THEM COUNTED
     (the owner's D27-199): the bill said "₹1,001 Overpaid" above a box saying
     ₹2,882.95 was due. The posted balance alone is not what the guest owes
     until the night audit has posted the night. */
  if (toCome) {
    const { after, received } = toCome;
    const { label } = closing(balance, toCome);
    return (
      <div className="flex items-baseline justify-between gap-4 flex-wrap" data-bill-headline>
        <div>
          <p className="text-sm font-medium text-grey-600">{label}</p>
          <p className={cn("text-2xl font-semibold tabular mt-0.5",
            after === null ? "text-grey-500" : after > 0 ? "text-danger" : after < 0 ? "text-info" : "text-success")}>
            {after === null ? DASH_MARK : moneyPrecise(Math.abs(after))}
          </p>
          {received > 0 && (
            /* Before arrival what was paid is the advance (the owner, 2 December):
               "Advance ₹x" over the balance due. */
            <p className="text-sm text-grey-600 tabular mt-0.5">
              {stay.status === "due-in" ? "Advance" : "Received"} {moneyPrecise(received)}
            </p>
          )}
        </div>
        <div className="text-right">
          <StatusPill tone="neutral" dot>Charges to come</StatusPill>
          <p className="text-2xs text-grey-500 tabular mt-1.5">
            Room {stay.roomNumber} · {stay.reference}
          </p>
        </div>
      </div>
    );
  }
  if (balance === null) {
    return (
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <div>
          <p className="text-sm font-medium text-grey-600">
            Balance
          </p>
          <p className="text-2xl font-semibold tabular mt-0.5 text-grey-500">{DASH_MARK}</p>
        </div>
        <div className="text-right">
          <StatusPill tone="neutral" dot>No bill yet</StatusPill>
          <p className="text-2xs text-grey-500 tabular mt-1.5">
            Room {stay.roomNumber} · {stay.reference}
          </p>
        </div>
      </div>
    );
  }
  const tone = balance > 0 ? "danger" : balance < 0 ? "info" : "success";
  const label = balance > 0 ? "Outstanding" : balance < 0 ? "Overpaid" : "Settled";
  return (
    <div className="flex items-baseline justify-between gap-4 flex-wrap">
      <div>
        <p className="text-sm font-medium text-grey-600">
          Balance
        </p>
        <p
          className={cn(
            "text-2xl font-semibold tabular mt-0.5",
            balance > 0 ? "text-danger" : balance < 0 ? "text-info" : "text-success",
          )}
        >
          {money(Math.abs(balance))}
        </p>
      </div>
      <div className="text-right">
        <StatusPill tone={tone} dot>{label}</StatusPill>
        <p className="text-2xs text-grey-500 tabular mt-1.5">
          Room {stay.roomNumber} · {stay.reference}
        </p>
      </div>
    </div>
  );
}

/* CHARGES TO COME (D27-187): the nights the night audit has not posted yet,
   at the agreed rate with GST by the slab, a night rounded as the audit rounds
   it. Shown, never posted, and the balance due once they are, the advance
   counted, so the desk sees what is owed from check-in. HOW MANY NIGHTS is the
   server's answer, by the audit's own rule (`nightsToCome` on the bill, the
   review of 1 October): this counted the room lines on the stay's own bills,
   so a room billed to its group showed every night as to come, and a reversed
   night too (FIN-24). A rate with no GST rule gives a dash, and then no
   balance (no default price). Worked out once, for the headline and the box
   under the lines (D27-199). */
export interface ToCome {
  nights: number;
  /** One price for every night; null when the nights have their own prices (313). */
  rate: number | null;
  pct: number | null | undefined;
  /** Rupees. `tax` and `after` are null where no GST rule covers a night. */
  charges: number; tax: number | null; after: number | null;
  /** What has been received on this bill, reversals taken off. */
  received: number;
}

/* EACH NIGHT AT ITS OWN PRICE (313; release 42, FIN): the server's nights to
   come, each with its kept price and its GST as the audit will post it. This
   multiplied one rate (the stay's arrival price) by the count, so a stay whose
   Saturday costs more showed too little Due. */
function useChargesToCome(
  stay: Stay, lines: BillLine[], balance: number | null,
  toCome: { rate: number | null; pct: number | null; tax: number | null }[],
): ToCome | null {
  /* A night with no price (brought in from an old system with none, D27-383
     item 7) shows nothing to come, never ₹0. */
  const shown = toCome.length > 0 && toCome.every((n) => n.rate !== null && n.rate > 0) && !stay.isComplimentary
    && ["due-in", "in-house", "due-out"].includes(stay.status);
  if (!shown) return null;

  const paise = (n: number) => Math.round(n * 100);
  const charges = toCome.reduce((t, n) => t + paise(n.rate!), 0);
  const tax = toCome.some((n) => n.tax === null) ? null : toCome.reduce((t, n) => t + paise(n.tax!), 0);
  const one = (xs: (number | null)[]) => (xs.every((x) => x === xs[0]) ? xs[0] ?? null : null);
  return {
    nights: toCome.length,
    rate: one(toCome.map((n) => n.rate)),
    pct: one(toCome.map((n) => n.pct)),
    charges: charges / 100,
    tax: tax === null ? null : tax / 100,
    after: tax === null ? null : (paise(balance ?? 0) + charges + tax) / 100,
    /* Net of refunds (D27-315 B): a refund is money out, with the payments. */
    received: (-lines.filter((l) => l.category === "payment" || l.category === "refund")
      .reduce((n, l) => n + paise(l.amount), 0) / 100) || 0,
  };
}

/** What a stay owes with its charges to come counted, or null when none are
    to come (D27-199). THE ONE FIGURE: the Bill tab's headline, its box and the
    stay panel's foot all read this, from the Bill tab's own two reads (one
    cache), so they cannot disagree. */
export function useStayDue(hotelId: string, stay: Stay): ToCome | null {
  const postings = useQuery({
    queryKey: ["folio-postings", hotelId, stay.id],
    queryFn: () => getFolioPostings(hotelId, stay.id),
  });
  const balance = useQuery({
    queryKey: ["folio-balance", hotelId, stay.id],
    queryFn: () => getFolioBalance(hotelId, stay.id),
  });
  const bill = useQuery({
    queryKey: ["stay-bill", hotelId, stay.id],
    queryFn: () => getStayBill(hotelId, stay.id),
  });
  return useChargesToCome(stay, postings.data ?? [], balance.data ?? null, bill.data?.toCome ?? []);
}

function ChargesToCome({ toCome }: { toCome: ToCome | null }) {
  if (!toCome) return null;
  const { nights, rate, pct, charges, tax, after } = toCome;

  return (
    <section className="rounded-lg border border-dashed border-grey-300 p-3 space-y-1.5" data-charges-to-come>
      <p className="text-sm font-medium text-ink-900">
        Charges to come <span className="font-normal text-grey-500">· not posted yet</span>
      </p>
      <div className="flex justify-between gap-4 text-sm text-grey-700">
        <span>{nights} {nights === 1 ? "night" : "nights"}
          {rate === null ? ", each at its own price" : ` × ${moneyPrecise(rate)}`}</span>
        <span className="tabular">{moneyPrecise(charges)}</span>
      </div>
      <div className="flex justify-between gap-4 text-sm text-grey-700">
        <span>GST{pct == null ? "" : ` ${pct}%`}</span>
        <span className="tabular">{tax === null ? DASH_MARK : moneyPrecise(tax)}</span>
      </div>
      <div className="flex justify-between gap-4 pt-1.5 border-t border-grey-200 text-base font-semibold text-ink-900">
        <span>Due once they are posted</span>
        <span className="tabular">{after === null ? DASH_MARK : moneyPrecise(after)}</span>
      </div>
      <p className="text-xs text-grey-500">
        The first night is posted at check-in, each later night by the night audit. The advance and anything paid are counted.
      </p>
    </section>
  );
}

/* THE BILL IN SECTIONS (the owner's D27-200): Room with GST, Restaurant with
   GST, Bar with VAT, then other charges - each with its lines, its subtotal
   and its tax - then the total, the payments received and what is due. The
   ledger is still append-only and every line is still here: a reversed line
   stays struck through with its reversal right under it, in its section.
   Where a line sits and what a section comes to is finance's one rule
   (sections.ts), the printed bill's too. A line shows its amount before tax,
   so a section's lines add up to its subtotal; the running balance under
   each line went, the subtotals, the total and the closing row replace it. */
function LedgerList({
  lines, toCome, closing: close, hotelId, stayId, folios, mayChange, mayEdit, mayAsk, stay, onChanged,
}: {
  lines: BillLine[];
  toCome: ToCome | null;
  closing: { label: string; amount: number | null };
  hotelId: string;
  stayId: string;
  folios: StayFolio[];
  mayChange: boolean;
  mayEdit: boolean;
  /** Changes a booking, so may ask the GM to change how it was paid (D27-397). */
  mayAsk: boolean;
  stay: Stay;
  onChanged: () => void;
}) {
  if (lines.length === 0 && !toCome) {
    return (
      <p className="text-sm text-grey-500 py-6 text-center">
        Nothing posted to this folio yet.
      </p>
    );
  }

  /* A reversal is listed right under the line it reverses. It is in the same
     section by itself: the database gives a reversal its line's tax scheme
     (125's trigger), and the reversal copies the category. */
  const ids = new Set(lines.map((l) => l.id));
  const ordered = [
    ...lines.filter((l) => !l.reversalOf)
      .flatMap((l) => [l, ...lines.filter((r) => r.reversalOf === l.id)]),
    ...lines.filter((r) => r.reversalOf && !ids.has(r.reversalOf)),
  ];
  /* A REFUND IS MONEY OUT (D27-315 B): listed with the payments, never a
     charge; its line is positive, so it takes the credit back to ₹0. */
  const isMoney = (l: BillLine) => l.category === "payment" || l.category === "refund";
  const payments = ordered.filter(isMoney);
  const sections = billSections(ordered.filter((l) => !isMoney(l)), toCome ? ["room"] : []);
  /* `|| 0`: a payment and its reversal come to minus zero, which prints "-₹0.00". */
  const total = (c: string) =>
    payments.filter((l) => l.category === c).reduce((n, l) => n + Math.round(l.amount * 100), 0) / 100;
  const received = -total("payment") || 0;
  const refunded = total("refund") || 0;
  /* ONE PAYMENT, SEVERAL WAYS (2 December): each line says the payment it
     was part of. A line reversed (its way changed) is not counted twice. */
  const together = new Map<string, number>();
  for (const l of lines) {
    if (l.receiptId && !l.reversed) together.set(l.receiptId, (together.get(l.receiptId) ?? 0) - Math.round(l.amount * 100));
  }

  const row = (p: BillLine) => {
    const isReversal = p.kind === "reversal";
    return (
      <li
        key={p.id}
        className={cn(
          "flex items-start gap-3 px-3 py-2.5",
          p.reversed && "opacity-55",
        )}
      >
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-base",
              isReversal ? "text-brand-rose font-medium" : "text-ink-900",
              p.reversed && "line-through",
            )}
          >
            {p.description}
          </p>
          <p className="text-2xs text-grey-500 tabular mt-0.5">
            {dateShort(p.businessDate)} · {p.category}
            {p.method ? ` · ${p.method}` : ""} · {p.user ?? "-"}
            {p.receiptId && together.has(p.receiptId)
              && ` · part of one payment of ${moneyPrecise(together.get(p.receiptId)! / 100)}`}
            {/* Its advance receipt, printed again from here (release 42, FIN-1). */}
            {p.advanceReceipt && !isReversal && (
              <>
                {" · "}
                <a href={`/h/${hotelId}/stays/${stayId}/receipts/${p.id}`} target="_blank" rel="noopener"
                  className="font-medium text-brand-orange hover:underline" data-advance-receipt-link>
                  Receipt {p.advanceReceipt}
                </a>
              </>
            )}
          </p>
        </div>

        <p
          className={cn(
            "text-base tabular font-medium text-right shrink-0",
            isReversal ? "text-brand-rose"
              : p.amount < 0 ? "text-success" : "text-ink-900",
            p.reversed && "line-through",
          )}
        >
          {p.amount < 0 ? "−" : ""}{moneyPrecise(Math.abs(p.amount))}
        </p>

        {mayEdit && (
          <EditButton hotelId={hotelId} stayId={stayId} posting={p} onDone={onChanged} />
        )}
        {(mayEdit || mayAsk) && (
          <MethodButton hotelId={hotelId} stay={stay} posting={p} ask={!mayEdit} onDone={onChanged} />
        )}
        {mayEdit && (
          <ToCompanyButton hotelId={hotelId} stay={stay} posting={p}
            folio={folios.find((f) => f.id === p.folioId)} onDone={onChanged} />
        )}
        {mayChange && (
          <>
            <TransferButton
              hotelId={hotelId}
              posting={p}
              folios={folios}
              onDone={onChanged}
            />
            <ReverseButton
              hotelId={hotelId}
              stayId={stayId}
              posting={p}
              onDone={onChanged}
            />
          </>
        )}
      </li>
    );
  };
  const heading = (title: string) => (
    <div className="bg-grey-50 border-b border-grey-200 px-3 py-2">
      <p className="text-xs font-semibold text-grey-600">{title}</p>
    </div>
  );
  const sum = (label: string, amount: string, strong = false) => (
    <div key={label} className={cn("flex justify-between gap-4",
      strong ? "text-base font-semibold text-ink-900" : "text-sm text-grey-700")}>
      <dt>{label}</dt>
      <dd className="tabular">{amount}</dd>
    </div>
  );

  return (
    <div className="space-y-3">
      {sections.map((s) => (
        <section key={s.key} className="border border-grey-200 rounded-lg overflow-hidden" data-bill-section={s.key}>
          {heading(s.title)}
          {s.lines.length > 0 && <ul className="divide-y divide-grey-100">{s.lines.map(row)}</ul>}
          {s.key === "room" && toCome && (
            <div className="p-3 border-t border-grey-100"><ChargesToCome toCome={toCome} /></div>
          )}
          {/* Room with only charges to come has nothing posted to add up. */}
          {s.lines.length > 0 && (
            <dl className="border-t border-grey-200 px-3 py-2 space-y-1">
              {sum("Subtotal", moneyPrecise(s.subtotal))}
              {s.taxes.map((t) => sum(t.label, moneyPrecise(t.amount)))}
            </dl>
          )}
        </section>
      ))}

      {sections.length > 0 && (
        <dl className="px-3" data-bill-total>
          {sum("Total charges", moneyPrecise(sectionsTotal(sections)), true)}
        </dl>
      )}

      {payments.length > 0 && (
        <section className="border border-grey-200 rounded-lg overflow-hidden" data-bill-section="payments">
          {heading(refunded ? "Payments and refunds" : "Payments received")}
          <ul className="divide-y divide-grey-100">{payments.map(row)}</ul>
          <dl className="border-t border-grey-200 px-3 py-2 space-y-1">
            {sum("Received", moneyPrecise(received))}
            {refunded !== 0 && sum("Refunded", moneyPrecise(refunded))}
          </dl>
        </section>
      )}

      <dl className="px-3" data-bill-closing>
        {sum(close.label, close.amount === null ? DASH_MARK : moneyPrecise(Math.abs(close.amount)), true)}
      </dl>
    </div>
  );
}

/* EDIT A CHARGE (the owner's D27-157, D27-162): its price, its words or both,
   with a reason, in one step - the server reverses the old line with the
   reason and posts the corrected one, so the bill keeps both. Off, with the
   reason, where the server would refuse: a closed day (Closed days corrects
   it), a tax invoice on the bill (a credit note does). A payment, a reversal
   or a line already reversed has nothing to edit, so no pencil. A room
   night's words count its nights, so only its price changes. */
function EditButton({
  hotelId, stayId, posting, onDone,
}: {
  hotelId: string; stayId: string; posting: BillLine; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState(posting.description);
  const [price, setPrice] = useState(String(posting.amount));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (posting.kind !== "charge" || posting.reversed || !(posting.amount > 0)
      || ["discount", "refund", "tax"].includes(posting.category)) return null;

  const room = posting.category === "room";
  const why = posting.dayClosed ? "This day is closed - correct it on Closed days."
    : posting.invoice ? `This bill has tax invoice ${posting.invoice}. Only a credit note corrects it now.`
    : null;
  const value = Number(price);
  const changed = words.trim() !== posting.description || value !== posting.amount;

  const save = async () => {
    setBusy(true);
    const res = await editCharge(hotelId, stayId, posting.id,
      { description: words.trim(), amount: value, reason: reason.trim() });
    setBusy(false);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success("Charge corrected", "The old line is reversed with the reason, and the corrected one posted.");
    setOpen(false); setReason("");
    onDone();
  };

  const button = (
    <button
      type="button"
      disabled={!!why}
      onClick={() => setOpen(true)}
      aria-label={`Edit ${posting.description}`}
      className={cn(
        "shrink-0 grid place-items-center size-9 pointer-coarse:size-11 rounded-full transition-colors duration-150",
        why ? "text-grey-300 cursor-not-allowed" : "text-grey-500 hover:text-ink-900 hover:bg-grey-50",
      )}
    >
      <Pencil className="size-4" />
    </button>
  );

  return (
    <>
      {why ? <Tooltip content={why}>{button}</Tooltip> : button}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Edit this charge"
          description={`${posting.description} · ${moneyPrecise(posting.amount + posting.tax)}`}
          size="sm"
          footer={
            <div className="flex gap-2 w-full justify-end">
              <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
              <Button variant="primary" loading={busy}
                disabled={!reason.trim() || !(value > 0) || !words.trim() || !changed}
                onClick={() => void save()}>
                Correct the charge
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <Field label="Words" {...(room ? { hint: "A room night's words count its nights, so only its price changes." } : {})}>
              {(f) => (
                <Input {...fieldProps(f)} value={words} disabled={room}
                  onChange={(e) => setWords(e.target.value)} />
              )}
            </Field>
            <Field label="Price before tax"
              hint={room ? "The tax follows the room's slab on the price a night." : "The tax stays at the rate it was charged."}>
              {(f) => (
                <Input {...fieldProps(f)} numeric inputMode="decimal" value={price}
                  onChange={(e) => setPrice(e.target.value)} />
              )}
            </Field>
            <Field label="Why" required hint="Kept on the reversed line. The guest's bill never shows it.">
              {(f) => (
                <Textarea {...fieldProps(f)} rows={2} value={reason}
                  onChange={(e) => setReason(e.target.value)} />
              )}
            </Field>
            {/* The hotel's ready reasons (D27-260). */}
            <ReadyReasons kind="reason_correction" onPick={setReason} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* HOW IT WAS PAID (the owner's D27-397): cash typed instead of UPI is the
   common mistake. The owner, an Admin or the GM change it, with a reason: the
   payment reversed and the same amount taken the same day the new way. The
   front desk asks the GM. Off, with the reason, on a closed day. Only money
   taken: not a reversal, not one reversed, not a transfer to the city ledger. */
function MethodButton({
  hotelId, stay, posting, ask, onDone,
}: {
  hotelId: string; stay: Stay; posting: BillLine; ask: boolean; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState("");
  const [reason, setReason] = useState("");
  /* Which card machine took it (330), when it was really paid by card. */
  const [machine, setMachine] = useState("");
  const [busy, setBusy] = useState(false);
  const ways = (useCurrentHotel()?.deskRules?.paymentMethods ?? [])
    .filter((w) => w.kind !== "city_ledger").map((w) => w.label);
  if (posting.category !== "payment" || posting.reversalOf || posting.reversed || !(posting.amount < 0)
      || posting.description.startsWith("Transferred to city ledger")) return null;

  const why = posting.dayClosed ? "This day is closed by the Night audit. Its payments are not changed." : null;
  const save = async () => {
    setBusy(true);
    const res = await changePaymentMethod(hotelId, stay.id, posting.id,
      { method, reason: reason.trim(), ...cardMachinePayload(machine) });
    setBusy(false);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success("Changed", "The payment is reversed with the reason and taken again the new way, the same day.");
    setOpen(false); setMethod(""); setReason(""); setMachine("");
    onDone();
  };
  const label = ask ? "Ask the GM to change how it was paid" : "Change how it was paid";
  const button = (
    <button
      type="button"
      disabled={!!why}
      onClick={() => setOpen(true)}
      aria-label={`${label}: ${posting.description}`}
      className={cn(
        "shrink-0 grid place-items-center size-9 pointer-coarse:size-11 rounded-full transition-colors duration-150",
        why ? "text-grey-300 cursor-not-allowed" : "text-grey-500 hover:text-ink-900 hover:bg-grey-50",
      )}
    >
      <Wallet className="size-4" />
    </button>
  );

  return (
    <>
      <Tooltip content={why ?? label}>{button}</Tooltip>
      {ask ? (
        open && (
          <AskGmDialog hotelId={hotelId} stay={stay} kind="payment_method" postingId={posting.id}
            methods={ways} open onOpenChange={setOpen} />
        )
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            title="Change how it was paid"
            description={`${posting.description} · ${moneyPrecise(Math.abs(posting.amount))}`}
            size="sm"
            footer={
              <div className="flex gap-2 w-full justify-end">
                <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
                <Button variant="primary" loading={busy} disabled={!method || !reason.trim()}
                  onClick={() => void save()}>
                  Change it
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              <p className="text-sm text-grey-700 leading-relaxed">
                The payment is reversed and the same amount is taken again, the same day, the new way.
                Never a refund and never another amount. Cash in a drawer already counted is not changed.
              </p>
              <Field label="How it was really paid" required>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">Choose</option>
                    {ways.map((w) => <option key={w} value={w}>{w}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <CardMachineField hotelId={hotelId} methods={[method]} value={machine} onChange={setMachine} />
              <Field label="Why" required hint="Kept on the reversed line. The guest's bill never shows it.">
                {(f) => (
                  <Textarea {...fieldProps(f)} rows={2} value={reason}
                    onChange={(e) => setReason(e.target.value)} placeholder="Typed Cash, paid by UPI" />
                )}
              </Field>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/* BILL IT TO THE COMPANY INSTEAD (the owner, 10 December): a closed company
   bill whose payment was typed as cash (or another way) when it was really
   billed to the company. The owner, an Admin or the GM, with a reason. The
   payment is taken back and the same amount sent to the company today; the
   payment, its day and the tax invoice stay as they are (finance/btc.ts).
   Only on a closed bill with a company, on money taken - and not once it was
   moved (release 44 FIN2: the bill lines say `moved`). */
function ToCompanyButton({
  hotelId, stay, posting, folio, onDone,
}: {
  hotelId: string; stay: Stay; posting: BillLine; folio: StayFolio | undefined; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const company = folio?.company ?? stay.btc?.company ?? null;
  if (folio?.status !== "closed" || !company || posting.category !== "payment" || posting.reversalOf
      || posting.reversed || posting.moved || !(posting.amount < 0) || posting.description.startsWith("Transferred to city ledger")) return null;

  const paid = Math.abs(posting.amount);
  const save = async () => {
    setBusy(true);
    const res = await moveToCompany(hotelId, stay.id, posting.id, paid, reason.trim());
    setBusy(false);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success("Billed to the company", `${moneyPrecise(paid)} is now an open bill of ${company}'s on BTC bills.`);
    setOpen(false); setReason("");
    onDone();
  };
  const label = "Bill it to the company instead";
  return (
    <>
      <Tooltip content={label}>
        <button type="button" onClick={() => setOpen(true)} aria-label={`${label}: ${posting.description}`}
          className="shrink-0 grid place-items-center size-9 pointer-coarse:size-11 rounded-full transition-colors duration-150 text-grey-500 hover:text-ink-900 hover:bg-grey-50">
          <Building2 className="size-4" />
        </button>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={label}
          description={`${posting.description} · ${moneyPrecise(paid)} · ${dateShort(posting.businessDate)}`}
          size="sm"
          footer={
            <div className="flex gap-2 w-full justify-end">
              <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
              <Button variant="primary" loading={busy} disabled={!reason.trim()} onClick={() => void save()}>
                Bill {company}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-grey-700 leading-relaxed">
              Today this payment is taken back and the same {moneyPrecise(paid)} is sent to {company} as an
              open bill, on BTC bills. The payment and its day stay as they were; the bill stays at ₹0 and closed,
              and its tax invoice is not changed.
            </p>
            <Field label="Why" required hint="Kept on the line taken back.">
              {(f) => (
                <Textarea {...fieldProps(f)} rows={2} value={reason}
                  onChange={(e) => setReason(e.target.value)} placeholder="Billed to the company, typed as cash" />
              )}
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* CHANGE THE RATE (the owner's D27-157, D27-162): a new rate a night, with a
   reason. Every night already charged is corrected to it - a closed day's
   through Closed days, where it shows with its old and new figures - and
   the night audit charges the nights to come at it. All or nothing: if one
   night cannot be corrected, the server says which and nothing changes.
   Opened from the Bill tab's More, and from the booking panel's menu before
   check-in too (D27-187): the agreed rate changes, and with nothing charged
   yet nothing is posted. */
export function ChangeRateDialog({
  hotelId, stay, open, onOpenChange: setOpen, onDone,
}: {
  hotelId: string; stay: Stay; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void;
}) {
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const value = Number(rate);
  /* "Includes GST" (D27-199), as on the booking page: the typed figure is
     all-in and the server splits it - shown here before it is kept. */
  const [inclusive, setInclusive] = useState(false);
  const split = useQuery({
    queryKey: ["before-gst", hotelId, value],
    queryFn: () => getRateBeforeGst(hotelId, value),
    enabled: open && inclusive && value > 0,
  });
  const s = inclusive && value > 0 ? split.data : undefined;
  const refused = s && !s.ok ? s.reason : null;
  const kept = s?.ok ? s.pre : value;

  const save = async () => {
    setBusy(true);
    const res = await changeRate(hotelId, stay.id,
      { rate: value, reason: reason.trim(), ...(inclusive ? { includesGst: true } : {}) });
    setBusy(false);
    if (!res.ok) return toast.error("Rate not changed", res.reason);
    const n = res.data?.corrected ?? 0;
    const said = inclusive ? `${moneyPrecise(kept)} a night before GST` : `${money(value)} a night`;
    toast.success("Rate changed", n === 0
      ? `${said}, for every night not yet charged.`
      : `${said}; ${n} charged ${n === 1 ? "line" : "lines"} corrected.`);
    setOpen(false); setRate(""); setReason(""); setInclusive(false);
    onDone?.();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        title="Change the rate"
        description={`${stay.guest} · now ${stay.isComplimentary ? "complimentary" : stay.offeredTariff === null ? "no rate yet" : `${money(stay.offeredTariff)} a night`}`}
        size="sm"
        footer={
          <div className="flex gap-2 w-full justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
            <Button variant="primary" loading={busy}
              disabled={!(value > 0) || !reason.trim() || refused !== null || (inclusive && !s)}
              onClick={() => void save()}>
              Change the rate
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div data-rate-inclusive>
            <Field label="New rate a night" required
              hint={inclusive ? "With GST. It is split by the room's GST slab before it is kept."
                : "Before tax. The room's GST slab follows it."}>
              {(f) => (
                <Input {...fieldProps(f)} numeric inputMode="decimal" value={rate}
                  onChange={(e) => setRate(e.target.value)} />
              )}
            </Field>
            <Checkbox checked={inclusive} onCheckedChange={setInclusive} label="Includes GST" className="mt-2" />
            {s?.ok && (
              <p className="mt-1.5 text-sm text-grey-600" data-rate-split>
                {s.total < value
                  ? `${moneyPrecise(value)} can't split exactly: the bill will say ${moneyPrecise(s.total)} a night.`
                  : `${moneyPrecise(s.pre)} a night + ${moneyPrecise(s.total - s.pre)} GST (${s.rate}%).`}
              </p>
            )}
            {refused && <p className="mt-1.5 text-sm text-warning-dark" data-rate-split>{refused}</p>}
          </div>
          <p className="text-sm text-grey-700 leading-relaxed">
            Nights already charged are corrected to it, with this reason - a closed
            day's on Closed days. Nights still to come are charged at it.
          </p>
          <Field label="Why" required hint="Kept with every night it corrects.">
            {(f) => (
              <Textarea {...fieldProps(f)} rows={2} value={reason}
                onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
          {/* The hotel's ready reasons (D27-260). */}
          <ReadyReasons kind="reason_correction" onPick={setReason} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReverseButton({
  hotelId, stayId, posting, onDone,
}: {
  hotelId: string;
  stayId: string;
  posting: Posting;
  onDone: () => void;
}) {
  const permitted = useQuery({
    queryKey: ["reverse-allowed", hotelId, stayId, posting.id, posting.reversed],
    queryFn: () => reverseChargeAllowed(hotelId, stayId, posting.id),
  });
  /* D27-125: a payment is reversed by the owner, an administrator, the GM or
     the accountant - `approve` on an invoice, the server's own question. */
  const role = useRole();
  /* A refund is taken back by the same four who give one (D27-315 B). */
  const payment = posting.kind === "payment" || posting.category === "refund";
  const managerOnly = payment && !can(role, "approve", "invoice")
    ? `Reversing a ${posting.category === "refund" ? "refund" : "payment"} is for the owner, an administrator, the general manager or the accountant.`
    : null;
  const allowed = (permitted.data?.allowed ?? false) && !managerOnly;
  const why = managerOnly ?? permitted.data?.reason;

  /* D27-117: "Are you sure?", with a required reason (QA FI-5). It went at
     once on one click. */
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const reverse = async () => {
    setBusy(true);
    const res = await reverseCharge(hotelId, stayId, posting.id, reason.trim());
    setBusy(false);
    if (res.ok) {
      toast.success("Posting reversed", "The reversal is its own line - nothing was edited.");
      setOpen(false); setReason("");
      onDone();
    } else {
      toast.error("Could not reverse", res.reason);
    }
  };

  const button = (
    <button
      type="button"
      disabled={!allowed}
      onClick={() => setOpen(true)}
      aria-label={`Reverse ${posting.description}`}
      className={cn(
        "shrink-0 grid place-items-center size-9 pointer-coarse:size-11 rounded-full transition-colors duration-150",
        allowed
          ? "text-grey-500 hover:text-brand-rose hover:bg-brand-rose-50"
          : "text-grey-300 cursor-not-allowed",
      )}
    >
      <Undo2 className="size-4" />
    </button>
  );

  /* Disabled WITH a reason, never hidden. */
  return (
    <>
      {why ? <Tooltip content={why}>{button}</Tooltip> : button}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={payment ? "Reverse this payment?" : "Reverse this charge?"}
          description={`${posting.description} · ${moneyPrecise(Math.abs(posting.amount + posting.tax))}`}
          size="sm"
          footer={
            <div className="flex gap-2 w-full justify-end">
              <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
              <Button variant="danger" loading={busy} disabled={!reason.trim()}
                onClick={() => void reverse()}>
                Reverse
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-grey-700 leading-relaxed">
              {payment
                ? "The receipt stays on the bill, struck through, and the money is owed again."
                : "The charge stays on the bill, struck through, and comes off the balance."}
              {" "}Nothing is deleted - the reversal is its own line.
            </p>
            <Field label="Why" required hint="Kept on the reversal's line. The guest's bill never shows it.">
              {(f) => (
                <Textarea {...fieldProps(f)} rows={2} value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Posted to the wrong room" />
              )}
            </Field>
            {/* The hotel's ready reasons (D27-260). */}
            <ReadyReasons kind="reason_correction" onPick={setReason} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* An extra charge's bill column (065) as Add charge names it. */
const FROM_LIST: Record<string, ChargeCategory> = {
  food: "Food", beverage: "Beverages", laundry: "Laundry", room: "Room posting",
  misc: "Miscellaneous", spa: "Miscellaneous", minibar: "Miscellaneous", telephone: "Miscellaneous",
};

function AddChargeDialog({
  hotelId, stay, businessDate, onDone,
}: {
  hotelId: string;
  stay: Stay;
  businessDate: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  /* NO CATEGORY UNTIL ONE IS CHOSEN (D27-400 wave 2, from UXF-25): it opened
     on Food, so a laundry charge left as it opened was billed as food. A
     pick from the hotel's list fills it. */
  const [category, setCategory] = useState<ChargeCategory | "">("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [taxable, setTaxable] = useState(true);
  /* The list's row it was picked from (292): a pickup or drop is travel on a
     Bill-to-company stay's Room + taxes + travel. */
  const [picked, setPicked] = useState("");
  /* ONE PRESS, ONE CHARGE (28 September): the button waits while it is
     sent, and a repeat carries the same key until one has landed. */
  const [saving, setSaving] = useState(false);
  const [pressKey, setPressKey] = useState(() => crypto.randomUUID());
  /* OVER THE COMPANY'S CREDIT LIMIT (D27-275): the server's sentence; the
     owner, an administrator or the GM may post it with a reason. */
  const [overLimit, setOverLimit] = useState<string | null>(null);
  const [allowReason, setAllowReason] = useState("");
  const mayAllow = (["owner", "admin", "gm"] as string[]).includes(useRole());

  const value = parseAmount(amount) ?? 0;

  /* THE HOTEL'S EXTRA CHARGES (the owner's D27-259 Q3): a pick fills the
     words, the price and the column; each can still be changed. */
  const listed = useQuery({
    queryKey: ["charge-list", hotelId], queryFn: () => getChargeList(hotelId), enabled: open,
  }).data?.inclusions.filter((i) => i.rate !== null) ?? [];

  /* THE RATE THIS CHARGE WILL REALLY CARRY, from the server's one slab rule.
     Everything the desk posts follows the room's GST (postings.ts), and a
     room's rate turns on the amount - so this asks for this amount. It
     printed "CGST 2.5% + SGST 2.5%" whatever the property had set, and
     whatever the charge came to (22 September). Nobody has set one: a dash,
     and the post is refused with the reason. */
  const rateQuery = useQuery({
    queryKey: ["tax-rate", hotelId, "room", value],
    queryFn: () => getTaxRate(hotelId, "room", value),
    enabled: open && taxable && !!hotelId,
    placeholderData: keepPreviousData,
  });
  /* The previous amount's rate is not this amount's (QA FI-11): ₹8,000 then
     ₹150 pasted kept 18% on screen while 5% was stored. While it asks,
     "…", and Post waits. */
  const rate = rateQuery.data && !rateQuery.isPlaceholderData ? rateQuery.data.rate : undefined;
  const rateText = rateQuery.isError ? "not loaded"
    : rate === undefined ? "…"
    : rate === null ? "-" : `${rate}%`;
  const tax = !taxable ? 0 : typeof rate === "number" ? Math.round(value * rate) / 100 : null;
  /* CGST takes the half, SGST the rest - the bill's own split (app.stay_bill). */
  const cgst = tax === null ? null : Math.round((tax / 2) * 100) / 100;
  const half = typeof rate === "number" ? `${Math.round((rate / 2) * 100) / 100}%` : rateText;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <Plus className="size-4" />
          Add charge
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Post a charge"
        description={`Room ${stay.roomNumber} · ${stay.guest}`}
      >
        <div className="space-y-4">
          {listed.length > 0 && (
            <Field label="From the hotel's list">
              {({ id }) => (
                <NativeSelect id={id} value=""
                  onChange={(e) => {
                    const pick = listed.find((i) => i.id === e.target.value);
                    if (!pick) return;
                    setPicked(pick.id);
                    setDescription(pick.name);
                    setAmount(String(pick.rate));
                    setCategory(FROM_LIST[pick.category] ?? "Miscellaneous");
                  }}>
                  <option value="">Choose, or type below</option>
                  {listed.map((i) => <option key={i.id} value={i.id}>{i.name} · {i.rate === null ? DASH_MARK : money(i.rate)}</option>)}
                </NativeSelect>
              )}
            </Field>
          )}
          <Field label="Category">
            {({ id }) => (
              <NativeSelect
                id={id}
                value={category}
                onChange={(e) => setCategory(e.target.value as ChargeCategory | "")}
              >
                <option value="">-</option>
                {CHARGE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </NativeSelect>
            )}
          </Field>

          <Field label="Description">
            {({ id }) => (
              <Input
                id={id}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Two coffees, room service"
              />
            )}
          </Field>

          <Field label="Amount" hint="Before tax" error={amountError(amount)}>
            {(f) => (
              <Input
                {...fieldProps(f)}
                numeric
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="-"
              />
            )}
          </Field>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={taxable}
              onChange={(e) => setTaxable(e.target.checked)}
              className="size-4 rounded-xs accent-brand-orange"
            />
            <span className="text-base text-ink-900" data-charge-rate>
              Taxable - GST {rateText}
            </span>
          </label>

          {value > 0 && (
            <div className="rounded-lg bg-grey-50 border border-grey-200 p-3 space-y-1">
              <Row label="Charge" value={money(value)} />
              {taxable && (
                <>
                  <Row label={`CGST ${half}`}
                       value={cgst === null || tax === null ? "-" : money(cgst)} muted />
                  <Row label={`SGST ${half}`}
                       value={cgst === null || tax === null ? "-" : money(tax - cgst)} muted />
                </>
              )}
              <div className="pt-1 border-t border-grey-200">
                <Row label="Total" value={tax === null ? "-" : money(value + tax)} bold />
              </div>
            </div>
          )}

          {overLimit && (
            <div className="rounded-lg border border-grey-200 bg-grey-50 p-3 space-y-2" data-over-limit>
              <p className="text-base text-ink-900">{overLimit}</p>
              {mayAllow ? (
                /* A visible label (UXF-33): it is an audit field. */
                <Field label="Why it is allowed">
                  {(f) => <Input {...fieldProps(f)} value={allowReason} onChange={(e) => setAllowReason(e.target.value)} />}
                </Field>
              ) : (
                <p className="text-sm text-grey-600">
                  The owner, an administrator or the general manager can allow it.
                </p>
              )}
            </div>
          )}

          {/* A greyed button says why (UXF-25). */}
          {(!category || !description.trim() || !(value > 0)) && (
            <p className="text-sm text-grey-600 text-right" data-why-greyed>
              {!category ? "Choose the category." : !description.trim() ? "Type what the charge is for." : "Type the amount."}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary"
              /* More than zero (QA FI-4, FI-20). */
              disabled={!category || !description.trim() || !(value > 0)}
              loading={saving}
              onClick={async () => {
                if (!category) return;
                setSaving(true);
                try {
                  const res = await postCharge(hotelId, stay.id, {
                    category, description, amount: value, taxable, businessDate,
                    ...(picked ? { inclusionId: picked } : {}),
                    ...(overLimit && allowReason.trim() ? { overLimitReason: allowReason.trim() } : {}),
                  }, pressKey);
                  if (res.ok) {
                    setPressKey(crypto.randomUUID());
                    /* What was STORED, not the preview (FI-11). */
                    toast.success("Charge posted", `${res.data
                      ? money(res.data.amount + res.data.tax) : money(value + (tax ?? 0))} on room ${stay.roomNumber}`);
                    setCategory(""); setDescription(""); setAmount(""); setOverLimit(null); setAllowReason(""); setPicked("");
                    setOpen(false);
                    onDone();
                  } else if (res.needs === "credit-limit") {
                    setOverLimit(res.reason ?? null);
                  } else {
                    toast.error("Could not post", res.reason);
                  }
                } finally {
                  setSaving(false);
                }
              }}
            >
              {overLimit && mayAllow ? "Allow, with reason" : "Post charge"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** SETTLE: a stay's bill, and a group's master bill on the group's page
    (D27-305 (10)) - one dialog, one payment door; `pay` names the bill. */
export function SettleDialog({
  payer, primary, balance, folios = [], active = null, businessDate, credit = "guest", roundCash = false,
  advance = null, pay, onDone, size = "sm", thenCheckOut, billPath, onReceipt,
}: {
  /** A payment's advance receipt, printed when Take payment took it (release
      42, FIN-1); not with the check-out, whose paper is the tax invoice. */
  onReceipt?: (postingId: string) => void;
  /** The trigger's size: full on the Bill tab, where it is the next act (UXF-26). */
  size?: "sm" | "md";
  /** The printed bill, offered as "Open bill" on the payment's message (UXF-21). */
  billPath?: string;
  /** TAKE PAYMENT AND CHECK OUT, one act (UXF-01, the owner's D27-400 (5)): a
      guest in the house paying the whole bill, to the rupee, may leave in the
      same press. The payment goes first and stands on its own; `run` is the
      panel's own check-out, both server checks unchanged. `fields` is the
      panel's next-destination box; `ready` is false until it is filled. */
  thenCheckOut?: {
    hotelId: string; stayId: string; fields?: ReactNode; ready: boolean;
    run: (earlyReason: string | undefined, taken: string) => Promise<{ ok: boolean }>;
  };
  /** Before arrival, the advance still owed before check-in, by the server
      (D27-328 (3)): above zero, Settle opens with it filled in, held as the
      guest's credit; zero (none asked: the rule is off, or it is paid), it
      opens EMPTY for a deposit the desk types, held the same way (D27-330
      (2) - no default prices). Null: not before arrival. */
  advance?: number | null;
  /** Who is paying, for the dialog's line: the guest, or the group. */
  payer: string;
  /** The bill's one main action while money is owed. */
  primary: boolean;
  balance: number;
  /** The stay's bills, and the one whose tab is open (null: Everything). */
  folios?: StayFolio[];
  active?: string | null;
  businessDate: string;
  /** Whose credit more than the bill is held as (D27-4). */
  credit?: "guest" | "host";
  /** A room bill (D27-317): cash is taken to the nearest rupee; the server
      keeps the difference with the payment as its round-off. */
  roundCash?: boolean;
  pay: (input: SettleInput, key: string) => Promise<OperationResult<unknown>>;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  /* The UPI, card or bank reference, kept on the payment and its receipt. */
  const [reference, setReference] = useState("");
  /* Which card machine took it (330), when a card is one of the ways. */
  const [machine, setMachine] = useState("");
  const hotelId = useUi((s) => s.hotelId);
  const lastReceipt = useRef<string | null>(null);
  /* OVER THE COMPANY'S CREDIT LIMIT (D27-275, D27-305): "Bill to company" on
     a group's master bill; the owner, an administrator or the GM may allow
     it with a reason, as Add charge does. */
  const [overLimit, setOverLimit] = useState<string | null>(null);
  const [allowReason, setAllowReason] = useState("");
  const mayAllow = (["owner", "admin", "gm"] as string[]).includes(useRole());
  /* A SPLIT BILL IS SETTLED ONE BILL AT A TIME (QA FI-2, FI-3): the dialog
     asked for the whole stay and the payment landed on the guest's bill
     whichever tab was open. Now it works on the bill whose tab is open -
     or, on Everything, the first that owes - and says which. */
  const split = folios.length > 1;
  const [folioId, setFolioId] = useState<string | null>(null);
  const owedOn = (id: string | null) =>
    Math.max(split ? folios.find((f) => f.id === id)?.balance ?? 0 : balance, 0);
  const pick = () => (split ? active ?? folios.find((f) => f.balance > 0)?.id ?? folios[0]!.id : null);
  /* The hotel's default way of paying (D27-243 3.1). */
  const desk = useCurrentHotel()?.deskRules;
  const [method, setMethod] = useState(desk?.defaultPaymentMethod ?? "Cash");
  const [amount, setAmount] = useState("");
  /* ONE PAYMENT, SEVERAL WAYS (2 December): the lines after Method and
     Amount; empty, it is the one-way payment it always was. */
  const [more, setMore] = useState<WayLine[]>([]);
  const all = [{ method, amount }, ...more];
  const [pan, setPan] = useState("");
  const [form97, setForm97] = useState(false);
  const [asCredit, setAsCredit] = useState(false);
  /* ONE PRESS, ONE PAYMENT (28 September), as Post charge. */
  const [saving, setSaving] = useState(false);
  const [pressKey, setPressKey] = useState(() => crypto.randomUUID());

  const outstanding = owedOn(folioId);
  const value = more.length ? waysTotal(all) : parseAmount(amount) ?? 0;
  const waysWrong = more.length ? waysProblem(all) : null;
  /* An advance before arrival is credit by what it is: no tick (D27-328). */
  const advanceDue = !split && (advance ?? 0) > 0 ? advance! : null;
  /* A DEPOSIT BEFORE ARRIVAL (D27-330 (2)): no advance asked and nothing
     owed - the amount is the desk's to type, never filled in; held as the
     guest's credit as the advance is. */
  const deposit = !split && advance === 0 && balance <= 0;
  const beforeArrival = advanceDue !== null || deposit;
  const owedFigure = advanceDue ?? outstanding;
  /* D27-4: more than the bill is held as the guest's credit, once the desk
     ticks that it is. The server asks the same (needs "credit"). */
  const extra = Math.round((value - outstanding) * 100) / 100;
  /* D25-40 (Rule 159): more than ₹1,00,000 in cash at once needs the PAN or
     Form 97. The server decides, and refuses cash of ₹2,00,000 or more. */
  const asksPan = (Number(all.find((l) => l.method === "Cash")?.amount) || 0) > 100000;
  /* CASH TO THE RUPEE (D27-317): the bill is credited with the cash line's
     amount, the drawer takes the nearest rupee. The server works it out the
     same way. */
  const cashLine = all.find((l) => (desk?.paymentMethods ?? [{ label: "Cash", kind: "cash" }])
    .find((m) => m.label === l.method)?.kind === "cash");
  const cash = Number(cashLine?.amount) || 0;
  const roundOff = roundCash && cashLine
    ? Math.round((Math.round(cash) - cash) * 100) / 100 : 0;
  /* A way that is neither cash nor "Bill to company" has a reference to keep. */
  const kindOf = (label: string) => (desk?.paymentMethods ?? []).find((m) => m.label === label)?.kind
    ?? (label === "Cash" ? "cash" : label === "Bill to company" ? "city_ledger" : "other");
  const asksReference = all.some((l) => !["cash", "city_ledger"].includes(kindOf(l.method)));

  /* The whole bill, exactly, on one bill: then the check-out may ride with
     it. Not a part payment, not more than the bill (credit is refunded
     before a check-out), not a split bill, not before arrival. */
  const full = !!thenCheckOut && !split && !beforeArrival && outstanding > 0
    && extra === 0 && !overLimit;
  const [earlyReason, setEarlyReason] = useState("");
  /* Leaving before the booked departure asks why, as Check out does (D27-315). */
  const early = useQuery({
    queryKey: ["leaving-early", thenCheckOut?.hotelId, thenCheckOut?.stayId],
    queryFn: () => leavingEarly(thenCheckOut!.hotelId, thenCheckOut!.stayId),
    enabled: open && full,
    staleTime: 0,
  });
  const leaving = full ? early.data ?? null : null;
  const blocked = value <= 0 || waysWrong !== null || (extra > 0 && !asCredit && !beforeArrival);

  /* One payment, as the button always sent it. True when it was taken. */
  const take = async (): Promise<boolean> => {
    const res = await pay({
      ...(more.length ? waysPayload(all) : { method, amount: value }), businessDate,
      ...(asksPan ? (form97 ? { form97 } : { pan }) : {}),
      ...(extra > 0 ? { heldAsCredit: true } : {}),
      ...(split && folioId ? { folioId } : {}),
      ...(overLimit && allowReason.trim() ? { overLimitReason: allowReason.trim() } : {}),
      ...(asksReference && reference.trim() ? { reference: reference.trim() } : {}),
      ...cardMachinePayload(machine),
    }, pressKey);
    if (res.ok) {
      const taken = res.data as { id?: string; receipt?: string | null } | undefined;
      lastReceipt.current = taken?.receipt && taken.id ? taken.id : null;
      setPressKey(crypto.randomUUID());
      toast.success(roundOff && !more.length
        ? `${moneyPrecise(value + roundOff)} cash taken` : `${money(value)} received`,
        more.length ? waysWords(all) : method,
        billPath ? { action: { label: "Open bill", onClick: () => window.open(billPath, "_blank", "noopener") } } : undefined);
      /* NOTHING LEFT TO TAKE AGAIN (speed finding 7): the
         dialog animates out while the bill refreshes to ₹0,
         and with the amount still typed it offered the same
         money "as the guest's credit" - a tick and a press
         from taking it twice. */
      setAmount(""); setMore([]); setAsCredit(false); setOverLimit(null); setAllowReason(""); setReference(""); setMachine("");
      return true;
    }
    if (res.needs === "credit-limit") {
      setOverLimit(res.reason ?? null);
    } else {
      toast.error("Could not settle", res.reason);
      /* The bill may have moved under the dialog (another
         payment): read it again, so the warning shows. */
      onDone();
    }
    return false;
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) { const id = pick(); setFolioId(id); setAmount(deposit ? "" : String(advanceDue ?? owedOn(id))); setMore([]); }
      }}
    >
      <DialogTrigger asChild>
        {/* THE BILL'S ONE MAIN ACTION is the next step: settle while money
            is owed, then check out (below) once it is not — never both
            orange at once. Not before arrival: then checking in, in the
            panel's header, is the act. */}
        <Button
          variant={primary ? "primary" : "secondary"}
          size={size}
          disabled={split ? !folios.some((f) => f.balance > 0) : balance <= 0 && !beforeArrival}
        >
          <Receipt className="size-4" />
          Settle
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Settle bill"
        description={advanceDue !== null
          ? `${moneyPrecise(advanceDue)} advance owed before check-in · ${payer}`
          : deposit ? `A deposit before arrival · ${payer}`
          : `${money(outstanding)} outstanding · ${
            split ? billName(folios.find((f) => f.id === folioId)) : payer}`}
      >
        <div className="space-y-4">
          {split && (
            <Field label="Which bill">
              {({ id }) => (
                <NativeSelect
                  id={id}
                  value={folioId ?? ""}
                  onChange={(e) => {
                    setFolioId(e.target.value);
                    setAmount(String(owedOn(e.target.value)));
                    setAsCredit(false);
                  }}
                >
                  {folios.map((f) => (
                    <option key={f.id} value={f.id}>{billName(f)} - {money(f.balance)}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          )}
          <Field label="Method">
            {({ id }) => (
              <NativeSelect
                id={id}
                value={method}
                onChange={(e) => { setMethod(e.target.value); setOverLimit(null); }}
              >
                {payingWays(desk).map((m) => <option key={m}>{m}</option>)}
              </NativeSelect>
            )}
          </Field>

          <Field
            label="Amount"
            hint={method === "Bill to company" ? "Transfers to the city ledger" : undefined}
            error={amountError(amount)}
          >
            {(f) => (
              <Input
                {...fieldProps(f)}
                numeric
                placeholder="-"
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setAsCredit(false); setOverLimit(null); }}
                inputMode="decimal"
              />
            )}
          </Field>

          <MoreWays ways={payingWays(desk)} first={{ method, amount }} more={more}
            onChange={(m) => { setMore(m); setAsCredit(false); setOverLimit(null); }}
            target={deposit ? null : owedFigure} />

          {asksReference && (
            <Field label="Reference" hint="The UPI, card or bank transfer's reference. It prints on the receipt.">
              {(f) => <Input {...fieldProps(f)} value={reference} maxLength={60}
                onChange={(e) => setReference(e.target.value)} autoComplete="off" />}
            </Field>
          )}
          <CardMachineField hotelId={hotelId} methods={all.map((l) => l.method)} value={machine} onChange={setMachine} />

          {asksPan && (
            <div className="space-y-3">
              <Field label="Guest's PAN"
                hint="More than ₹1,00,000 in cash at once needs it (Income-tax Rule 159). Not asked of a guest from abroad.">
                {({ id }) => (
                  <Input id={id} value={pan} disabled={form97} maxLength={10}
                    onChange={(e) => setPan(e.target.value.toUpperCase())}
                    placeholder="ABCDE1234F" autoComplete="off" />
                )}
              </Field>
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={form97}
                  onChange={(e) => setForm97(e.target.checked)}
                  className="size-4 rounded-xs accent-brand-orange" />
                <span className="text-base text-ink-900">No PAN: Form 97 taken</span>
              </label>
            </div>
          )}

          {extra > 0 && beforeArrival ? (
            <p className="text-sm text-grey-700" data-advance>
              {deposit ? "A deposit before arrival" : "An advance before check-in"}: it is held as the guest's credit until the stay's charges are posted.
            </p>
          ) : extra > 0 && (
            <div className="rounded-lg bg-brand-yellow-50 border border-brand-yellow-100 p-3 space-y-2">
              <p className="text-sm text-brand-yellow-800" data-credit-warning>
                This is {moneyPrecise(extra)} more than the bill; it will be held as the {credit}'s credit.
              </p>
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={asCredit}
                  onChange={(e) => setAsCredit(e.target.checked)}
                  className="size-4 rounded-xs accent-brand-orange" />
                <span className="text-base text-ink-900">Hold it as the {credit}'s credit</span>
              </label>
            </div>
          )}

          {overLimit && (
            <div className="rounded-lg border border-grey-200 bg-grey-50 p-3 space-y-2" data-over-limit>
              <p className="text-base text-ink-900">{overLimit}</p>
              {mayAllow ? (
                /* A visible label (UXF-33): it is an audit field. */
                <Field label="Why it is allowed">
                  {(f) => <Input {...fieldProps(f)} value={allowReason} onChange={(e) => setAllowReason(e.target.value)} />}
                </Field>
              ) : (
                <p className="text-sm text-grey-600">
                  The owner, an administrator or the general manager can allow it.
                </p>
              )}
            </div>
          )}

          <div className="rounded-lg bg-grey-50 border border-grey-200 p-3 space-y-1">
            <Row label={advanceDue !== null ? "Advance owed" : "Outstanding"}
              value={roundOff ? moneyPrecise(owedFigure) : money(owedFigure)} />
            <Row label="Paying"
              value={parseAmount(amount) === null ? "-" : roundOff ? moneyPrecise(value) : money(value)} muted />
            {roundOff !== 0 && (
              <div data-round-off>
                <Row label="Cash to take" value={moneyPrecise(cash + roundOff)} bold />
                <Row label="Round-off" value={`${roundOff > 0 ? "+" : "-"}${moneyPrecise(Math.abs(roundOff))}`} muted />
              </div>
            )}
            <div className="pt-1 border-t border-grey-200">
              <Row
                label="Remaining"
                value={money(Math.round((owedFigure - value) * 100) / 100)}
                bold
              />
            </div>
          </div>

          {/* The check-out's own questions, inside this window (UXF-01). */}
          {full && thenCheckOut?.fields}
          {leaving && (
            <LeavingEarlyStep early={leaving} reason={earlyReason} onReason={setEarlyReason} />
          )}

          {/* A greyed button says why (UXF-25). */}
          {blocked && (
            <p className="text-sm text-grey-600 text-right" data-why-greyed>
              {waysWrong ?? (value <= 0 ? "Type the amount." : `More than the bill: tick to hold it as the ${credit}'s credit.`)}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant={full ? "secondary" : "primary"}
              disabled={blocked}
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  if (await take()) {
                    setOpen(false); onDone();
                    if (lastReceipt.current) onReceipt?.(lastReceipt.current);
                  }
                } finally {
                  setSaving(false);
                }
              }}
            >
              {overLimit && mayAllow ? "Allow, with reason" : "Take payment"}
            </Button>
            {full && (
              <Button variant="primary" data-pay-and-check-out
                disabled={blocked || !thenCheckOut?.ready || early.isPending
                  || (leaving !== null && !earlyReason.trim())}
                loading={saving}
                onClick={async () => {
                  /* THE ORDER: the payment, then - only once it is taken -
                     the check-out. A refused or failed check-out leaves the
                     payment taken and the panel says so (`run`). */
                  setSaving(true);
                  const taken = roundOff ? moneyPrecise(value + roundOff) : money(value);
                  try {
                    if (!(await take())) return;
                    const out = await thenCheckOut!.run(leaving ? earlyReason.trim() : undefined, taken);
                    if (out.ok) setEarlyReason("");
                    setOpen(false);
                    onDone();
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <LogOut className="size-4" />
                Take payment and check out
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* THE PRINTED BILL (D21-10). It fetches the one definition of the bill,
   `app.stay_bill`, only when the dialog opens, and draws it with the same
   layout the guest's page uses. It used to add up the lines here, with a
   made-up GSTIN and a fixed 2.5% printed on every bill, and counted a
   reversing line while leaving out the line it reversed (21 September).

   D22-7: it was the "Interim bill"; the owner's D27-344 made it the "Proforma
   bill", drawn as the tax invoice is, as on the guest's page, before check-out
   and after (the owner, 24 September): it carries no invoice number, and
   "Tax Invoice" read as the final one. The numbered tax invoice is issued
   on Invoices. The button says the same words (D24-25). */
function InvoiceDialog({ hotelId, stayId, open, onOpenChange: setOpen }: {
  hotelId: string; stayId: string; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const bill = useQuery({
    queryKey: ["stay-bill", hotelId, stayId],
    queryFn: () => getStayBill(hotelId, stayId),
    enabled: open,
  });
  const group = useGroupSettings(hotelId);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Proforma bill" description="Print preview" size="xl">
        {/* QA FI-8: a Print, as the invoice and the restaurant bill have. The
            print is its own page, so the screen behind stays off the paper. */}
        <div className="flex justify-end mb-3">
          <Button variant="primary" size="sm" disabled={!bill.data}
            onClick={() => window.open(`/h/${hotelId}/stays/${stayId}/bill`, "_blank", "noopener")}>
            <Printer className="size-4" />
            Print
          </Button>
        </div>
        {bill.data ? (
          <BillPrint bill={bill.data} group={group} />
        ) : bill.isError ? (
          <p className="text-sm text-brand-red-700">The bill could not be read. Try again.</p>
        ) : bill.isFetched ? (
          <p className="text-sm text-grey-600">This stay has no bill yet.</p>
        ) : (
          <p className="text-sm text-grey-600">One moment…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** QUICK CHECK-OUT (PAT-16, the owner's D27-400 (11)): a guest due out who
    owes nothing, from their row on Due out - the same confirmation with its
    leaving-early question, the same `checkOut`, the server's checks. What
    needs another step (a late departure's reason, Form III's next
    destination) opens the guest's bill, where it is asked. */
export function QuickCheckOut({ hotelId, stay, onOpenBill }: {
  hotelId: string; stay: Stay; onOpenBill: () => void;
}) {
  const qc = useQueryClient();
  return (
    <CheckOutButton allowed size="sm" guest={stay.guest} room={stay.roomNumber}
      hotelId={hotelId} stayId={stay.id}
      onCheckOut={async (earlyReason) => {
        const res = await checkOut(hotelId, stay.id, earlyReason ? { earlyReason } : undefined);
        if (res.ok) {
          toast.success(`${stay.guest} checked out`, `Room ${stay.roomNumber} is now dirty and on housekeeping's board.`);
          void qc.invalidateQueries();
          return { ok: true };
        }
        if (res.needs) {
          toast.error("Not checked out yet", res.reason);
          onOpenBill();
          return { ok: false };
        }
        return { ok: false, reason: res.reason };
      }} />
  );
}

function CheckOutButton({
  allowed, reason, guest, room, hotelId, stayId, onCheckOut, size,
}: {
  size?: "sm" | "md";
  allowed: boolean;
  reason?: string;
  guest: string;
  room: string;
  hotelId: string;
  stayId: string;
  /** `reason` keeps the dialog open and shows it; a refusal with none was
      handed to another step (the late reason, the next destination), so
      the dialog closes, keeping what was typed. */
  onCheckOut: (earlyReason?: string) => Promise<{ ok: boolean; reason?: string }>;
}) {
  /* D27-117 (QA FD-16): "Are you sure?" first - a check-out closes the bill
     and sends the room to housekeeping, and it went on one click. */
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /* LEAVING EARLY (D27-315): before the booked departure the same step shows
     the nights not stayed and asks why - asked of the server when it opens. */
  const early = useQuery({
    queryKey: ["leaving-early", hotelId, stayId],
    queryFn: () => leavingEarly(hotelId, stayId),
    enabled: open,
    staleTime: 0,
  });
  const [earlyReason, setEarlyReason] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const leaving = early.data ?? null;
  const button = (
    <Button
      /* Primary only once it may happen — while it is blocked, Settle
         above is the step, and two orange buttons would say neither. */
      variant={allowed ? "primary" : "secondary"}
      size={size}
      disabled={!allowed}
      onClick={() => { setRefused(null); setOpen(true); }}
      data-checkout
    >
      <LogOut className="size-4" />
      Check out
    </Button>
  );

  /* The reason is printed under the row by the panel (UXF-26). */
  return (
    <>
      {reason ? <Tooltip content={reason}>{button}</Tooltip> : button}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Check ${guest} out?`}
          description={`Room ${room}`}
          size="sm"
          footer={
            <div className="flex gap-2 w-full justify-end">
              <Button variant="secondary" onClick={() => setOpen(false)}>Not yet</Button>
              <Button variant="primary" loading={busy} data-checkout-confirm
                disabled={leaving !== null && !earlyReason.trim()}
                onClick={async () => {
                  setBusy(true);
                  setRefused(null);
                  try {
                    const res = await onCheckOut(leaving ? earlyReason.trim() : undefined);
                    if (res.ok) setEarlyReason("");
                    if (res.ok || !res.reason) setOpen(false);
                    else setRefused(res.reason);
                  } finally { setBusy(false); }
                }}>
                Check out
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            {leaving && (
              <LeavingEarlyStep early={leaving} reason={earlyReason} onReason={setEarlyReason} />
            )}
            <p className="text-sm text-grey-700 leading-relaxed">
              The bill closes and the room goes to housekeeping as dirty.
            </p>
            {refused && (
              <p className="text-sm text-brand-red-700" role="alert" data-checkout-refused>
                {refused}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Row({
  label, value, muted, bold,
}: {
  label: string;
  value: string;
  muted?: boolean;
  bold?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <span className={cn("text-sm", muted ? "text-grey-500" : "text-grey-700")}>
        {label}
      </span>
      <span
        className={cn(
          "tabular shrink-0",
          bold ? "text-base font-semibold text-ink-900" : "text-sm text-ink-900",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════
   THE BILLS ON THIS STAY

   006 modelled two folios on one stay — "a company pays the room while
   the guest pays their own bar tab" — and nothing ever opened a second
   one. The commonest corporate arrangement in an Indian hotel was
   settled by issuing one bill and letting the company argue about the
   bar.

   Shown only once there is something to show. A leisure guest with one
   folio does not need a tab strip explaining that they have one bill,
   so the strip appears when a second folio exists and the button that
   creates one sits with the other actions.
   ══════════════════════════════════════════════════════════════════ */
/** A bill's name at the desk: its company, or "Guest" - a guest's bill has
    no company and that is not a gap. */
const billName = (f: StayFolio | undefined) =>
  !f ? "-" : f.billTo === "company" ? `${f.company ?? "Company"} (company)` : "Guest's own";

function FolioStrip({
  folios, active, onPick,
}: {
  folios: StayFolio[];
  active: string | null;
  onPick: (id: string | null) => void;
}) {
  if (folios.length < 2) return null;

  return (
    <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 pb-1">
      <FolioTab
        label="Everything"
        balance={folios.reduce((n, f) => n + f.balance, 0)}
        active={active === null}
        onClick={() => onPick(null)}
      />
      {folios.map((f) => (
        <FolioTab
          key={f.id}
          /* A guest folio has no company and that is not a gap. Which is
             whose, said plainly (292). */
          label={billName(f)}
          balance={f.balance}
          active={active === f.id}
          onClick={() => onPick(f.id)}
        />
      ))}
    </div>
  );
}

function FolioTab({ label, balance, active, onClick }: {
  label: string; balance: number; active: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "shrink-0 min-h-11 px-3.5 rounded-lg border text-left",
        "transition-colors duration-150 cursor-pointer",
        active
          ? "border-brand-orange bg-brand-orange-50"
          : "border-grey-200 bg-white hover:border-grey-300",
      )}
    >
      <span className="block text-sm text-grey-600">{label}</span>
      <span className="block text-base tabular font-medium text-ink-900">
        {money(balance)}
      </span>
    </button>
  );
}

/** Open a second bill on this stay. */
function SplitBillDialog({ hotelId, stayId, onDone, open, onOpenChange: setOpen }: {
  hotelId: string; stayId: string; onDone: () => void; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const [companyId, setCompanyId] = useState("");
  const [busy, setBusy] = useState(false);

  /* listCompanies() is the DIRECTORY's accounts report — it merges the
     companies table with booking sources and keys the result by a
     slug, so its id is not a uuid and the insert failed with
     `invalid input syntax for type uuid: "fidato-hotels"`. */
  const companies = useQuery({
    queryKey: ["billing-companies", hotelId],
    queryFn: () => listBillingCompanies(hotelId),
    enabled: open,
  });

  const save = async () => {
    setBusy(true);
    const res = await openFolio(hotelId, stayId, {
      billTo: "company", companyId,
    });
    setBusy(false);
    if (!res.ok) return toast.error("Not opened", res.reason);
    toast.success(
      "Second bill opened",
      "Move charges onto it from the ledger above.",
    );
    setOpen(false);
    onDone();
  };

  const list = companies.data ?? [];

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Split the bill"
          description="A second bill on this stay, settled by a company."
        >
          {list.length === 0 ? (
            /* No invented company, and no free-text one either: a
               company on a bill is a GSTIN and an address on a
               statutory document, not a name somebody typed. */
            <p className="text-base text-grey-600">
              No companies are on file yet. Add one under Companies
              first - a company bill carries their GSTIN and address.
            </p>
          ) : (
            <div className="space-y-4">
              <Field label="Who is paying the second bill?" required>
                {/* Searchable, with each GSTIN (PAT-05, D27-400). */}
                {({ id }) => (
                  <Combobox id={id} value={companyId} onChange={setCompanyId}
                    placeholder="Choose a company…" searchPlaceholder="Search companies"
                    options={list.map((co) => ({ value: co.id, label: co.name, description: co.gstin ?? undefined }))} />
                )}
              </Field>

              <div className="flex justify-end">
                <Button variant="primary"
                  onClick={() => void save()}
                  disabled={busy || !companyId}
                >
                  Open the second bill
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Move one charge onto another bill on this stay. */
function TransferButton({
  hotelId, posting, folios, onDone,
}: {
  hotelId: string; posting: Posting; folios: StayFolio[]; onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);

  /* Nothing to move it to, nothing to move. A payment stays where it
     was taken and a reversed line no longer exists — both refused by
     the server too, but a button that only ever says no is worse than
     no button. */
  const targets = folios.filter(
    (f) => f.id !== posting.folioId && f.status === "open",
  );
  if (
    targets.length === 0
    || posting.reversed
    || posting.kind !== "charge"
    || posting.category === "refund"
  ) return null;

  const move = async (toFolioId: string) => {
    setBusy(true);
    const res = await transferPosting(hotelId, posting.id, toFolioId);
    setBusy(false);
    if (!res.ok) return toast.error("Not moved", res.reason);
    toast.success(
      "Moved",
      "Reversed on one bill and posted on the other - nothing was edited.",
    );
    onDone();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={busy}
          aria-label={`Move ${posting.description} to another bill`}
          className={cn(
            "shrink-0 flex items-center justify-center size-9 pointer-coarse:size-11 rounded-full",
            "text-grey-500 hover:text-ink-900 hover:bg-grey-50",
            "cursor-pointer transition-colors duration-150",
          )}
        >
          <ArrowLeftRight className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {targets.map((f) => (
          <DropdownMenuItem key={f.id} onSelect={() => void move(f.id)}>
            {billName(f)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
