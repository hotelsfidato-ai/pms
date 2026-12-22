import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { dateShort, moneyPrecise, parseAmount } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole, useSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { payingWays } from "@/lib/rules";
import { emailProblem, gstinProblem, phoneProblem } from "../../../../api/src/validate.ts";
import {
  Button, Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, Segmented, Switch,
} from "@/components/ui";
import { listAllRooms, getModules, type BtcType } from "@/data/repositories";
import { getInventory } from "@/modules/inventory";
import { listBookingSources, ReturningGuest, deskGuestId, EditGuestFlow } from "@/modules/guests";
import {
  settle, MoreWays, waysPayload, waysProblem, waysTotal, waysWords, type WayLine, CardMachineField, cardMachinePayload,
} from "@/modules/finance";
import { assignRoom, getStay } from "@/modules/front-desk";
import { createBooking } from "@/modules/reservations/data/groups";
import { LIST_KEEPERS } from "@/modules/reservations/data/booking";
import { paidWords } from "@/modules/reservations/flows/BookedCard";
import { GuestCompanyFields, type GuestCompany } from "@/modules/reservations/flows/GuestCompanyFields";
import { BillToCompanyFields, OverLimit } from "@/modules/reservations/flows/BillToCompanyFields";
import {
  PLANS, newLine, addDays, useQuotes, bookingBill, type Line,
} from "@/modules/reservations/flows/bookingPrice";

/* ══════════════════════════════════════════════════════════════════
   QUICK BOOKING (lane Q; the owner, 2 December)

   "Make the booking as simple as possible: there needs to be a quick
   booking, and there also needs to be the customer data." One dialog (a
   sheet on a phone) with only what a booking needs: the dates, the party,
   the room, the plan with its price, the guest (phone first; a returning
   guest fills in), a company guest's GSTIN, and the payment. Book is the
   same POST /bookings the full page sends - there is no second booking
   path - and the price is the same calculation (bookingPrice.ts). More
   details opens the full page with everything typed. After Book: the
   booking number and "Add guest details", so the desk books fast and
   completes the guest later; the ID stays at check-in.

   ONE OPENER for the whole app: QuickBookingProvider, mounted once in the
   app shell, and useQuickBooking().open(start?) - the pages' New booking
   button, the Calendar's empty cell, and lane N's phone bar and top bar.
   ══════════════════════════════════════════════════════════════════ */

/** Where Quick booking was opened from: a hotel (else the one in use), and
    a room and night (an empty Calendar cell); `to`, the departure, when the
    nights were dragged across on the Calendar (front desk, D22D-2). */
export interface QuickStart { hotelId?: string; room?: string; date?: string; to?: string }

/** Everything typed, for the full page (More details), in router state. */
export interface QuickCarry {
  from: string; to: string; line: Line;
  guestName: string; phone: string; email: string; returning: { id: string; name: string } | null;
  companyGuest: boolean; company: GuestCompany; bookingSourceId: string; recordOnly: boolean | null;
  payKind: PayKind; advance: string; advanceBy: string; moreWays: WayLine[];
  companyId: string; btcType: BtcType | "";
}

type PayKind = "none" | "advance" | "full" | "company";

const Opener = createContext<((start?: QuickStart) => void) | null>(null);

/** Opens Quick booking; null outside the app shell (nothing to open). */
export const useQuickBooking = () => {
  const open = useContext(Opener);
  return open ? { open } : null;
};

export function QuickBookingProvider({ children }: { children: ReactNode }) {
  const [start, setStart] = useState<QuickStart | null>(null);
  const current = useUi((s) => s.hotelId);
  const hotelId = start?.hotelId ?? current;
  return (
    <Opener.Provider value={(s) => setStart(s ?? {})}>
      {children}
      {start && hotelId && <QuickBooking hotelId={hotelId} start={start} onClose={() => setStart(null)} />}
    </Opener.Provider>
  );
}

/** Typing in a field, a dialog open: the N key is not ours. */
const busyElsewhere = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return e.ctrlKey || e.metaKey || e.altKey || e.repeat
    || !!t?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']")
    || !!document.querySelector("[role='dialog']");
};

