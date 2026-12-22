import { useState, useMemo, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams, useSearchParams } from "react-router";
import { Plus, Trash2, AlertTriangle, ListPlus, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { LeaveGuard } from "@/components/app/LeaveGuard";
import { money, moneyPrecise, dateShort, parseAmount } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useCurrentHotel, useRole, useSession } from "@/lib/session";
import { payingWays } from "@/lib/rules";
import { emailProblem, gstinProblem, phoneProblem } from "../../../../api/src/validate.ts";
import {
  Page, PageHeader, Card, CardBody, CardHeader, Button, Field, fieldProps,
  Input, NativeSelect, Skeleton, toast, Checkbox, Segmented, Switch, Textarea,
} from "@/components/ui";
import { listAllRooms, getModules, type BtcType } from "@/data/repositories";
import { getInventory } from "@/modules/inventory";
import { createBooking } from "@/modules/reservations/data/groups";
import { listOf } from "@/modules/front-desk";
import {
  MARKET_SEGMENTS, TITLES, LIST_KEEPERS, FREEHAND_CAP,
  listSalesPeople, saveSalesPeople, listRoomPromotions,
} from "@/modules/reservations/data/booking";
import { fetchLeadForBooking } from "@/modules/leads";
import { BookedCard, type Booked } from "@/modules/reservations/flows/BookedCard";
import { KeepListDialog } from "@/modules/reservations/flows/KeepListDialog";
import { GuestCompanyFields } from "@/modules/reservations/flows/GuestCompanyFields";
import { BillToCompanyFields, OverLimit } from "@/modules/reservations/flows/BillToCompanyFields";
import type { QuickCarry } from "@/modules/reservations/flows/QuickBooking";
import {
  listCompanies, listBookingSources, ReturningGuest,
  GuestIdFields, guestIdState, guestIdPayload, deskGuestId, idWayOf, type GuestId,
} from "@/modules/guests";
import {
  ChooseIdPhoto, NO_ID_CHOSEN, sendIdPhoto, useIdPhotos, type ChosenId,
} from "@/modules/online-checkin";
import {
  settle,
  MoreWays, waysPayload, waysProblem, waysTotal, waysWords, type WayLine,
  CardMachineField, cardMachinePayload, listBillingCompanies,
} from "@/modules/finance";
import { getAllotment, listCompanyRecords } from "@/modules/contracts";
import {
  PLANS, newLine, addDays, nightsBetween, afterDiscount, useQuotes, bookingBill, type Line, type Quote,
} from "@/modules/reservations/flows/bookingPrice";
import { listWaitlist } from "@/modules/reservations/data/waitlist";
import { WaitlistDialog } from "@/modules/reservations/flows/WaitlistDialog";
import { can } from "@/lib/permissions";
import { assignRoom, assignableRooms, checkIn, earlyArrival } from "@/modules/front-desk";

/* ══════════════════════════════════════════════════════════════════
   ONE PAGE FOR BOOKING, GIVING A ROOM AND CHECKING IN (D27-158, D27-163)

   The owner, 29 September: guest, dates, room type, rate, room number
   (optional), ID and advance on one page, and three buttons at the bottom
   - "Save booking", "Save and assign room", "Check in now" (two since
   D27-400 UXF-08: Save booking gives a picked room and says so). A walk-in is
   this page opened from an empty room: that room, today, one night, the
   Walk-in source. Company (with its GSTIN) and Notes fold open, each
   switched on or off per hotel in Settings (159, on until turned off).
   Extras left the page (D27-187): they are added on the booking later.
   The owner's standing rule from now: nothing takes more than two pages
   or three clicks.

   A SCREEN CHANGE: every button uses a door that already exists, with
   every rule it holds. Save = the booking call (then a picked room through
   front desk's assign, D27-163: a picked room is kept). Check in now =
   the booking call, then front desk's own check-in (the room, the ID, Form
   III, the early-arrival reason). The advance = the bill's payment door,
   held as the guest's credit (D27-4), taken before the check-in (D27-328). When
   a later door refuses, the booking stands and the Booked card says which
   step and why.

   THE SUMMARY IS LIVE AND IT IS ALLOWED TO SAY "I DON'T KNOW". If the room
   type has no price for the party, the total is a refusal naming it, never
   a number that quietly charges for two. What the bill will carry is the
   first night's price for every night, as the night audit posts it (27
   Sep). AVAILABILITY IS SHOWN, NOT ENFORCED: the clerk decides.
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params["code"] ?? fallback;
}

const OTHER = "__other";
/** The payment row (the owner, 2 and 3 December). */
type PayKind = "advance" | "full" | "company";
const ROOM_STATE: Record<string, string> = {
  clean: "clean", inspected: "inspected", dirty: "needs cleaning",
};

export default function BookingPage() {
  const hotelId = useHotel();
  const qc = useQueryClient();
  const role = useRole();
  const keeper = (LIST_KEEPERS as readonly string[]).includes(role);
  const hotel = useSession((s) => s.hotels.find((h) => h.code === hotelId) ?? null);
  /* Opened from an empty room on Rooms or the Calendar: that room and night.
     Tonight's is a walk-in; a later night's, a booking of that room. */
  const [search] = useSearchParams();
  const walkRoom = search.get("room");
  const walkDate = search.get("date");
  /* ?walkin=1: a walk-in with no room picked yet, tonight (UXF-16). */
  const walkInAsked = !walkRoom && !walkDate && search.get("walkin") === "1";
  /* "Book this lead" (D27-170): the leads view opens this page with a token. */
  const leadToken = search.get("lead");
  const [campaign, setCampaign] = useState("");

  /* The hotel's defaults (the owner's D27-243 3.1, 3.6): the title, the ID
     and the way an advance is paid start on them. */
  const rules = useCurrentHotel()?.deskRules;
  const [title, setTitle] = useState(rules?.defaultTitle ?? "");
  const [guestName, setGuestName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [returning, setReturning] = useState<{ id: string; name: string } | null>(null);
  /* The guest's own company (D27-371), all optional: with a GSTIN the tax
     invoice is addressed to it, and the guest still pays. */
  const [companyName, setCompanyName] = useState("");
  const [companyGstin, setCompanyGstin] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  /* D27-392: Normal guest or Company guest (GST registered); a company guest
     needs the company's name and GSTIN. */
  const [companyGuest, setCompanyGuest] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  /* Record only (288): shows the hotel's default (Settings > Guest messages)
     until the clerk moves it; null - untouched - is not sent, so the server
     applies the default as it stands, not this tab's copy (audit 10). */
  const [recordOnly, setRecordOnly] = useState<boolean | null>(null);
  const recordOnlyShown = recordOnly ?? rules?.recordOnly === true;
  const [offersAgreed, setOffersAgreed] = useState(false);
  /* A safety practice, not a demographic note: placed away from stairwells
     and service corridors, never announced at the desk. */
  const [singleLady, setSingleLady] = useState(false);
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [pincode, setPincode] = useState("");
  const [country, setCountry] = useState("");
  const [guestId, setGuestId] = useState<GuestId>(() => deskGuestId(rules));
  /* A WALK-IN'S ID BY PHOTO OR SCAN (lane V, 2 December): chosen here, with
     the guest's yes, and sent by Check in now once the booking is made and
     before its check-in. Save booking sends nothing: the check-in asks. */
  const [idChosen, setIdChosen] = useState<ChosenId>(NO_ID_CHOSEN);
  const idPhotos = useIdPhotos();
  /* ⚠ TWO QUESTIONS, TWO FIELDS: the CHANNEL (how it reached us, required -
     the owner, 8 September - and nothing pre-chosen except a walk-in's) and
     the ACCOUNT behind it (optional). */
  const [bookingSourceId, setBookingSourceId] = useState("");
  /* D27-246: a booking site's booking is prepaid there unless the desk
     unticks it (the guest pays at the hotel). */
  const [prepaid, setPrepaid] = useState(true);
  /* Null until picked: a company guest's is then that company (D27-392). */
  const [businessSource, setBusinessSource] = useState<string | null>(null);
  const [marketSegment, setMarketSegment] = useState("");
  const [salesPick, setSalesPick] = useState("");
  const [salesOther, setSalesOther] = useState("");
  const [companyId, setCompanyId] = useState("");
  /* BILL TO COMPANY, WHICH WAY (292, the owner 3 December): nothing chosen
     until the desk chooses, as a charge's category (D27-400 wave 2). */
  const [btcType, setBtcType] = useState<BtcType | "">("");
  /* OVER THE COMPANY'S CREDIT LIMIT (D27-275): the server's sentence, and
     which button was pressed; the owner, an administrator or the GM may
     allow it with a reason. */
  const [overLimit, setOverLimit] = useState<{ reason: string; now: boolean } | null>(null);
  const [allowReason, setAllowReason] = useState("");
  /* Waiting for the hotel holds the room and sends nothing (D27-35). */
  const [waiting, setWaiting] = useState(rules?.defaultGuarantee === "tentative");
  /* D22D-6 (347): a Waiting booking's release and reminder, where the hotel has them on. */
  const [holdAt, setHoldAt] = useState("");
  const [holdDays, setHoldDays] = useState("");
  const holdsOn = waiting && rules?.holdsReleaseOn === true;
  const [expected, setExpected] = useState("");
  const [expectedOut, setExpectedOut] = useState("");
  const [groupName, setGroupName] = useState("");
  /* D8-2: a group booking - the rooms held without guests' names, the
     organiser, and "Host pays all". */
  const [grouped, setGrouped] = useState(false);
  const [organiserName, setOrganiserName] = useState("");
  const [organiserPhone, setOrganiserPhone] = useState("");
  const [organiserEmail, setOrganiserEmail] = useState("");
  const [hostPays, setHostPays] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [seeded, setSeeded] = useState(false);
  const [discountMode, setDiscountMode] = useState<"none" | "hand" | "rupees" | "promotion">("none");
  const [discountPct, setDiscountPct] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [promotionId, setPromotionId] = useState("");
  const [notes, setNotes] = useState("");
  const [specialRequest, setSpecialRequest] = useState("");
  const [advance, setAdvance] = useState("");
  const [advanceBy, setAdvanceBy] = useState(rules?.defaultPaymentMethod ?? "Cash");
  /* ADVANCE, FULL PAYMENT OR BILL TO COMPANY (the owner, 2 and 3 December),
     and the ways after the first when it is paid several ways (Cash ₹500 +
     UPI ₹500). The hotel's default bill-to starts it (192, D27-260 Q1). */
  const [payKind, setPayKind] = useState<PayKind>(rules?.defaultBillTo === "company" ? "company" : "advance");
  const [moreWays, setMoreWays] = useState<WayLine[]>([]);
  /* Which card machine took a card advance (330, release 44 FIN2). */
  const [machine, setMachine] = useState("");
  const [earlyReason, setEarlyReason] = useState("");
  const [waiveEarly, setWaiveEarly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nextKey, setNextKey] = useState(1);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [keeping, setKeeping] = useState<"sales" | null>(null);

  const lead = useQuery({
    queryKey: ["lead-for-booking", hotelId, leadToken],
    queryFn: () => fetchLeadForBooking(hotelId, leadToken ?? ""),
    enabled: !!leadToken,
    staleTime: Infinity,
    /* A 404 is an answer (expired or erased), not a hiccup to retry. */
    retry: false,
  });
  /* The lead's name, phone, channel and campaign, once. A lead expired or
     erased (404) leaves the page blank, with its sentence above. */
  const [leadTaken, setLeadTaken] = useState(false);
  useEffect(() => {
    if (leadTaken || !lead.data) return;
    setGuestName(lead.data.name ?? "");
    setPhone(lead.data.phone ?? "");
    if (lead.data.bookingSourceId) setBookingSourceId(lead.data.bookingSourceId);
    setCampaign(lead.data.campaign ?? "");
    setLeadTaken(true);
  }, [lead.data, leadTaken]);

  const channels = useQuery({
    queryKey: ["booking-sources", hotelId],
    queryFn: () => listBookingSources(hotelId),
  });
  const segments = useQuery({
    queryKey: ["lists", hotelId, "market_segment"],
    queryFn: () => listOf(hotelId, "market_segment"),
  });
  const siteSource = (channels.data ?? []).find((s) => s.id === bookingSourceId)?.kind === "ota";
  const accounts = useQuery({
    queryKey: ["companies", hotelId],
    queryFn: () => listCompanies(hotelId),
  });
  /* The Settings switches (159). Unreadable is not off: {} shows them all. */
  const modules = useQuery({
    queryKey: ["modules", hotelId],
    queryFn: () => getModules(hotelId),
  });
  const show = {
    company: modules.data?.["booking_company"] !== false,
    notes: modules.data?.["booking_notes"] !== false,
    /* D8-2: OFF unless the hotel turned it on - unreadable is off here. */
    groups: modules.data?.["group_bookings"] === true,
  };
  /* Bill to company only where the hotel's Company section is on (D27-372). */
  const billTo = show.company && payKind === "company" ? "company" : "guest";
  /* The company billed, for its GSTIN on file (347's companyGstin): the
     same query Bill to company's picker reads. */
  const billingCompanies = useQuery({
    queryKey: ["billing-companies", hotelId],
    queryFn: () => listBillingCompanies(hotelId),
    enabled: billTo === "company",
  });
  const group = show.groups && grouped;
  /* Host pays all (D8-2): every room's nights on the group's master bill. */
  const hostPaysAll = group && hostPays && billTo !== "company";
  /* D27-392: Companies and agents, for the GSTIN typed and Business source. */
  const companyList = useQuery({
    queryKey: ["company-records", hotelId],
    queryFn: () => listCompanyRecords(hotelId),
    enabled: show.company,
  });
  const sourceChosen = businessSource ?? companyName.trim();
  const salesPeople = useQuery({
    queryKey: ["sales-people", hotelId],
    queryFn: () => listSalesPeople(hotelId),
  });
  const promotions = useQuery({
    queryKey: ["room-promotions", hotelId],
    queryFn: () => listRoomPromotions(hotelId),
  });
  const rooms = useQuery({
    queryKey: ["rooms", hotelId],
    queryFn: () => listAllRooms(hotelId),
  });
  const inventory = useQuery({
    queryKey: ["inventory", hotelId, from, to],
    queryFn: () => getInventory(hotelId, from ?? undefined, to ?? undefined),
  });

  /* The hotel's operating day, not the browser's clock. */
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    if (!from && inventory.data) {
      const start = walkDate ?? inventory.data.from;
      setToday(inventory.data.from);
      setFrom(start);
      setTo(addDays(start, 1));
    }
  }, [from, inventory.data, walkDate]);

  const types = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>();
    for (const c of inventory.data?.cells ?? []) {
      if (!seen.has(c.roomTypeId)) seen.set(c.roomTypeId, { id: c.roomTypeId, name: c.roomType });
    }
    return [...seen.values()];
  }, [inventory.data]);

  /* THE FIRST ROOM IS ALREADY THERE - one click fewer than "Add". A walk-in's
     is the room it was opened from, and its channel the Walk-in source. */
  useEffect(() => {
    if (seeded || types.length === 0 || !today) return;
    if (walkRoom) {
      if (!rooms.data || !channels.data) return;
      const type = types.find((t) => t.name === rooms.data.find((r) => r.number === walkRoom)?.type);
      setLines([newLine(type?.id ?? types[0]!.id, 0, type ? walkRoom : "")]);
      /* The Walk-in source only for tonight (D27-163): a later night's
         booking came some other way, and nothing else is pre-chosen. */
      const walkIn = channels.data.find((s) => s.kind === "walk_in" && s.isActive);
      if (walkIn && walkDate === today) setBookingSourceId(walkIn.id);
    } else {
      /* Walk-ins' New walk-in (UXF-16): tonight, the Walk-in source, no room yet. */
      if (walkInAsked && !channels.data) return;
      setLines([newLine(types[0]!.id, 0)]);
      const walkIn = channels.data?.find((s) => s.kind === "walk_in" && s.isActive);
      if (walkInAsked && walkIn) setBookingSourceId(walkIn.id);
    }
    setSeeded(true);
  }, [seeded, types, today, walkRoom, walkDate, walkInAsked, rooms.data, channels.data]);

  const isWalkIn = (!!walkRoom && walkDate === today) || walkInAsked;

  /* MORE DETAILS, from Quick booking (lane Q): everything typed there, filled
     in once over the page's own start. Router state, never the address: it
     holds a name and a phone (PAT-12). */
  const carry = (useLocation().state as { quick?: QuickCarry } | null)?.quick ?? null;
  const [carried, setCarried] = useState(false);
  useEffect(() => {
    if (carried || !carry || !seeded) return;
    setFrom(carry.from); setTo(carry.to);
    setLines([{ ...carry.line, key: 0 }]);
    setGuestName(carry.guestName); setPhone(carry.phone); setEmail(carry.email); setReturning(carry.returning);
    setCompanyGuest(carry.companyGuest);
    setRecordOnly(carry.recordOnly);
    setCompanyName(carry.company.name); setCompanyGstin(carry.company.gstin); setCompanyAddress(carry.company.address);
    if (carry.bookingSourceId) setBookingSourceId(carry.bookingSourceId);
    if (carry.payKind !== "none") {
      setPayKind(carry.payKind); setAdvance(carry.advance); setAdvanceBy(carry.advanceBy); setMoreWays(carry.moreWays);
      setCompanyId(carry.companyId); setBtcType(carry.btcType);
    }
    setCarried(true);
  }, [carried, carry, seeded]);

  /* FROM AN ALLOTMENT OR THE WAITLIST (D27-383 item 8): the page opened
     with ?allotment= (an allotment's Book button) or ?waitlist= (an entry's
     Book), filled in once from it. The server checks the allotment again. */
  const allotmentId = search.get("allotment");
  const waitlistId = search.get("waitlist");
  const allotment = useQuery({
    queryKey: ["allotment", hotelId, allotmentId],
    queryFn: () => getAllotment(hotelId, allotmentId ?? ""),
    enabled: !!allotmentId,
  });
  const waitlisted = useQuery({
    queryKey: ["waitlist", hotelId],
    queryFn: () => listWaitlist(hotelId),
    enabled: !!waitlistId,
  });
  const entry = waitlisted.data?.entries.find((e) => e.id === waitlistId) ?? null;
  /* What this booking is made from; cleared by "New booking" (reset). */
  const [madeFrom, setMadeFrom] = useState<{ allotmentId?: string; waitlistId?: string } | null>(null);
  const [waitlisting, setWaitlisting] = useState(false);
  const [waitlistType, setWaitlistType] = useState("");
  const mayBook = can(role, "create", "reservation");
  useEffect(() => {
    if (madeFrom || !seeded) return;
    const a = allotment.data;
    if (a) {
      const night = a.nights.find((n) => !n.released && n.held > 0 && n.night >= a.today)?.night ?? a.firstNight;
      setFrom(night); setTo(addDays(night, 1));
      setLines([newLine(a.roomTypeId, 0)]);
      setPayKind("company"); setCompanyId(a.companyId);
      setMadeFrom({ allotmentId: a.id });
    } else if (entry) {
      setGuestName(entry.guestName); setPhone(entry.phone ?? "");
      setFrom(entry.arrival); setTo(entry.departure);
      setLines([newLine(entry.roomTypeId, 0)]);
      if (entry.note) setNotes(entry.note);
      setMadeFrom({ waitlistId: entry.id });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [madeFrom, seeded, allotment.data, entry]);
  const pickup = madeFrom?.allotmentId && allotment.data ? allotment.data : null;

  const leftFor = (roomTypeId: string) => {
    /* Taken from an allotment: what it still holds on the fewest night. */
    if (pickup && roomTypeId === pickup.roomTypeId) {
      const held = pickup.nights.filter((n) => n.night >= (from ?? "") && n.night < (to ?? ""));
      return held.length ? Math.min(...held.map((n) => (n.released ? 0 : n.held))) : 0;
    }
    const cells = (inventory.data?.cells ?? []).filter((c) => c.roomTypeId === roomTypeId
      && c.date >= (from ?? "") && c.date < (to ?? ""));
    if (cells.length === 0) return null;
    return Math.min(...cells.map((c) => c.available));
  };

  const nights = from && to ? nightsBetween(from, to) : 0;
  /* A DAY USE (the owner's D27-227, D27-229): out the day it comes. Its price
     is typed on every booking - the night's tariff is never asked for it. */
  const dayUse = !!from && from === to;
  /* THE HOTEL'S OPTION (the owner's D7-1, 301): off, no day use is offered;
     on, it is booked from an hour to an hour - the expected check-in and
     check-out, required. The server refuses either way. */
  const dayUseOn = rules?.dayUseOn === true;
  const hoursProblem = !dayUse ? null
    : !expected || !expectedOut ? "Type the day use's hours, from and to."
    : expectedOut <= expected ? `The day use ends after it starts: ${expectedOut} is not after ${expected}.`
    : null;

  /* ── The discount in force ─────────────────────────────────────── */
  const promotion = (promotions.data ?? []).find((p) => p.id === promotionId) ?? null;
  const handPct = Number(discountPct);
  const pct = discountMode === "hand" && Number.isFinite(handPct) && handPct > 0
    ? handPct
    : discountMode === "promotion" && promotion ? promotion.percent ?? 0 : 0;
  /* ₹ OFF EACH NIGHT (191, the owner's D27-259 Q4): by hand up to the cap's
     share of the night with a reason, or a promotion in rupees. */
  const rupeesOff = discountMode === "rupees" && handPct > 0 ? handPct
    : discountMode === "promotion" && promotion ? promotion.amount ?? 0 : 0;
  const discounted = (rate: number) => Math.max(0, afterDiscount(rate, pct) - rupeesOff);
  const discountProblem =
    discountMode === "rupees" && discountPct.trim() !== ""
      ? !(handPct > 0) ? "A discount in rupees is above ₹0."
        : !discountReason.trim() ? "Say why the discount is given." : null
    : discountMode === "hand" && discountPct.trim() !== ""
      ? !(handPct > 0) ? "A discount is a percentage above 0."
        : handPct > FREEHAND_CAP
          ? `Over ${FREEHAND_CAP}% only through a named promotion.`
          : !discountReason.trim() ? "Say why the discount is given." : null
      : discountMode === "promotion" && !promotion ? "Choose the promotion." : null;

  /* ── What each line will cost: one calculation (bookingPrice.ts) ── */
  /* A company named on the booking prices it by its contract in force on
     arrival (D27-184). */
  const contractOf = show.company && billTo === "company" ? companyId : "";
  const { tariffs, splits, quotes, byContract, inclusive, inclusiveNote } =
    useQuotes({ hotelId, from, to, dayUse, lines, contractOf, discounted });

  const addLine = () => {
    const first = types[0];
    if (!first) return;
    setLines((ls) => [...ls, newLine(first.id, nextKey)]);
    setNextKey((k) => k + 1);
  };

  const totalRooms = lines.reduce((n, l) => n + l.rooms, 0);
  const salesPerson = salesPick === OTHER ? salesOther.trim() : salesPick;
  const arrivesToday = from !== null && from === today;
  /* Shown for an Indian guest's "Photo or scan", and as a foreign guest's
     extra; sent only when shown, chosen and agreed to. */
  const idFrom = (idWayOf(guestId, idPhotos) === "photo" || guestId.nationality.trim().toUpperCase() !== "IN")
    && Boolean(idChosen.front && idChosen.agreed);
  const idPhoto = idPhotos && arrivesToday ? {
    ...idPhotos, kept: idPhotos.on && idFrom,
    boxes: <ChooseIdPhoto value={idChosen} onChange={setIdChosen} disabled={saving} />,
  } : undefined;
  const idState = guestIdState(guestId, today ?? "", idPhoto, rules?.newGuestIdRules === true);

  /* ── Check in now: asked of front desk's own doors ─────────────── */
  const first = lines[0];
  const firstType = types.find((t) => t.id === first?.roomTypeId)?.name ?? "";
  const oneToday = arrivesToday && totalRooms === 1 && !waiting;
  const checkRooms = useQuery({
    queryKey: ["assignable", hotelId, firstType, today],
    queryFn: () => assignableRooms(hotelId, firstType, today ?? ""),
    enabled: oneToday && !!firstType,
  });
  /* DU-1 (D14-30): a day use at or after its booked From is never early. */
  const dayUseFrom = dayUse && expected ? expected : null;
  const early = useQuery({
    queryKey: ["early-checkin", hotelId, dayUseFrom],
    queryFn: () => earlyArrival(hotelId, dayUseFrom),
    enabled: oneToday,
  });
  const isEarly = oneToday && (early.data?.isEarly ?? false);
  const picked = checkRooms.data?.find((r) => r.number === first?.room);

  const ways = [{ method: advanceBy, amount: advance }, ...moreWays];
  /* "1,500" is 1500 (D27-400 wave 2, the money boxes' one reader). */
  const advanceRead = parseAmount(advance);
  /* The advance box shows: not with Host pays all, nor the entire bill to the
     company (292). A hidden box takes no advance, as Quick booking. */
  const paying = !hostPaysAll && (billTo === "guest" || btcType === "room" || btcType === "room_travel");
  const advanceAmount = !paying ? null : moreWays.length ? waysTotal(ways) : advance.trim() === "" ? null : advanceRead;
  /* No hold on cash (D27-200): the taker's drawer opens by itself on the
     first cash after the night audit, so the payment door never refuses it. */
  const advanceProblem = !paying ? null : moreWays.length ? waysProblem(ways)
    : advance.trim() !== "" && !(advanceRead !== null && advanceRead > 0)
    ? "An advance is an amount above 0." : null;
  /* FULL PAYMENT is the booking's total as the summary shows it, tax in; not
     known (a room unpriced, no tax rule), nothing is filled in (no default). */
  const total = bookingBill(nights, dayUse, lines, quotes).bill;

  /* RULE 6: a button that cannot be used says why, under it. */
  /* THE HOTEL'S REQUIRED FIELDS (192, D27-260 Q2), said before Save; the
     server refuses them too. A walk-in's source reads the walk-in list
     (347, D22D-7); an older server sends none, and the booking list stands. */
  const walkInSource = (channels.data ?? []).find((s) => s.id === bookingSourceId)?.kind === "walk_in";
  const requiredList = (walkInSource ? rules?.requiredWalkInFields : undefined) ?? rules?.requiredBookingFields ?? [];
  const billCompany = billingCompanies.data?.find((c) => c.id === companyId);
  const required: Record<string, [string, string]> = {
    title: ["The title", title], expectedDeparture: ["The expected departure time", expectedOut],
    company: ["The company", companyGuest ? companyName : billTo === "company" ? companyId : ""],
    companyGstin: ["The company's GSTIN", billTo === "company" && companyId && !billCompany?.gstin ? "" : "-"],
    phone: ["The phone number", phone], email: ["The email", email],
    nationality: ["The nationality", guestId.nationality], address: ["The address", addressLine],
    expectedArrival: ["The expected arrival time", expected], marketSegment: ["The market segment", marketSegment],
    businessSource: ["The business source", sourceChosen], salesPerson: ["The sales person", salesPerson],
  };
  /* D27-392: a normal guest is never asked a business source. */
  const isRequired = (k: string) => requiredList.includes(k);
  const need = (k: string) => isRequired(k) && (k !== "businessSource" || companyGuest)
    && !required[k]?.[1]?.trim() ? `${required[k]![0]} is needed for a booking at this hotel.` : null;

  /* BESIDE THE FIELD, ONCE TOUCHED (UXF-06, PAT-22): each box's own problem
     under it once the clerk has left it, or once they press the reason
     under the buttons - never while the first digits are still being typed.
     The reason under the buttons stays, the first of them. */
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [tried, setTried] = useState(false);
  const leave = (k: string) => () => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  const problem = {
    name: !guestName.trim() ? "Type the guest's name." : null,
    phone: need("phone") ?? phoneProblem(phone),
    email: need("email") ?? emailProblem(email),
    gstin: !companyGstin.trim() ? "Type the company's GSTIN." : gstinProblem(companyGstin),
    companyName: !companyName.trim() ? "Type the company's name." : null,
    source: !bookingSourceId ? "Choose the booking source." : null,
    billCompany: billTo === "company" && !companyId ? "Choose the company." : null,
    btcType: billTo === "company" && !btcType ? "Choose what the company pays." : null,
    salesOther: salesPick === OTHER && !salesOther.trim() ? "Type the sales person's name." : null,
    address: need("address"), expectedArrival: need("expectedArrival"),
    marketSegment: need("marketSegment"), businessSource: need("businessSource"), salesPerson: need("salesPerson"),
    title: need("title"), expectedDeparture: need("expectedDeparture"),
    company: need("company") ?? need("companyGstin"),
    advance: advanceProblem,
  };
  const said = (k: keyof typeof problem) =>
    (tried || touched.has(k)) && problem[k] ? problem[k]! : undefined;
  /* SECTIONS OPEN THEMSELVES (UXF-07) for a field the hotel requires, or
     one whose problem is showing. */
  const openMore = isRequired("address") || !!said("address");
  const openDetails = ["expectedArrival", "marketSegment", "salesPerson"].some(isRequired)
    || (companyGuest && isRequired("businessSource"))
    || !!(said("salesOther") ?? said("marketSegment") ?? said("expectedArrival") ?? said("salesPerson") ?? discountProblem);
  const showProblems = () => {
    setTried(true);
    /* After the folds have opened: the first box in trouble, in view. */
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>("[data-booking-form] [aria-invalid='true']");
      first?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      first?.focus({ preventScroll: true });
    });
  };

  /* Every problem, in the order the line under the buttons names them: the
     first is said, and the count when there are more ("3 things to fix",
     UXF-06's summary). */
  const fixes = [
    !guestName.trim() ? "Type the guest's name." : null,
    /* X-2 (round D): the server's own phone and email rules, said first. */
    ...requiredList.map(need),
    phoneProblem(phone), emailProblem(email),
    ...(show.company && companyGuest
      ? [!companyName.trim() ? "Type the company's name."
        : !companyGstin.trim() ? "Type the company's GSTIN." : gstinProblem(companyGstin)]
      : []),
    !bookingSourceId ? "Choose the booking source." : null,
    lines.length === 0 ? "Add a room." : null,
    group && totalRooms < 2 ? "A group booking is two rooms or more." : null,
    group ? phoneProblem(organiserPhone) : null,
    group ? emailProblem(organiserEmail) : null,
    dayUse && !dayUseOn ? "Day use is off at this hotel: the departure is after the arrival." : null,
    hoursProblem,
    dayUse && lines.some((l) => !l.comp && !(Number(l.rate) > 0)) ? "Type the day-use price." : null,
    discountProblem,
    billTo === "company" && !companyId ? "Choose the company." : null,
    billTo === "company" && !btcType ? "Choose what the company pays." : null,
    salesPick === OTHER && !salesOther.trim() ? "Type the sales person's name." : null,
    ...lines.map((l, i) => {
      const s = splits[i]?.data;
      return inclusive(l, i) && !l.comp && s && !s.ok ? s.reason : null;
    }),
    advanceProblem,
  ].filter((r): r is string => !!r);
  const saveReason = fixes[0] ?? null;
  /* The rooms a save gives (D27-163): none while waiting for the hotel. */
  const givenRooms = waiting ? [] : lines.filter((l) => l.rooms === 1 && l.room).map((l) => l.room);
  const checkInReason =
    waiting ? "A booking waiting for the hotel is checked in once it is confirmed."
      : !arrivesToday ? "Check in now is for an arrival today."
        : totalRooms !== 1
          ? "One room at a time: save the booking, then check each room in from Arrivals."
          : !first?.room ? "Pick a room."
            : checkRooms.isError ? "The rooms could not be read. Try again."
              : !picked ? "Checking the room…"
                : !picked.allowed ? `Room ${picked.number}: ${picked.reason}`
                  /* The server refuses a photo with no ID type, after the booking is made. */
                  : idPhoto?.kept && rules?.newGuestIdRules && !idChosen.document ? "Choose which ID the photo is of."
                  : idState.blocked
                    ?? (isEarly && !earlyReason.trim() ? "Say why the room is given early." : null);

  const reset = () => {
    setBooked(null);
    setTitle(rules?.defaultTitle ?? ""); setGuestName(""); setPhone(""); setEmail(""); setReturning(null);
    setCompanyName(""); setCompanyGstin(""); setCompanyAddress(""); setCompanyGuest(false);
    setWhatsapp(false); setRecordOnly(null); setOffersAgreed(false); setSingleLady(false);
    setAddressLine(""); setCity(""); setStateName(""); setPincode(""); setCountry("");
    setGuestId(deskGuestId(rules)); setIdChosen(NO_ID_CHOSEN);
    setBookingSourceId(""); setBusinessSource(null); setMarketSegment("");
    setSalesPick(""); setSalesOther(""); setCompanyId(""); setBtcType("");
    setWaiting(rules?.defaultGuarantee === "tentative"); setHoldAt(""); setHoldDays(""); setExpected(""); setExpectedOut(""); setGroupName("");
    setGrouped(false); setOrganiserName(""); setOrganiserPhone(""); setOrganiserEmail(""); setHostPays(false);
    setLines([]); setSeeded(false); setDiscountMode("none"); setDiscountPct(""); setDiscountReason("");
    setPromotionId(""); setNotes(""); setAdvance(""); setAdvanceBy(rules?.defaultPaymentMethod ?? "Cash"); setPrepaid(true);
    setPayKind(rules?.defaultBillTo === "company" ? "company" : "advance"); setMoreWays([]);
    setEarlyReason(""); setWaiveEarly(false); setCampaign("");
    setTouched(new Set()); setTried(false);
    /* Not from the allotment or the entry any more, and not filled from them again. */
    setMadeFrom({});
    if (today) { setFrom(today); setTo(addDays(today, 1)); }
  };

  const submit = async (now: boolean, overLimitReason?: string) => {
    if (!from || !to || !today) return;
    setSaving(true);
    setOverLimit(null);
    const res = await createBooking(hotelId, {
      ...(overLimitReason ? { overLimitReason } : {}),
      guestName: guestName.trim(),
      phone: phone.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
      bookingSourceId,
      ...(siteSource ? { prepaidOnSite: prepaid } : {}),
      ...(companyGuest && sourceChosen ? { businessSource: sourceChosen } : {}),
      ...(marketSegment ? { marketSegment } : {}),
      ...(salesPerson ? { salesPerson } : {}),
      ...(expected ? { expectedArrival: expected } : {}),
      ...(expectedOut ? { expectedDeparture: expectedOut } : {}),
      checkIn: from, checkOut: to,
      ...(groupName.trim() ? { groupName: groupName.trim() } : {}),
      ...(returning ? { guestId: returning.id } : {}),
      whatsappAgreed: whatsapp,
      ...(recordOnly !== null ? { messagesOff: recordOnly } : {}),
      offersAgreed,
      tentative: waiting,
      ...(holdsOn && holdAt ? { holdReleaseAt: holdAt, ...(holdDays.trim() ? { holdRemindDays: Number(holdDays) } : {}) } : {}),
      ...(billTo === "company" && companyId ? { companyId, ...(btcType ? { btcType } : {}) } : {}),
      ...(discountMode === "hand" && discountPct.trim()
        ? { discount: { percent: handPct, reason: discountReason.trim() } } : {}),
      ...(discountMode === "rupees" && discountPct.trim()
        ? { discount: { amount: handPct, reason: discountReason.trim() } } : {}),
      ...(discountMode === "promotion" && promotionId ? { discount: { promotionId } } : {}),
      ...(title ? { title } : {}),
      ...(guestId.nationality.trim() ? { nationality: guestId.nationality.trim() } : {}),
      address: {
        addressLine: addressLine.trim(), city: city.trim(), state: stateName.trim(),
        pincode: pincode.trim(), country: country.trim(),
      },
      ...(show.notes && notes.trim() ? { notes: notes.trim() } : {}),
      ...(specialRequest.trim() ? { specialRequest: specialRequest.trim() } : {}),
      ...(singleLady ? { isSingleLady: true } : {}),
      ...(campaign ? { campaign } : {}),
      /* D27-383 item 8: taken from an allotment; for a waitlist entry. */
      ...(madeFrom?.allotmentId ? { allotmentId: madeFrom.allotmentId } : {}),
      ...(madeFrom?.waitlistId ? { waitlistId: madeFrom.waitlistId } : {}),
      /* D8-2: the rooms after the first wait for their guests' names. */
      ...(group ? {
        unnamedRooms: true,
        ...(organiserName.trim() ? { organiserName: organiserName.trim() } : {}),
        ...(organiserPhone.trim() ? { organiserPhone: organiserPhone.trim() } : {}),
        ...(organiserEmail.trim() ? { organiserEmail: organiserEmail.trim() } : {}),
        ...(hostPaysAll ? { hostPays: true } : {}),
      } : {}),
      ...(show.company && companyGuest
        ? { guestCompany: { name: companyName.trim(), gstin: companyGstin.trim(), address: companyAddress.trim() } }
        : {}),
      lines: lines.map((l, i) => ({
        roomTypeId: l.roomTypeId, mealPlan: l.mealPlan,
        adults: l.adults, children: l.children, rooms: l.rooms,
        ...(l.comp ? { complimentary: true } : {}),
        ...(l.comp || l.rate.trim() === "" ? {} : { agreedRate: Number(l.rate) }),
        ...(!l.comp && inclusive(l, i) ? { rateIncludesGst: true } : {}),
      })),
    });

    if (!res.ok) {
      setSaving(false);
      /* Over the credit limit: said under the buttons, with the allow. */
      if (res.needs === "credit-limit") return setOverLimit({ reason: res.reason, now });
      /* The server's sentence: the unpriced party, the rule a gift or a
         discount broke. Nothing was written. */
      return toast.error("Not booked", res.reason);
    }

    const lead = res.bookings[0];
    const assigned: Booked["assigned"] = {};

    /* The advance on the first room's bill, held as credit. FIRST (the
       owner's D27-328 (3)): with "Advance before check-in" on, the check-in
       below refused a guest whose advance was typed here and not yet taken. */
    let advanceTaken: Booked["advance"];
    if (advanceAmount !== null && lead?.id) {
      const p = await settle(hotelId, lead.id, {
        ...waysPayload(ways), businessDate: today, heldAsCredit: true, ...cardMachinePayload(machine),
      }, crypto.randomUUID());
      advanceTaken = p.ok
        /* QB-1 (D14-30): the guest's own share only - with a company
           billed the booking's total is the company's, so no Balance. */
        ? { amount: advanceAmount, total: billTo === "company" ? null : total, ...(moreWays.length ? { ways: waysWords(ways) } : {}) }
        : { failed: p.reason ?? "Not taken." };
    }

    /* CHECK IN NOW goes through front desk's own check-in, which gives the
       room itself: the ID, Form III and the early arrival are asked there. */
    let checkedIn: Booked["checkedIn"];
    if (now && lead?.id && first) {
      /* The ID's photo or scan first, as the booker's: the check-in then
         takes its type alone for an Indian guest (the server's rule). */
      const photoKept = Boolean(idPhoto?.kept);
      const notSent = photoKept
        ? await sendIdPhoto(hotelId, lead.id, idChosen).then(() => null, (e: Error) => e.message) : null;
      const c = notSent ? { ok: false as const, reason: `The ID photo was not added: ${notSent}` }
        : await checkIn(hotelId, lead.id, {
          roomNumber: first.room, adults: first.adults, children: first.children,
          ratePlan: first.mealPlan, ...guestIdPayload(guestId, photoKept), businessDate: today,
          earlyReason, waiveEarly, offersAgreed,
        });
      checkedIn = c.ok ? { room: first.room } : { failed: c.reason ?? "Refused." };
      if (c.ok) assigned[lead.reference] = { room: first.room };
    }

    /* A PICKED ROOM IS KEPT (D27-163), through the assign the Calendar's
       Assign room uses - the same refusals, in its words. */
    let at = 0;
    for (const l of lines) {
      const made = res.bookings[at];
      if (l.rooms === 1 && l.room && !waiting && made?.id && !assigned[made.reference]) {
        const a = await assignRoom(hotelId, made.id, l.room);
        assigned[made.reference] = a.ok ? { room: a.room } : { failed: a.reason };
      }
      at += l.rooms;
    }

    setSaving(false);
    void qc.invalidateQueries();
    setBooked({
      guest: res.guest, groupId: res.groupId, bookings: res.bookings,
      waiting, assigned, arrivesToday, checkedIn, advance: advanceTaken,
    });
  };

  if (inventory.isLoading || !from || !to) {
    return (
      <Page>
        <PageHeader title="New booking" description="Loading…" />
        <Skeleton className="h-80" />
      </Page>
    );
  }

  if (booked) {
    return (
      <Page>
        <PageHeader title="New booking"
          description="One guest, one set of nights. Save it, give it a room, or check them in." />
        <BookedCard hotelId={hotelId} booked={booked} today={today ?? ""} onAnother={reset}
          {...(booked.arrivesToday ? { guestId } : {})} />
      </Page>
    );
  }

  const setLine = (key: number, next: Line) =>
    setLines((ls) => ls.map((l) => (l.key === key ? next : l)));
  /* Half-typed: leaving asks first (PAT-15). The rooms and dates alone
     are not, since a link from the Calendar fills them in. */
  const typed = [guestName, phone, email, companyName, groupName, organiserName, organiserPhone, organiserEmail, notes, specialRequest, advance]
    .some((v) => v.trim() !== "");

  return (
    <Page>
      <LeaveGuard when={typed && !saving} />
      <PageHeader
        title="New booking"
        description={isWalkIn
          ? walkRoom ? `A walk-in into room ${walkRoom}. Check them in, or save the booking.`
            : "A walk-in, tonight. Pick their room, then check them in, or save the booking."
          : "One guest, one set of nights. Save it, give it a room, or check them in."}
      />
      {lead.error && (
        <p className="mb-3 text-sm text-warning-dark" data-lead-gone>{lead.error.message}</p>
      )}
      {/* D27-383 item 8: what this booking is taken from. */}
      {pickup && (
        <p className="mb-3 text-sm text-grey-700" data-from-allotment>
          From the allotment of <b>{pickup.companyName}</b>: {pickup.roomType},{" "}
          {dateShort(pickup.firstNight)} to {dateShort(pickup.lastNight)}, under &ldquo;{pickup.contractName}&rdquo;.
          Booked for the company at the contract&rsquo;s rate; the count beside the room is what it still holds.
        </p>
      )}
      {madeFrom?.waitlistId && entry && (
        <p className="mb-3 text-sm text-grey-700" data-from-waitlist>
          For <b>{entry.guestName}</b>, on the waitlist since {dateShort(entry.createdAt)}. Saving the booking takes them off it.
        </p>
      )}
      {(allotment.error || (waitlistId && waitlisted.data && !entry)) && !madeFrom && (
        <p className="mb-3 text-sm text-warning-dark">
          {allotment.error ? "That allotment is not held any more." : "That guest is no longer on the waitlist."}
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]" data-booking-form>
        <div className="space-y-3">
          <Card>
            <CardHeader title="Guest" />
            <CardBody className="space-y-4">
              {/* D27-371: Salutation beside Full name; the hotel's default
                  salutation fills in (D27-243). */}
              <div className="grid gap-3 grid-cols-[6.5rem_minmax(0,1fr)]">
                <Field label="Salutation" required={isRequired("title")} error={said("title")}>
                  {(f) => (
                    <NativeSelect {...fieldProps(f)} value={title} onBlur={leave("title")}
                      onChange={(e) => setTitle(e.target.value)} className="h-12 text-base">
                      <option value="">None</option>
                      {TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </NativeSelect>
                  )}
                </Field>
                <Field label="Full name" required error={said("name")}>
                  {(f) => (
                    <Input {...fieldProps(f)} value={guestName} autoFocus={!!walkRoom || walkInAsked} maxLength={120}
                      onChange={(e) => setGuestName(e.target.value)} onBlur={leave("name")}
                      placeholder="Anil Sharma" className="h-12 text-base" />
                  )}
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Phone" hint="Needed for online check-in and WhatsApp."
                  required={isRequired("phone")} error={said("phone")}>
                  {(f) => (
                    <Input {...fieldProps(f)} value={phone} type="tel"
                      onChange={(e) => { setPhone(e.target.value); setReturning(null); }} onBlur={leave("phone")}
                      className="h-12 text-base" />
                  )}
                </Field>
                <Field label="Email" required={isRequired("email")} error={said("email")}>
                  {(f) => (
                    <Input {...fieldProps(f)} value={email} type="email" onBlur={leave("email")}
                      onChange={(e) => { setEmail(e.target.value); setReturning(null); }}
                      className="h-12 text-base" />
                  )}
                </Field>
              </div>
              <ReturningGuest hotelId={hotelId} phone={phone} email={email}
                chosen={returning} onChoose={setReturning}
                {...(show.company ? { onUseCompany: (c: { name: string | null; gstin: string | null; address: string | null }) => {
                  setCompanyName(c.name ?? ""); setCompanyGstin(c.gstin ?? ""); setCompanyAddress(c.address ?? "");
                  setCompanyGuest(true);
                } } : {})} />
              {/* D27-371: the guest's own company. With a GSTIN the tax invoice
                  is made out to it; the guest still pays. D27-372: the Company
                  section switched off hides it too. D27-392: only for a company
                  guest, its name and GSTIN required; one not on Companies and
                  agents is added to it when the booking saves. */}
              {show.company && <>
              <Field label="The guest">
                {() => (
                  <Segmented value={companyGuest ? "company" : "normal"}
                    onChange={(v) => setCompanyGuest(v === "company")}
                    options={[
                      { value: "normal", label: "Normal guest" },
                      /* Short on a phone: the toggle does not wrap. */
                      { value: "company", label: <>Company guest<span className="max-sm:hidden"> (GST registered)</span></> },
                    ]} />
                )}
              </Field>
              {companyGuest && (
                <GuestCompanyFields hotelId={hotelId}
                  value={{ name: companyName, gstin: companyGstin, address: companyAddress }}
                  onChange={(c) => { setCompanyName(c.name); setCompanyGstin(c.gstin); setCompanyAddress(c.address); }}
                  errors={{ gstin: said("gstin"), name: said("companyName") ?? said("company") }}
                  onLeave={(box) => leave(box === "name" ? "companyName" : "gstin")()} />
              )}
              </>}
              {/* D27-176: WhatsApp stays in sight (vouchers and the check-in
                  code need it); offers and the single-lady tick fold away. */}
              <Switch checked={whatsapp} onCheckedChange={setWhatsapp}
                label="Guest agreed to WhatsApp"
                description="Ask them. Unticked, messages go by email if there is one, else not at all." />
              <Switch checked={recordOnlyShown} onCheckedChange={setRecordOnly}
                label="Send nothing to the guest (record only)"
                description="Just recording it: no voucher, check-in link or invoice goes by itself." />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Stay"
              actions={
                <Button variant="secondary" className="h-11" onClick={addLine}
                  disabled={types.length === 0}>
                  <Plus className="size-4" /> Another room
                </Button>
              }
            />
            <CardBody className="space-y-4">
              {/* D7-1: offered only where the hotel switched day use on. */}
              {dayUseOn && (
                <Field label="Booked for">
                  {() => (
                    <Segmented value={dayUse ? "day" : "nights"}
                      onChange={(v) => { if (from) setTo(v === "day" ? from : addDays(from, 1)); }}
                      options={[{ value: "nights", label: "Nights" }, { value: "day", label: "Day use" }]} />
                  )}
                </Field>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={dayUse ? "Date" : "Arrival"}
                  {...(dayUse ? { hint: "In and out the same day. Type the day's price; it is charged at check-in." } : {})}>
                  {(f) => (
                    <Input {...fieldProps(f)} type="date" value={from}
                      onChange={(e) => {
                        const v = e.target.value;
                        setFrom(v);
                        /* A day use moves with its day; a stay keeps a night. */
                        if (dayUse) setTo(v);
                        else if (to <= v) setTo(addDays(v, 1));
                      }}
                      className="h-12 text-base" />
                  )}
                </Field>
                {dayUse ? (
                  <div className="grid grid-cols-2 gap-3" data-day-use-hours>
                    <Field label="From" required error={tried ? hoursProblem ?? undefined : undefined}>
                      {(f) => (
                        <Input {...fieldProps(f)} type="time" value={expected}
                          onChange={(e) => setExpected(e.target.value)} className="h-12 text-base" />
                      )}
                    </Field>
                    <Field label="To" required>
                      {(f) => (
                        <Input {...fieldProps(f)} type="time" value={expectedOut}
                          onChange={(e) => setExpectedOut(e.target.value)} className="h-12 text-base" />
                      )}
                    </Field>
                  </div>
                ) : (
                  <Field label="Departure"
                    hint={nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}`
                      : "The night of departure is not charged."}>
                    {(f) => (
                      <Input {...fieldProps(f)} type="date" value={to}
                        min={from ? addDays(from, 1) : undefined}
                        onChange={(e) => setTo(e.target.value)} className="h-12 text-base" />
                    )}
                  </Field>
                )}
              </div>
              <Field label="Booking source" required error={said("source")}
                hint="How it reached us. It cannot be filled in later.">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={bookingSourceId} onBlur={leave("source")}
                    onChange={(e) => setBookingSourceId(e.target.value)} className="h-12 text-base">
                    {/* The blank is not an answer: a list that opens on Agoda
                        gets Agoda on bookings from anywhere. */}
                    <option value="">Choose one…</option>
                    {(channels.data ?? []).filter((s) => s.isActive).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              {siteSource && (
                <Switch checked={prepaid} onCheckedChange={setPrepaid}
                  label="Prepaid on the booking site"
                  description="Untick when the guest pays at the hotel: the advance before check-in is then asked." />
              )}
              {/* D8-2: only where the hotel turned Group bookings on. */}
              {show.groups && (
                <Switch checked={grouped} onCheckedChange={setGrouped}
                  label="Group booking"
                  description="Many rooms held without guests' names. Every room reads Guest 1, Guest 2 and so on, and is named, given a room and checked in on the group's page. The booker is the group's contact." />
              )}
              {(totalRooms > 1 || group) && (
                <Field label="Group name"
                  hint="More than one room becomes a group. Left empty, it is named after the guest.">
                  {(f) => (
                    <Input {...fieldProps(f)} value={groupName} placeholder="Sharma Wedding, March"
                      onChange={(e) => setGroupName(e.target.value)} className="h-12 text-base" />
                  )}
                </Field>
              )}
              {group && <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Organiser or leader" hint="Optional. Left empty, the booker.">
                    {(f) => (
                      <Input {...fieldProps(f)} value={organiserName} maxLength={120}
                        onChange={(e) => setOrganiserName(e.target.value)} className="h-12 text-base" />
                    )}
                  </Field>
                  <Field label="Organiser's phone" hint="Optional. The contact of the rooms not named yet; left empty, the booker's phone."
                    error={organiserPhone.trim() ? phoneProblem(organiserPhone) ?? undefined : undefined}>
                    {(f) => (
                      <Input {...fieldProps(f)} value={organiserPhone} inputMode="tel"
                        onChange={(e) => setOrganiserPhone(e.target.value)} className="h-12 text-base" />
                    )}
                  </Field>
                  {/* D14-34: the voucher goes by email too while room 1 is unnamed. */}
                  <Field label="Organiser's email" hint="Optional. The voucher goes to it until room 1 is named; left empty, the booker's email."
                    error={organiserEmail.trim() ? emailProblem(organiserEmail) ?? undefined : undefined}>
                    {(f) => (
                      <Input {...fieldProps(f)} value={organiserEmail} type="email"
                        onChange={(e) => setOrganiserEmail(e.target.value)} className="h-12 text-base" />
                    )}
                  </Field>
                </div>
                <Field label="Who pays">
                  {() => (
                    <div data-group-pays>
                      <Segmented<"host" | "own" | "company">
                        value={billTo === "company" ? "company" : hostPays ? "host" : "own"}
                        className="flex-wrap"
                        onChange={(w) => {
                          setHostPays(w === "host");
                          if (w === "company") setPayKind("company");
                          else if (payKind === "company") setPayKind("advance");
                          /* The host's advance is taken on the group's page, on the host's bill. */
                          if (w === "host") { setAdvance(""); setMoreWays([]); }
                        }}
                        options={[
                          { value: "host", label: "Host pays all" },
                          { value: "own", label: "Each room its own" },
                          ...(show.company ? [{ value: "company" as const, label: "Bill to company" }] : []),
                        ]} />
                    </div>
                  )}
                </Field>
              </>}
              <div className="divide-y divide-grey-100">
                {lines.map((line, i) => (
                  <RoomLine
                    key={line.key}
                    line={line}
                    quote={quotes[i]!}
                    pricing={tariffs[i]?.isLoading ?? false}
                    nights={nights}
                    dayUse={dayUse}
                    types={types}
                    left={leftFor(line.roomTypeId)}
                    mayGive={keeper}
                    inclusiveNote={inclusiveNote(line, i)}
                    contractRate={byContract(line, i)}
                    waiting={waiting}
                    removable={lines.length > 1}
                    rooms={(rooms.data ?? []).filter((r) =>
                      r.type === types.find((t) => t.id === line.roomTypeId)?.name
                      && r.status !== "out-of-service")
                      .map((r) => {
                        /* The first room of an arrival today says what
                           check-in would say of it: who is still in it. */
                        const why = i === 0 ? checkRooms.data?.find((c) => c.number === r.number) : undefined;
                        return { number: r.number, state: !arrivesToday ? undefined
                          : why && !why.allowed ? why.reason : ROOM_STATE[r.status] };
                      })}
                    onChange={(next) => setLine(line.key, next)}
                    onRemove={() => setLines((ls) => ls.filter((l) => l.key !== line.key))}
                    /* D27-383 item 8: a full type's guest can wait for a room. */
                    {...(mayBook && !pickup && !dayUse ? { onWaitlist: () => { setWaitlistType(line.roomTypeId); setWaitlisting(true); } } : {})}
                  />
                ))}
              </div>
              <WaitlistDialog hotelId={hotelId} types={types} open={waitlisting} onOpenChange={setWaitlisting}
                start={{ guestName, phone, roomTypeId: waitlistType, arrival: from ?? "", departure: to ?? "",
                         note: notes }} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="ID"
              description={arrivesToday
                ? "Recorded by Check in now, or by Check in after Save booking. Save booking keeps only the nationality."
                : "The document is taken when they check in."} />
            <CardBody className="space-y-4">
              <GuestIdFields value={guestId} onChange={setGuestId} today={today ?? ""}
                withDocument={arrivesToday} {...(idPhoto ? { photo: idPhoto } : {})} />
              {/* ARRIVING EARLY, by the property's clock, not the device's; the
                  server refuses without a reason either way. */}
              {isEarly && (
                <div className="rounded-lg border border-brand-yellow-100 bg-brand-yellow-50 p-3 space-y-2.5">
                  <p className="text-sm text-warning-dark">
                    Rooms are ready from {early.data?.checkInTime ?? "-"}.
                    {early.data?.charge == null
                      ? " This property does not charge for an early arrival."
                      : ` An early arrival is ${money(early.data.charge)}.`}
                  </p>
                  <Field label="Why the room is being given early" required>
                    {(f) => (
                      <Input {...fieldProps(f)} value={earlyReason}
                        placeholder="Overnight train, room vacant and clean"
                        onChange={(e) => setEarlyReason(e.target.value)} />
                    )}
                  </Field>
                  {early.data?.charge != null && early.data.mayWaive && (
                    <Checkbox checked={waiveEarly} onCheckedChange={setWaiveEarly}
                      label="Waive the charge. The reason is still recorded." />
                  )}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Payment"
              description={hostPaysAll ? "Host pays all."
                : billTo === "company"
                ? "The company's bill goes to the city ledger at check-out."
                : "Held as the guest's credit until the nights are charged."} />
            <CardBody className="space-y-3">
              {/* HOST PAYS ALL (D8-2): no advance here - it would land on the
                  first room's own bill while the nights go to the host's. */}
              {hostPaysAll ? (
                <p className="text-base text-grey-600" data-host-pays>
                  Every room&rsquo;s nights go to the group&rsquo;s master bill, the host&rsquo;s. Take the
                  host&rsquo;s advance on the group&rsquo;s page, after saving.
                </p>
              ) : <>
              <Segmented<PayKind> value={billTo === "company" ? "company" : payKind}
                onChange={(k) => {
                  setPayKind(k); setMoreWays([]);
                  setAdvance(k === "full" && total !== null ? String(total) : "");
                }}
                options={[{ value: "advance", label: "Advance" },
                  { value: "full", label: "Full payment" },
                  /* D27-372: the Company section switched off, no Bill to company. */
                  ...(show.company ? [{ value: "company" as const, label: "Bill to company" }] : [])]} />
              {payKind === "full" && billTo === "guest" && (
                <p className="text-sm text-grey-600" data-full-payment>
                  {total === null
                    ? "The booking's total is not known yet, so nothing is filled in: price every room first, or type the amount."
                    : `The booking's total, tax in: ${moneyPrecise(total)}.`}
                </p>
              )}
              {/* BILL TO COMPANY (292, the owner 3 December): the company, then
                  what it pays. The separate Company section went into here. */}
              {billTo === "company" && (
                <BillToCompanyFields hotelId={hotelId}
                  companyId={companyId} onCompany={(v) => { setCompanyId(v); leave("billCompany")(); }}
                  btcType={btcType}
                  onBtcType={(t) => {
                    setBtcType(t); leave("btcType")();
                    /* The entire bill is the company's: no advance from the guest. */
                    if (t === "all") { setAdvance(""); setMoreWays([]); }
                  }}
                  errors={{ company: said("billCompany") ?? said("company"), btcType: said("btcType") }} />
              )}
              {/* An advance from the guest for their own bill (292): not with
                  the entire bill to the company. */}
              {paying && <>
                <div className="grid gap-3 grid-cols-2">
                  <Field label={billTo === "company" ? "Guest's own advance" : "Amount"} error={said("advance")}>
                    {(f) => (
                      <Input {...fieldProps(f)} numeric inputMode="decimal" onBlur={leave("advance")}
                        value={advance} placeholder="-" onChange={(e) => setAdvance(e.target.value)}
                        className="h-12 text-base tabular" />
                    )}
                  </Field>
                  <Field label="Paid by">
                    {(f) => (
                      <NativeSelect {...fieldProps(f)} value={advanceBy}
                        onChange={(e) => setAdvanceBy(e.target.value)}
                        className="h-12 text-base">
                        {/* Money received at the desk; Bill to company is not an advance. */}
                        {payingWays(rules, false).map((m) => <option key={m} value={m}>{m}</option>)}
                      </NativeSelect>
                    )}
                  </Field>
                </div>
                <MoreWays ways={payingWays(rules, false)} first={{ method: advanceBy, amount: advance }}
                  more={moreWays} onChange={setMoreWays} fieldClass="h-12 text-base"
                  target={payKind === "full" ? total : null} />
                <CardMachineField hotelId={hotelId} methods={ways.map((w) => w.method)} value={machine}
                  onChange={setMachine} className="h-12 text-base" />
              </>}
              </>}
            </CardBody>
          </Card>

          <Fold title="More about the guest" open={openMore}>
            <Switch checked={offersAgreed} onCheckedChange={setOffersAgreed}
              label="Guest agreed to offers"
              description="Ask them. Unticked, no offers are sent. Kept against this phone and email at every hotel of the group." />
            <Switch checked={singleLady} onCheckedChange={setSingleLady}
              label="Woman travelling alone"
              description="Placed away from stairwells and service corridors. Not announced at the desk." />
            <Field label="Address" required={isRequired("address")} error={said("address")}>
              {(f) => (
                <Input {...fieldProps(f)} value={addressLine} onBlur={leave("address")}
                  onChange={(e) => setAddressLine(e.target.value)} className="h-12 text-base" />
              )}
            </Field>
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
              <Field label="City">
                {(f) => (
                  <Input {...fieldProps(f)} value={city}
                    onChange={(e) => setCity(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
              <Field label="State">
                {(f) => (
                  <Input {...fieldProps(f)} value={stateName}
                    onChange={(e) => setStateName(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
              <Field label="PIN code">
                {(f) => (
                  <Input {...fieldProps(f)} value={pincode} inputMode="numeric"
                    onChange={(e) => setPincode(e.target.value)} className="h-12 text-base tabular" />
                )}
              </Field>
              <Field label="Country">
                {(f) => (
                  <Input {...fieldProps(f)} value={country}
                    onChange={(e) => setCountry(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
            </div>
          </Fold>

          <Fold title="Booking details" open={openDetails}>
            <Field label="The booking"
              hint={waiting
                ? "Waiting holds the room and sends the guest nothing until it is confirmed."
                : "Confirmed: the guest's voucher can go."}>
              {() => (
                <Segmented value={waiting ? "waiting" : "confirmed"}
                  onChange={(v) => setWaiting(v === "waiting")}
                  options={[
                    { value: "confirmed", label: "Confirmed" },
                    { value: "waiting", label: "Waiting for the hotel" },
                  ]} />
              )}
            </Field>
            {/* D22D-6 (347): only where the hotel has release dates on. */}
            {holdsOn && <div className="grid gap-3 sm:grid-cols-2" data-hold-fields>
              <Field label="Release on"
                hint={rules?.holdsAutoRelease
                  ? "If it is still waiting then, it is cancelled by itself, with no charge."
                  : "If it is still waiting then, it is marked past its release. Nothing is cancelled by itself."}>
                {(f) => (
                  <Input {...fieldProps(f)} type="datetime-local" value={holdAt} max={from ? `${from}T23:59` : undefined}
                    onChange={(e) => setHoldAt(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
              <Field label="Remind the guest, days before"
                hint={!rules?.holdsGuestReminder ? "Kept on the booking. The reminder email is switched off at this hotel."
                  : "An email, that many days before the release. Blank: no reminder."}>
                {(f) => (
                  <Input {...fieldProps(f)} inputMode="numeric" value={holdDays} disabled={!holdAt}
                    onChange={(e) => setHoldDays(e.target.value.replace(/\D/g, "").slice(0, 2))} className="h-12 text-base tabular" />
                )}
              </Field>
            </div>}
            {/* A day use's hours are these two, asked as From and To above (D7-1). */}
            {!dayUse && <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Expected check-in" required={isRequired("expectedArrival")} error={said("expectedArrival")}
                hint={`If they said. The hotel's check-in is ${hotel?.checkInTime ?? "-"}.`}>
                {(f) => (
                  <Input {...fieldProps(f)} type="time" value={expected} onBlur={leave("expectedArrival")}
                    onChange={(e) => setExpected(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
              <Field label="Expected check-out" required={isRequired("expectedDeparture")} error={said("expectedDeparture")}
                hint={`If they said. The hotel's check-out is ${hotel?.checkOutTime ?? "-"}.`}>
                {(f) => (
                  <Input {...fieldProps(f)} type="time" value={expectedOut} onBlur={leave("expectedDeparture")}
                    onChange={(e) => setExpectedOut(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
            </div>}
            <div className="grid gap-3 sm:grid-cols-2">
              {/* D27-392: a company guest's only, starting on that company; the
                  list is Companies and agents, then the names on past bookings. */}
              {companyGuest && (
              <Field label="Business source" hint="The company or agent behind the booking. It starts on the guest's company."
                required={isRequired("businessSource")} error={said("businessSource")}>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={sourceChosen} onBlur={leave("businessSource")}
                    onChange={(e) => setBusinessSource(e.target.value)} className="h-12 text-base">
                    <option value="">None</option>
                    {/* Keyed by the name: the accounts report's id is a slug of
                        it, and two names can share one ("Walk-In", "Walk-in"). */}
                    {[...new Set([companyName.trim(), ...(companyList.data ?? []).map((c) => c.name),
                      ...(accounts.data ?? []).map((c) => c.name)].filter(Boolean))].map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              )}
              {/* Blank is "unknown", never "Other" - the walk-in's rule. */}
              <Field label="Market segment" required={isRequired("marketSegment")} error={said("marketSegment")}>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={marketSegment} onBlur={leave("marketSegment")}
                    onChange={(e) => setMarketSegment(e.target.value)} className="h-12 text-base">
                    <option value="">-</option>
                    {/* The hotel's own list (192, D27-260); the five built in until it loads. */}
                    {(segments.data?.filter((m) => m.active).map((m) => m.label) ?? [...MARKET_SEGMENTS])
                      .map((m) => <option key={m} value={m}>{m}</option>)}
                  </NativeSelect>
                )}
              </Field>
            </div>
            <Field label="Sales person" required={isRequired("salesPerson")} error={said("salesPerson")}>
              {(f) => (
                <div className="flex gap-2">
                  <NativeSelect {...fieldProps(f)} value={salesPick} onBlur={leave("salesPerson")}
                    onChange={(e) => setSalesPick(e.target.value)}
                    className="h-12 text-base flex-1 min-w-0">
                    <option value="">None</option>
                    {(salesPeople.data ?? []).map((p) => (
                      <option key={p.id} value={p.name}>{p.name}</option>
                    ))}
                    <option value={OTHER}>Other…</option>
                  </NativeSelect>
                  {keeper && (
                    <Button variant="secondary" className="h-12 w-12 p-0 shrink-0"
                      aria-label="Change the sales people list" onClick={() => setKeeping("sales")}>
                      <ListPlus className="size-4" />
                    </Button>
                  )}
                </div>
              )}
            </Field>
            {salesPick === OTHER && (
              <Field label="Sales person's name" required error={said("salesOther")}>
                {(f) => (
                  <Input {...fieldProps(f)} value={salesOther} onBlur={leave("salesOther")}
                    onChange={(e) => setSalesOther(e.target.value)} className="h-12 text-base" />
                )}
              </Field>
            )}
            <Discount
              mode={discountMode} onMode={setDiscountMode}
              pct={discountPct} onPct={setDiscountPct}
              reason={discountReason} onReason={setDiscountReason}
              promotionId={promotionId} onPromotion={setPromotionId}
              promotions={promotions.data ?? []}
              problem={discountProblem}
            />
          </Fold>

          {/* D27-347: the guest's own request, printed on the voucher; Notes
              stay the hotel's own. */}
          <Fold title="Special request">
            <Field label="The guest's special request" hint="Printed on the booking voucher the guest receives.">
              {(f) => (
                <Textarea {...fieldProps(f)} value={specialRequest} rows={2} maxLength={500}
                  onChange={(e) => setSpecialRequest(e.target.value)} className="text-base" data-special-request />
              )}
            </Field>
          </Fold>

          {show.notes && (
            <Fold title="Notes">
              <Field label="Notes on the booking" hint="The hotel's own. Never on the voucher.">
                {(f) => (
                  <Textarea {...fieldProps(f)} value={notes} rows={3}
                    onChange={(e) => setNotes(e.target.value)} className="text-base" />
                )}
              </Field>
            </Fold>
          )}
        </div>

        <Summary nights={nights} dayUse={dayUse} lines={lines} quotes={quotes} types={types}
          advance={advanceProblem ? null : advanceAmount} full={payKind === "full"} />
      </div>

      {/* THE TWO BUTTONS, at the bottom (D27-158). The one filled button is
          the job the page was opened for: a walk-in's check-in, else saving.
          "Save and assign room" did what Save booking does - a picked room is
          given on every save - so it went (UXF-08); Save booking names it. */}
      <div className="mt-3 space-y-2" data-booking-actions>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant={isWalkIn ? "secondary" : "primary"} className="h-12 text-base"
            loading={saving} disabled={saving || saveReason !== null}
            onClick={() => void submit(false)}>
            {givenRooms.length === 0 ? "Save booking"
              : `Save booking and give room${givenRooms.length > 1 ? "s" : ""} ${givenRooms.join(", ")}`}
          </Button>
          <Button variant={isWalkIn ? "primary" : "secondary"} className="h-12 text-base"
            loading={saving} disabled={saving || saveReason !== null || checkInReason !== null}
            onClick={() => void submit(true)}>
            Check in now
          </Button>
        </div>
        <div className="text-sm text-grey-600 space-y-0.5" data-booking-reasons>
          {/* The first problem; pressed, every box in trouble says its own,
              and the first comes into view (UXF-06). */}
          {saveReason ? (
            <button type="button" onClick={showProblems}
              className="text-left underline underline-offset-4 hover:text-ink-900 cursor-pointer
                         rounded-sm focus-visible:outline-2 focus-visible:outline-brand-orange">
              {fixes.length > 1 && `${fixes.length} things to fix · `}{saveReason}
            </button>
          ) : checkInReason && <p>Check in now: {checkInReason}</p>}
        </div>
        {overLimit && (
          <OverLimit reason={overLimit.reason} mayAllow={keeper} allowReason={allowReason}
            onReason={setAllowReason} saving={saving}
            onAllow={() => void submit(overLimit.now, allowReason.trim())} />
        )}
      </div>

      <KeepListDialog
        open={keeping === "sales"} onOpenChange={(o) => setKeeping(o ? "sales" : null)}
        title="Sales people"
        description="One list for every hotel of the group. A name taken off stays on the bookings that have it."
        items={(salesPeople.data ?? []).map((p) => ({ name: p.name }))}
        onSave={async (items) => {
          const r = await saveSalesPeople(hotelId, items.map((i) => i.name));
          if (r.ok) void qc.invalidateQueries({ queryKey: ["sales-people", hotelId] });
          return r;
        }}
      />
    </Page>
  );
}

/* ── A fold-open section (D27-158) ────────────────────────────────
   The browser's own <details>: keyboard, screen reader and the open state
   come with it. Closed until the clerk needs it. */
function Fold({ title, children, open: must = false }: {
  title: string; children: ReactNode;
  /** Opens it, when it holds a required field or a problem (UXF-07); the
      clerk may still close it, and it never snaps shut by itself. */
  open?: boolean;
}) {
  const [open, setOpen] = useState(must);
  useEffect(() => { if (must) setOpen(true); }, [must]);
  return (
    <details className="group bg-white border border-grey-200 rounded-lg" open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex items-center gap-2 px-4 py-3.5 min-h-12 cursor-pointer list-none
        [&::-webkit-details-marker]:hidden">
        <span className="text-md font-semibold text-ink-900">{title}</span>
        <ChevronDown className="ml-auto size-4 text-grey-500 transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-4 pt-0.5 space-y-4">{children}</div>
    </details>
  );
}

/* ── One room ─────────────────────────────────────────────────────
   The price sits beside the room, live: the question on the phone is
   "what will that cost". */
function RoomLine({
  line, quote, pricing, nights, dayUse, types, left, mayGive, inclusiveNote, contractRate, waiting, removable, rooms, onChange, onRemove,
  onWaitlist,
}: {
  /** Offered when the type is full for these nights (D27-383 item 8). */
  onWaitlist?: () => void;
  line: Line;
  quote: Quote;
  pricing: boolean;
  nights: number;
  /** A day use: its price is typed (D27-229). */
  dayUse: boolean;
  types: { id: string; name: string }[];
  left: number | null;
  mayGive: boolean;
  /** Why the inclusive rate is refused, or the paisa it cannot reach (D27-195). */
  inclusiveNote: string | null;
  /** Priced by the company's contract: its rates are before GST (D27-233). */
  contractRate: boolean;
  waiting: boolean;
  removable: boolean;
  /** Rooms of this type; `state` is today's cleaning, for an arrival today. */
  rooms: { number: string; state: string | undefined }[];
  onChange: (l: Line) => void;
  onRemove: () => void;
}) {
  const over = left !== null && line.rooms > left;

  return (
    <div className="py-3.5 first:pt-0 last:pb-0 space-y-3">
      <div className={cn("grid gap-2", removable
        ? "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto]"
        : "sm:grid-cols-2")}>
        <Field label="Room type">
          {(f) => (
            <NativeSelect {...fieldProps(f)} value={line.roomTypeId}
              onChange={(e) => onChange({ ...line, roomTypeId: e.target.value, room: "" })}
              className="h-12 text-base">
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Meal plan" className={removable ? "order-3 col-span-2 sm:order-none sm:col-span-1" : undefined}>
          {(f) => (
            <NativeSelect {...fieldProps(f)} value={line.mealPlan}
              onChange={(e) => onChange({ ...line, mealPlan: e.target.value })}
              className="h-12 text-base">
              {PLANS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
            </NativeSelect>
          )}
        </Field>
        {removable && (
          <Button variant="secondary" className="h-12 w-12 p-0 self-end"
            aria-label="Remove this room" onClick={onRemove}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      {/* The rate's column is wider: its tick sits on one line under it. */}
      <div className="grid grid-cols-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.8fr)] gap-2">
        <Counter label="Rooms" value={line.rooms} min={1}
          onChange={(n) => onChange({ ...line, rooms: n, room: n === 1 ? line.room : "" })} />
        <Counter label="Adults" value={line.adults} min={1}
          onChange={(adults) => onChange({ ...line, adults })} />
        <Counter label="Children" value={line.children} min={0}
          onChange={(children) => onChange({ ...line, children })} />
        <div data-inclusive>
          <Field label="Rate" hint={line.comp ? "Complimentary."
            : dayUse ? "Type the day's price." : "Empty uses the calendar."}>
            {(f) => (
              <Input {...fieldProps(f)} type="number" inputMode="decimal" min={0}
                value={line.comp ? "" : line.rate} placeholder="-" disabled={line.comp}
                onChange={(e) => onChange({ ...line, rate: e.target.value })}
                className="h-12 text-base tabular" />
            )}
          </Field>
          {/* A tick beside the rate (D27-199): the typed rate, or the list price
              with none typed, already includes GST and is split by the slab. */}
          {!line.comp && (
            <Checkbox checked={line.inclusive && !contractRate} disabled={contractRate}
              onCheckedChange={(inclusive) => onChange({ ...line, inclusive })}
              label="Rate includes GST" className="mt-2" />
          )}
          {!line.comp && contractRate && (
            <p className="text-xs text-grey-500 mt-1">Contract rates are before GST</p>
          )}
        </div>
      </div>

      {!line.comp && inclusiveNote && (
        <p className="text-sm text-warning-dark" data-inclusive-note>{inclusiveNote}</p>
      )}

      <div className="grid gap-2 sm:grid-cols-2 items-end">
        {line.rooms === 1 && !waiting ? (
          <Field label="Room" hint="Optional. A room picked is kept.">
            {(f) => (
              <NativeSelect {...fieldProps(f)} value={line.room}
                onChange={(e) => onChange({ ...line, room: e.target.value })}
                className="h-12 text-base">
                <option value="">Assign later</option>
                {rooms.map((r) => (
                  <option key={r.number} value={r.number}>
                    Room {r.number}{r.state ? ` · ${r.state}` : ""}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : <span />}
        <Checkbox
          checked={line.comp}
          disabled={!mayGive}
          onCheckedChange={(comp) => onChange({ ...line, comp })}
          label={mayGive ? "Complimentary" : "Complimentary (owner, admin or GM only)"}
          className="sm:mb-3.5"
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className={cn(over ? "text-warning-dark font-medium" : "text-grey-600")} data-left>
          {left === null ? "-" : `${left} left`}
          {over && " · this books more than that"}
        </span>
        {left !== null && left > 1 && line.rooms !== left && (
          <Button variant="ghost" size="sm"
            onClick={() => onChange({ ...line, rooms: left, room: "" })}>
            All {left} left
          </Button>
        )}
        {onWaitlist && left !== null && (left === 0 || over) && (
          <Button variant="ghost" size="sm" onClick={onWaitlist}>Put on the waitlist</Button>
        )}
        <LinePrice line={line} quote={quote} pricing={pricing} nights={nights} dayUse={dayUse} />
      </div>
    </div>
  );
}

function LinePrice({ line, quote, pricing, nights, dayUse }: {
  line: Line; quote: Quote; pricing: boolean; nights: number; dayUse: boolean;
}) {
  if (line.comp) return <span className="text-grey-600">Complimentary: no charge, nothing posted</span>;
  if (quote.unpriced) {
    return (
      <span className="flex items-center gap-1.5 text-warning-dark font-medium">
        <AlertTriangle className="size-3.5" />
        No price for {quote.unpriced}
      </span>
    );
  }
  if (quote.nightly === null) return <span className="text-grey-500">{pricing ? "Pricing…" : "-"}</span>;
  return (
    <span className="text-grey-600">
      {moneyPrecise(quote.nightly)} {dayUse ? "for the day" : quote.differs ? "the first night" : "a night"}
      {" + "}
      {quote.taxPerNight === null ? "-" : moneyPrecise(quote.taxPerNight)} tax
      {quote.taxRate !== null && quote.taxRate !== undefined && ` (${quote.taxRate}%)`}
      {line.rate.trim() !== "" && ", agreed"}
      {dayUse ? " · day use" : nights > 0 && ` · ${nights} ${nights === 1 ? "night" : "nights"}`}
      {/* EACH NIGHT AT ITS OWN PRICE (D17-82, 313): the booking keeps them. */}
      {quote.differs && quote.perNight && (
        <span className="block" data-night-prices>
          Each night at its own price: {quote.perNight.map((n) =>
            `${dateShort(n.night)} ${moneyPrecise(n.rate)}`).join(" · ")}
        </span>
      )}
      {quote.contract && line.rate.trim() === "" && (
        <span className="block" data-contract-line>
          Contract: {quote.contract}{quote.note && <span className="text-warning-dark">. {quote.note}</span>}
        </span>
      )}
    </span>
  );
}

function Counter({ label, value, min, onChange }: {
  label: string; value: number; min: number; onChange: (n: number) => void;
}) {
  return (
    <Field label={label}>
      {(f) => (
        <Input {...fieldProps(f)} type="number" inputMode="numeric" min={min}
          value={String(value)}
          onChange={(e) => onChange(Math.max(min, Number(e.target.value) || min))}
          className="h-12 text-base tabular" />
      )}
    </Field>
  );
}

/* ── The discount (D27-36): up to the cap by hand with a reason; more only
   through a named promotion. The server decides. */
function Discount({
  mode, onMode, pct, onPct, reason, onReason, promotionId, onPromotion,
  promotions, problem,
}: {
  mode: "none" | "hand" | "rupees" | "promotion"; onMode: (m: "none" | "hand" | "rupees" | "promotion") => void;
  pct: string; onPct: (v: string) => void;
  reason: string; onReason: (v: string) => void;
  promotionId: string; onPromotion: (v: string) => void;
  promotions: { id: string; name: string; percent: number | null; amount: number | null }[];
  problem: string | null;
}) {
  return (
    <div className="space-y-2">
      <Field label="Discount">
        {() => (
          <Segmented value={mode} onChange={onMode}
            options={[
              { value: "none", label: "None" },
              { value: "hand", label: `Up to ${FREEHAND_CAP}%` },
              { value: "rupees", label: "₹ off" },
              { value: "promotion", label: "Promotion" },
            ]} />
        )}
      </Field>
      {(mode === "hand" || mode === "rupees") && (
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
          {/* Visible labels (UXF-33): a placeholder went as typing began. */}
          <Field label={mode === "hand" ? "Percent" : "₹ a night"}>
            {(f) => (
              <Input {...fieldProps(f)} type="number" inputMode="decimal" min={0}
                max={mode === "hand" ? FREEHAND_CAP : undefined}
                value={pct} onChange={(e) => onPct(e.target.value)} className="h-11 text-base tabular" />
            )}
          </Field>
          <Field label="Reason for the discount">
            {(f) => (
              <Input {...fieldProps(f)} value={reason} onChange={(e) => onReason(e.target.value)}
                className="h-11 text-base" />
            )}
          </Field>
        </div>
      )}
      {mode === "promotion" && (
        <div className="flex gap-2">
          <NativeSelect value={promotionId} aria-label="Promotion"
            onChange={(e) => onPromotion(e.target.value)} className="h-11 text-base flex-1 min-w-0">
            <option value="">{promotions.length ? "Choose one…" : "No promotions yet"}</option>
            {promotions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.percent !== null ? `${p.percent}%` : `₹${p.amount} a night`})
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {problem && <p className="text-sm text-warning-dark">{problem}</p>}
    </div>
  );
}

function Summary({ nights, dayUse, lines, quotes, types, advance, full }: {
  nights: number; dayUse: boolean; lines: Line[]; quotes: Quote[];
  types: { id: string; name: string }[];
  /** A valid advance typed on the page; null when none. */
  advance: number | null;
  /** Taken as the full payment, not an advance (2 December). */
  full: boolean;
}) {
  const rooms = lines.reduce((n, l) => n + l.rooms, 0);
  const { priced, taxed, charges, tax, bill } = bookingBill(nights, dayUse, lines, quotes);
  const due = bill === null ? null : Math.round((bill - (advance ?? 0)) * 100) / 100;
  const unpriced = quotes.filter((q) => q.unpriced).map((q) => q.unpriced);
  const noRule = priced && !taxed && quotes.some((q) => q.taxRate === null);

  return (
    <Card className="h-fit lg:sticky lg:top-4">
      <CardHeader title="The booking" />
      <CardBody className="space-y-3">
        <dl className="divide-y divide-grey-200">
          <Row label="Nights" value={dayUse ? "Day use" : String(nights)} />
          <Row label="Rooms" value={String(rooms)} />
        </dl>
        {lines.length > 0 && (
          <ul className="text-sm text-grey-600 space-y-1">
            {lines.map((l, i) => (
              <li key={l.key} className="flex justify-between gap-2">
                <span className="truncate">
                  {l.rooms} × {types.find((t) => t.id === l.roomTypeId)?.name ?? "-"}
                  {l.comp && ", complimentary"}
                </span>
                <span className="tabular shrink-0">
                  {/* Each night at its own price (D17-82): the line's own bill. */}
                  {quotes[i]?.nightly === null || quotes[i]?.nightly === undefined
                    ? "-" : money(bookingBill(nights, dayUse, [l], [quotes[i]!]).charges ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <dl className="pt-3 border-t border-grey-200 divide-y divide-grey-200">
          <Row label="Room charges" value={charges === null ? "-" : moneyPrecise(charges)} />
          <Row label="GST" value={tax === null ? "-" : moneyPrecise(tax)} />
          {advance !== null && <Row label={full ? "Full payment" : "Advance"} value={`- ${moneyPrecise(advance)}`} />}
          <div className="flex items-baseline justify-between py-2">
            <dt className="text-base font-medium text-ink-900">Due</dt>
            <dd className={cn("text-2xl font-semibold tabular", due === null && "text-grey-500")}>
              {due === null ? "-" : moneyPrecise(due)}
            </dd>
          </div>
        </dl>
        {unpriced.length > 0 ? (
          <p className="text-sm text-warning-dark">
            No price for {unpriced.join(", ")}. Set it on Rates, or type a rate on the line.
          </p>
        ) : noRule ? (
          <p className="text-sm text-warning-dark">
            The tax card has no rule for this rate. Set it before the night audit posts it.
          </p>
        ) : (
          <p className="text-sm text-grey-500">
            As the bill will carry it.{advance === null ? " Nothing is paid at booking." : ""}
          </p>
        )}
        {rooms > 1 && (
          <p className="text-sm text-grey-500">{rooms} rooms are booked as one group.</p>
        )}
      </CardBody>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between py-2">
      <dt className="text-base text-grey-600">{label}</dt>
      <dd className="text-base tabular">{value}</dd>
    </div>
  );
}