/** The page's one primary action (Dashboard, Calendar, Rooms): "New booking",
    and the N key while it is on screen. Only for whoever may book. */
export function NewBookingButton({ hotelId }: { hotelId: string }) {
  const role = useRole();
  const quick = useQuickBooking();
  const may = can(role, "create", "reservation") && !!quick;
  useEffect(() => {
    if (!may) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "n" || e.key === "N") && !busyElsewhere(e)) {
        e.preventDefault();
        quick!.open({ hotelId });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [may, quick, hotelId]);
  if (!may) return null;
  return (
    <Button variant="primary" title="New booking (N)" aria-keyshortcuts="N" data-new-booking
      onClick={() => quick!.open({ hotelId })}>
      <Plus className="size-4" /> New booking
    </Button>
  );
}

const OTHER_REQUIRED: Record<string, string> = {
  address: "the address", expectedArrival: "the expected arrival time",
  marketSegment: "the market segment", salesPerson: "the sales person",
  /* 347 (D22D-7) */
  title: "the title", expectedDeparture: "the expected departure time",
  company: "the company", companyGstin: "the company's GSTIN",
};

export function QuickBooking({ hotelId, start, onClose }: {
  hotelId: string; start: QuickStart; onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const role = useRole();
  const rules = useSession((s) => s.hotels.find((h) => h.code === hotelId))?.deskRules;
  /* The full page's own starting values (no new defaults). */
  const [from, setFrom] = useState<string | null>(null);
  const [nights, setNights] = useState(() => start.date && start.to
    ? Math.max(1, Math.round((Date.parse(start.to) - Date.parse(start.date)) / 86_400_000)) : 1);
  const [line, setLine] = useState<Line | null>(null);
  const [guestName, setGuestName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [returning, setReturning] = useState<{ id: string; name: string } | null>(null);
  const [companyGuest, setCompanyGuest] = useState(false);
  const [company, setCompany] = useState<GuestCompany>({ name: "", gstin: "", address: "" });
  const [bookingSourceId, setBookingSourceId] = useState("");
  /* Record only (288): shows the hotel's default (Settings > Guest messages)
     until the clerk moves it; null - untouched - is not sent, so the server
     applies the default as it stands, not this tab's copy (audit 10). */
  const [recordOnly, setRecordOnly] = useState<boolean | null>(null);
  const recordOnlyShown = recordOnly ?? rules?.recordOnly === true;
  /* D8-1: Bill to company as the full page has it (292); the hotel's
     default bill-to starts it (192), as there. */
  const [payKind, setPayKind] = useState<PayKind>(rules?.defaultBillTo === "company" ? "company" : "none");
  const [companyId, setCompanyId] = useState("");
  const [btcType, setBtcType] = useState<BtcType | "">("");
  /* Over the company's credit limit (D27-275): the server's sentence. */
  const [overLimit, setOverLimit] = useState<string | null>(null);
  const [allowReason, setAllowReason] = useState("");
  const [advance, setAdvance] = useState("");
  const [advanceBy, setAdvanceBy] = useState(rules?.defaultPaymentMethod ?? "Cash");
  const [moreWays, setMoreWays] = useState<WayLine[]>([]);
  /* Which card machine took a card advance (330, release 44 FIN2). */
  const [machine, setMachine] = useState("");
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  /* The server's own refusal, in its words; nothing was written. */
  const [serverNo, setServerNo] = useState<string | null>(null);
  const waiting = rules?.defaultGuarantee === "tentative";
  const to = from ? addDays(from, nights) : null;

  const inventory = useQuery({
    queryKey: ["inventory", hotelId, from, to],
    queryFn: () => getInventory(hotelId, from ?? undefined, to ?? undefined),
    /* The types stay on screen while a new arrival is read. */
    placeholderData: (previous) => previous,
  });
  const rooms = useQuery({ queryKey: ["rooms", hotelId], queryFn: () => listAllRooms(hotelId) });
  const channels = useQuery({ queryKey: ["booking-sources", hotelId], queryFn: () => listBookingSources(hotelId) });
  const modules = useQuery({ queryKey: ["modules", hotelId], queryFn: () => getModules(hotelId) });
  const showCompany = modules.data?.["booking_company"] !== false;
  const siteSource = (channels.data ?? []).find((s) => s.id === bookingSourceId)?.kind === "ota";
  /* Bill to company only where the hotel's Company section is on (D27-372). */
  const billTo = showCompany && payKind === "company";

  /* The hotel's operating day, not the browser's clock. */
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    if (!from && inventory.data) {
      setToday(inventory.data.from);
      setFrom(start.date ?? inventory.data.from);
    }
  }, [from, inventory.data, start.date]);
  const types = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>();
    for (const c of inventory.data?.cells ?? []) {
      if (!seen.has(c.roomTypeId)) seen.set(c.roomTypeId, { id: c.roomTypeId, name: c.roomType });
    }
    return [...seen.values()];
  }, [inventory.data]);

  /* The first room line, as the full page starts it; from an empty Calendar
     cell, that room and its type, and tonight's is the Walk-in source
     (D27-163's rule). */
  useEffect(() => {
    if (line || types.length === 0 || !today) return;
    if (start.room && (!rooms.data || !channels.data)) return;
    const type = start.room ? types.find((t) => t.name === rooms.data?.find((r) => r.number === start.room)?.type) : undefined;
    setLine(newLine(type?.id ?? types[0]!.id, 0, type ? start.room : ""));
    const walkIn = channels.data?.find((s) => s.kind === "walk_in" && s.isActive);
    if (start.room && walkIn && start.date === today) setBookingSourceId(walkIn.id);
  }, [line, types, today, start.room, start.date, rooms.data, channels.data]);

  const lines = line ? [line] : [];
  /* The company billed prices it by its contract (D27-184), as the full page. */
  const { tariffs, quotes } = useQuotes({ hotelId, from, to, dayUse: false, lines, contractOf: billTo ? companyId : "" });
  const quote = quotes[0];
  const bill = bookingBill(nights, false, lines, quotes);
  const total = bill.bill;
  /* Full payment follows the total while it is one amount. */
  useEffect(() => {
    if (payKind === "full" && moreWays.length === 0) setAdvance(total === null ? "" : String(total));
  }, [payKind, total, moreWays.length]);

  const left = (() => {
    const cells = (inventory.data?.cells ?? []).filter((c) => c.roomTypeId === line?.roomTypeId
      && c.date >= (from ?? "") && c.date < (to ?? ""));
    return cells.length ? Math.min(...cells.map((c) => c.available)) : null;
  })();
  const typeName = types.find((t) => t.id === line?.roomTypeId)?.name;
  const typeRooms = (rooms.data ?? []).filter((r) => r.type === typeName && r.status !== "out-of-service");

  const ways = [{ method: advanceBy, amount: advance }, ...moreWays];
  const advanceRead = parseAmount(advance);
  /* The guest's own advance: not with the entire bill to the company (292). */
  const paying = billTo ? btcType === "room" || btcType === "room_travel" : payKind === "advance" || payKind === "full";
  const advanceAmount = !paying ? null : moreWays.length ? waysTotal(ways) : advance.trim() === "" ? null : advanceRead;
  const advanceProblem = !paying ? null : moreWays.length ? waysProblem(ways)
    : advance.trim() !== "" && !(advanceRead !== null && advanceRead > 0) ? "An amount is above 0." : null;

  /* The hotel's required fields (192), as the full page asks them; the
     ones not on this form send the clerk to More details. */
  /* A walk-in's source reads the walk-in list (347, D22D-7). */
  const walkIn = (channels.data ?? []).find((s) => s.id === bookingSourceId)?.kind === "walk_in";
  const required = (walkIn ? rules?.requiredWalkInFields : undefined) ?? rules?.requiredBookingFields ?? [];
  const problem = {
    phone: required.includes("phone") && !phone.trim() ? "The phone number is needed for a booking at this hotel." : phoneProblem(phone),
    name: !guestName.trim() ? "Type the guest's name." : null,
    email: required.includes("email") && !email.trim() ? "The email is needed for a booking at this hotel." : emailProblem(email),
    source: !bookingSourceId ? "Choose the booking source." : null,
    gstin: !showCompany || !companyGuest ? null : !company.gstin.trim() ? "Type the company's GSTIN." : gstinProblem(company.gstin),
    companyName: !showCompany || !companyGuest ? null : !company.name.trim() ? "Type the company's name." : null,
    billCompany: billTo && !companyId ? "Choose the company." : null,
    btcType: billTo && !btcType ? "Choose what the company pays." : null,
    advance: advanceProblem,
  };
  const said = (k: keyof typeof problem) => ((tried || touched.has(k)) && problem[k]) || undefined;
  const leave = (k: string) => () => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  const elsewhere = required.filter((k) => OTHER_REQUIRED[k]).map((k) => OTHER_REQUIRED[k]);
  const fixes = [
    problem.phone, problem.name, problem.email, problem.source, problem.companyName, problem.gstin,
    !line ? "Choose a room type." : null,
    /* No default price (the owner's rule): unpriced, it cannot be booked here. */
    quote?.unpriced ? `No price for ${quote.unpriced}. Set it on Rates, or type a rate on More details.` : null,
    line && quote?.nightly === null && !quote.unpriced ? "Pricing the room…" : null,
    elsewhere.length ? `This hotel needs ${elsewhere.join(", ")} for a booking: use More details.` : null,
    problem.billCompany, problem.btcType,
    advanceProblem,
  ].filter((r): r is string => !!r);
  const reason = fixes[0] ?? null;

  const carry = (): QuickCarry | null => (from && to && line ? {
    from, to, line, guestName, phone, email, returning, companyGuest, company, bookingSourceId, recordOnly,
    payKind, advance, advanceBy, moreWays, companyId, btcType,
  } : null);

  const book = async (overLimitReason?: string) => {
    if (!from || !to || !today || !line || reason) return;
    setSaving(true);
    setOverLimit(null);
    const nationality = deskGuestId(rules).nationality;
    const res = await createBooking(hotelId, {
      ...(overLimitReason ? { overLimitReason } : {}),
      guestName: guestName.trim(),
      phone: phone.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
      bookingSourceId,
      ...(siteSource ? { prepaidOnSite: true } : {}),
      checkIn: from, checkOut: to,
      ...(returning ? { guestId: returning.id } : {}),
      whatsappAgreed: false, offersAgreed: false, tentative: waiting, ...(recordOnly !== null ? { messagesOff: recordOnly } : {}),
      ...(rules?.defaultTitle ? { title: rules.defaultTitle } : {}),
      ...(nationality ? { nationality } : {}),
      ...(billTo && companyId ? { companyId, ...(btcType ? { btcType } : {}) } : {}),
      ...(showCompany && companyGuest
        ? { businessSource: company.name.trim(),
            guestCompany: { name: company.name.trim(), gstin: company.gstin.trim(), address: company.address.trim() } }
        : {}),
      lines: [{ roomTypeId: line.roomTypeId, mealPlan: line.mealPlan, adults: line.adults, children: 0, rooms: 1 }],
    });
    if (!res.ok) {
      setSaving(false);
      /* Over the credit limit: said under the buttons, with the allow. */
      return res.needs === "credit-limit" ? setOverLimit(res.reason) : setServerNo(res.reason);
    }
    const made = res.bookings[0];
    /* The advance first, held as the guest's credit (D27-4), as the page does. */
    let paid: Done["paid"];
    if (advanceAmount !== null && made?.id) {
      const p = await settle(hotelId, made.id, {
        ...waysPayload(ways), businessDate: today, heldAsCredit: true, ...cardMachinePayload(machine),
      }, crypto.randomUUID());
      /* QB-1 (D14-30): with a company billed, the room and its tax are the
         company's; the guest's own share is not known at booking, so no
         Balance is said against the company's part. */
      paid = p.ok ? { amount: advanceAmount, total: billTo ? null : total, ...(moreWays.length ? { ways: waysWords(ways) } : {}) }
        : { failed: p.reason ?? "Not taken." };
    }
    /* A picked room is kept (D27-163), through front desk's assign. */
    let room: Done["room"];
    if (line.room && !waiting && made?.id) {
      const a = await assignRoom(hotelId, made.id, line.room);
      room = a.ok ? { room: a.room } : { failed: a.reason };
    }
    setSaving(false);
    void qc.invalidateQueries();
    setDone({ id: made?.id ?? "", reference: made?.reference ?? "-", roomType: made?.roomType ?? "",
      guest: res.guest, waiting, ...(room ? { room } : {}), ...(paid ? { paid } : {}) });
  };

  const sheet = "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:max-h-[92dvh] max-sm:pb-[env(safe-area-inset-bottom)]";
  const box = "h-11 text-base";

  if (done) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className={sheet}
          title={done.waiting ? "Held, waiting for the hotel" : "Booked"} description={done.guest}
          footer={<QuickDoneActions hotelId={hotelId} done={done} role={role} onClose={onClose}
            onOpenBooking={() => { onClose(); navigate(`/h/${hotelId}/reservations?res=${done.id}`); }} />}>
          <div className="space-y-2 text-base" data-quick-done>
            <p><span className="font-semibold tabular" data-quick-reference>{done.reference}</span>
              <span className="text-grey-600"> · {done.roomType}{done.room && "room" in done.room && `, room ${done.room.room}`}</span></p>
            {done.room && "failed" in done.room && (
              <p className="text-sm text-warning-dark">No room given: {done.room.failed} Assign one from Arrivals.</p>
            )}
            {done.paid && ("amount" in done.paid
              ? <p className="text-grey-600">{paidWords(done.paid)}</p>
              : <p className="text-warning-dark">Payment not taken: {done.paid.failed} Take it on the bill.</p>)}
            <p className="text-sm text-grey-500">
              The guest&rsquo;s address and other details can be added now or later; the ID is recorded at check-in.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="md" className={sheet} title="Quick booking"
        description="The guest, the nights and the room. More details opens the full page."
        footer={
          <div className="w-full space-y-2">
            {/* RULE 6: a button that cannot be used says why; pressed, each box says its own. */}
            {serverNo ? <p className="text-sm text-warning-dark" data-quick-reason>Not booked: {serverNo}</p>
              : reason && (
                <button type="button" onClick={() => setTried(true)} data-quick-reason
                  className="text-left text-sm text-grey-600 underline underline-offset-4 hover:text-ink-900 cursor-pointer
                             rounded-sm focus-visible:outline-2 focus-visible:outline-brand-orange">
                  {fixes.length > 1 && `${fixes.length} things to fix · `}{reason}
                </button>
              )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={!carry()} data-more-details
                onClick={() => { const c = carry(); onClose(); navigate(`/h/${hotelId}/book`, { state: { quick: c } }); }}>
                More details
              </Button>
              <Button variant="primary" loading={saving} disabled={saving || reason !== null} data-quick-book
                onClick={() => { setServerNo(null); void book(); }}>
                Book
              </Button>
            </div>
            {overLimit && (
              <OverLimit reason={overLimit} mayAllow={(LIST_KEEPERS as readonly string[]).includes(role)}
                allowReason={allowReason} onReason={setAllowReason} saving={saving}
                onAllow={() => void book(allowReason.trim())} />
            )}
          </div>
        }>
        {!from || !line ? (
          <p className="text-base text-grey-500">{inventory.isError ? "The rooms could not be read. Close and try again." : "Loading…"}</p>
        ) : (
          <div className="space-y-4" data-quick-booking>
            {/* On a phone the date has its own row: whole, never clipped. */}
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
              <Field label="Arrival" className="col-span-2 sm:col-span-1">
                {(f) => <Input {...fieldProps(f)} type="date" value={from} className={box}
                  onChange={(e) => e.target.value && setFrom(e.target.value)} />}
              </Field>
              <Field label="Nights" hint={to ? `Out ${dateShort(to)}` : undefined}>
                {(f) => <Input {...fieldProps(f)} type="number" inputMode="numeric" min={1} value={String(nights)}
                  className={`${box} tabular`} onChange={(e) => setNights(Math.max(1, Number(e.target.value) || 1))} />}
              </Field>
              <Field label="Adults">
                {(f) => <Input {...fieldProps(f)} type="number" inputMode="numeric" min={1} value={String(line.adults)}
                  className={`${box} tabular`}
                  onChange={(e) => setLine({ ...line, adults: Math.max(1, Number(e.target.value) || 1) })} />}
              </Field>
            </div>
            <div className="grid gap-3 grid-cols-2">
              <Field label="Room type" hint={left === null ? "-" : `${left} left`}>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={line.roomTypeId} className={box}
                    onChange={(e) => setLine({ ...line, roomTypeId: e.target.value, room: "" })}>
                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
              {!waiting && (
                <Field label="Room">
                  {(f) => (
                    <NativeSelect {...fieldProps(f)} value={line.room} className={box}
                      onChange={(e) => setLine({ ...line, room: e.target.value })}>
                      <option value="">Assign later</option>
                      {typeRooms.map((r) => <option key={r.number} value={r.number}>Room {r.number}</option>)}
                    </NativeSelect>
                  )}
                </Field>
              )}
            </div>
            <Field label="Rate plan">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={line.mealPlan} className={box}
                  onChange={(e) => setLine({ ...line, mealPlan: e.target.value })}>
                  {PLANS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            <p className="-mt-2 text-sm text-grey-600 tabular" data-quick-price>
              {quote?.unpriced ? <span className="text-warning-dark font-medium">No price for {quote.unpriced}</span>
                : quote?.nightly == null ? (tariffs[0]?.isLoading ? "Pricing…" : "-")
                  : <>{moneyPrecise(quote.nightly)} {quote.differs ? "the first night" : "a night"} + {quote.taxPerNight === null ? "-" : moneyPrecise(quote.taxPerNight)} tax
                    {quote.taxRate != null && ` (${quote.taxRate}%)`}
                    {quote.contract && <span data-contract-line> · Contract: {quote.contract}</span>}</>}
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone" required={required.includes("phone")} error={said("phone")}>
                {(f) => <Input {...fieldProps(f)} type="tel" value={phone} autoFocus className={box} onBlur={leave("phone")}
                  onChange={(e) => { setPhone(e.target.value); setReturning(null); }} />}
              </Field>
              <Field label="Full name" required error={said("name")}>
                {(f) => <Input {...fieldProps(f)} value={guestName} maxLength={120} className={box} onBlur={leave("name")}
                  onChange={(e) => setGuestName(e.target.value)} />}
              </Field>
            </div>
            <ReturningGuest hotelId={hotelId} phone={phone} email={email} chosen={returning}
              onChoose={(g) => { setReturning(g); if (g) setGuestName(g.name); }}
              {...(showCompany ? { onUseCompany: (c: { name: string | null; gstin: string | null; address: string | null }) => {
                setCompany({ name: c.name ?? "", gstin: c.gstin ?? "", address: c.address ?? "" });
                setCompanyGuest(true);
              } } : {})} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Email" required={required.includes("email")} error={said("email")}>
                {(f) => <Input {...fieldProps(f)} type="email" value={email} className={box} onBlur={leave("email")}
                  onChange={(e) => { setEmail(e.target.value); setReturning(null); }} />}
              </Field>
              <Field label="Booking source" required error={said("source")} hint="How it reached us.">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={bookingSourceId} className={box} onBlur={leave("source")}
                    onChange={(e) => setBookingSourceId(e.target.value)}>
                    <option value="">Choose one…</option>
                    {(channels.data ?? []).filter((s) => s.isActive).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            </div>

            {showCompany && (
              <Switch checked={companyGuest} onCheckedChange={setCompanyGuest}
                label="Company guest (GST registered)" />
            )}
            {showCompany && companyGuest && (
              <GuestCompanyFields hotelId={hotelId} value={company} onChange={setCompany} inputClass={box}
                errors={{ gstin: said("gstin"), name: said("companyName") }}
                onLeave={(k) => leave(k === "name" ? "companyName" : "gstin")()} />
            )}

            <Switch checked={recordOnlyShown} onCheckedChange={setRecordOnly}
              label="Send nothing to the guest (record only)" />

            <Field label="Payment">
              {() => (
                <Segmented<PayKind> value={payKind === "company" && !billTo ? "none" : payKind}
                  onChange={(k) => { setPayKind(k); setMoreWays([]); if (k !== "full") setAdvance(""); }}
                  options={[{ value: "none", label: "None" }, { value: "advance", label: "Advance" },
                    { value: "full", label: "Full payment" },
                    /* D27-372: the Company section switched off, no Bill to company. */
                    ...(showCompany ? [{ value: "company" as const, label: "Bill to company" }] : [])]} />
              )}
            </Field>
            {billTo && (
              <BillToCompanyFields hotelId={hotelId} boxClass="h-11"
                companyId={companyId} onCompany={(v) => { setCompanyId(v); leave("billCompany")(); }}
                btcType={btcType}
                onBtcType={(t) => {
                  setBtcType(t); leave("btcType")();
                  /* The entire bill is the company's: no advance from the guest. */
                  if (t === "all") { setAdvance(""); setMoreWays([]); }
                }}
                errors={{ company: said("billCompany"), btcType: said("btcType") }} />
            )}
            {paying && <>
              <div className="grid gap-3 grid-cols-2">
                <Field label={billTo ? "Guest's own advance" : "Amount"} error={said("advance")}>
                  {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={advance} placeholder="-"
                    className={`${box} tabular`} onBlur={leave("advance")} onChange={(e) => setAdvance(e.target.value)} />}
                </Field>
                <Field label="Paid by">
                  {(f) => (
                    <NativeSelect {...fieldProps(f)} value={advanceBy} className={box}
                      onChange={(e) => setAdvanceBy(e.target.value)}>
                      {payingWays(rules, false).map((m) => <option key={m} value={m}>{m}</option>)}
                    </NativeSelect>
                  )}
                </Field>
              </div>
              <MoreWays ways={payingWays(rules, false)} first={{ method: advanceBy, amount: advance }}
                more={moreWays} onChange={setMoreWays} fieldClass={box} target={payKind === "full" ? total : null} />
              <CardMachineField hotelId={hotelId} methods={ways.map((w) => w.method)} value={machine}
                onChange={setMachine} className={box} />
            </>}

            <div className="flex items-baseline justify-between border-t border-grey-200 pt-3">
              <span className="text-base font-medium text-ink-900">
                Total, tax in{nights > 0 && <span className="text-grey-500 font-normal"> · {nights} {nights === 1 ? "night" : "nights"}</span>}
              </span>
              <span className="text-xl font-semibold tabular" data-quick-total>{total === null ? "-" : moneyPrecise(total)}</span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface Done {
  id: string; reference: string; roomType: string; guest: string; waiting: boolean;
  room?: { room: string } | { failed: string };
  paid?: { amount: number; total?: number | null; ways?: string } | { failed: string };
}

/* "ADD GUEST DETAILS" (the owner's "customer data"): the stay's own Edit
   guest - name, phone, email, nationality, address, and the booking's
   company - for whoever may change a guest. The ID is check-in's. */
function QuickDoneActions({ hotelId, done, role, onClose, onOpenBooking }: {
  hotelId: string; done: Done; role: ReturnType<typeof useRole>; onClose: () => void; onOpenBooking: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const mayEdit = can(role, "edit", "customer") && !!done.id;
  const stay = useQuery({
    queryKey: ["stay", hotelId, done.id],
    queryFn: () => getStay(hotelId, done.id),
    enabled: mayEdit,
  });
  const guestId = stay.data?.guestId;
  return (
    <>
      <Button variant="ghost" onClick={onClose}>Done</Button>
      <Button variant="secondary" onClick={onOpenBooking} disabled={!done.id}>Open the booking</Button>
      {mayEdit && (
        <Button variant="primary" disabled={!guestId} onClick={() => setEditing(true)} data-add-guest-details>
          Add guest details
        </Button>
      )}
      {editing && guestId && (
        <EditGuestFlow hotelId={hotelId} guestId={guestId} open onOpenChange={setEditing}
          {...(can(role, "edit", "reservation") ? { stay: { id: done.id, company: stay.data?.guestCompany ?? null } } : {})} />
      )}
    </>
  );
}
