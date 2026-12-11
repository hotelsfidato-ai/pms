import { useQueries } from "@tanstack/react-query";
import { moneyPrecise, dateShort } from "@/lib/format";
import { getTariff, type Tariff } from "@/modules/inventory";
import { getRateBeforeGst, getTaxRate } from "@/modules/finance";
import { getContractTariff, type ContractTariff } from "@/modules/contracts";

/* ══════════════════════════════════════════════════════════════════
   WHAT A BOOKING WILL COST - ONE CALCULATION (lane Q, 2 December)

   New booking's page and Quick booking price a room the same way, from
   here: the calendar's price (or the company's contract), a rate typed by
   hand, the GST-inclusive split, the discount, the tax card's rate, and
   the bill. Moved out of BookingPage.tsx unchanged so the two cannot say
   different totals. A figure not known is null: shown as "-", never 0.
   ══════════════════════════════════════════════════════════════════ */

/* The code with its words, as every screen says it (the owner's D27-164). */
export const PLANS = [
  { code: "EP", name: "EP · Room only" },
  { code: "CP", name: "CP · Room + breakfast" },
  { code: "MAP", name: "MAP · Room + breakfast + one meal" },
  { code: "AP", name: "AP · Room + all meals" },
  /* D17-50, 17 September (migration 105). */
  { code: "AI", name: "AI · Everything charged to the room" },
];

export interface Line {
  key: number;
  roomTypeId: string;
  mealPlan: string;
  adults: number;
  children: number;
  rooms: number;
  /** Empty means "use the calendar". A number is a rate somebody agreed. */
  rate: string;
  /** D27-195: the typed rate includes GST; split before it is kept. Off by default. */
  inclusive: boolean;
  /** ₹0 and nothing posted (020). The owner, an administrator or the GM. */
  comp: boolean;
  /** A room number for a one-room line; empty is "later". */
  room: string;
}

/** A new room line: the page's own defaults (two adults, EP, one room). */
export const newLine = (roomTypeId: string, key: number, room = ""): Line => ({
  key, roomTypeId, mealPlan: "EP", adults: 2, children: 0, rooms: 1, rate: "", inclusive: false, comp: false, room,
});

/** What one line will cost, as the bill will carry it. */
export interface Quote {
  nightly: number | null;
  unpriced: string | null;
  differs: boolean;
  /** The company's contract in force on arrival (D27-184), and, where it has
      no figure for this line, the sentence saying the day's price applies. */
  contract?: string | null;
  note?: string | null;
  taxRate: number | null | undefined;
  taxPerNight: number | null;
  /** Each night's price for one room, a line priced from the calendar or a
      contract (D17-82: each night is kept at its own); null for one rate. */
  perNight?: { night: string; rate: number }[] | null;
  /** The GST on those nights for one room, each by its slab; null while unknown. */
  taxNights?: number | null;
}

export const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const nightsBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/* In whole paise, so a half rounds up as Postgres rounds it. */
const paise = (rupees: number) => Math.round(rupees * 100);
export const afterDiscount = (rate: number, pct: number) =>
  Math.round(paise(rate) * (100 - pct) / 100) / 100;
const taxOn = (nightly: number, pct: number) =>
  Math.round(paise(nightly) * pct / 100) / 100;

/** Each line's price, tax and the reasons beside it. `contractOf` is the
    company billed (its contract prices the line), `discounted` the page's
    discount on a night's rate (none: the rate itself). */
export function useQuotes({ hotelId, from, to, dayUse, lines, contractOf = "", discounted = (r) => r }: {
  hotelId: string; from: string | null; to: string | null; dayUse: boolean; lines: Line[];
  contractOf?: string; discounted?: (rate: number) => number;
}) {
  /* A company named on the booking prices it by its contract in force on
     arrival (D27-184); with none, the same calendar price, asked there. */
  const tariffs = useQueries({
    queries: lines.map((l) => ({
      queryKey: ["tariff", hotelId, l.roomTypeId, l.mealPlan, from, to, l.adults, l.children, contractOf],
      queryFn: (): Promise<Tariff | ContractTariff | null> => {
        const input = { roomTypeId: l.roomTypeId, mealPlan: l.mealPlan,
          from: from ?? "", to: to ?? "", adults: l.adults, children: l.children };
        return contractOf ? getContractTariff(hotelId, { ...input, companyId: contractOf })
          : getTariff(hotelId, input);
      },
      /* Never for a day use (D27-229): its price is typed, the contract's too. */
      enabled: !!from && !!to && !dayUse && !l.comp && l.rate.trim() === "",
    })),
  });

  /* A LINE THE CONTRACT PRICES (D27-233): no rate typed, and the contract has a
     figure for it (no "the day's price" note). Contract rates are before GST,
     so the tick neither applies nor is offered there. */
  const byContract = (l: Line, i: number): boolean => {
    const t = tariffs[i]?.data;
    return l.rate.trim() === "" && !!t && "contract" in t && !!t.contract && !t.note;
  };
  /* The tick as it counts: off on a contract-priced line. */
  const inclusive = (l: Line, i: number): boolean => l.inclusive && !byContract(l, i);

  /* A rate that includes GST, split by the server (D27-195): the typed rate,
     or with none typed the list price the calendar gives (D27-199) - each
     night's, since each night is kept at its own price (D17-82). One query
     per figure, shared by every line and night that has it. */
  const allIn = (l: Line, i: number): number | null =>
    l.rate.trim() !== "" ? Number(l.rate) : tariffs[i]?.data?.nights[0]?.total ?? null;
  const calendarNights = (l: Line, i: number): (number | null)[] | null =>
    l.comp || l.rate.trim() !== "" ? null : tariffs[i]?.data?.nights.map((n) => n.total) ?? null;
  const toSplit = [...new Set(lines.flatMap((l, i) => (inclusive(l, i) && !l.comp
    ? [allIn(l, i), ...(calendarNights(l, i) ?? [])] : []))
    .filter((g): g is number => g !== null && g > 0))];
  const splitQueries = useQueries({
    queries: toSplit.map((g) => ({
      queryKey: ["before-gst", hotelId, g],
      queryFn: () => getRateBeforeGst(hotelId, g),
    })),
  });
  const splitOf = (g: number | null) => (g === null ? undefined : splitQueries[toSplit.indexOf(g)]?.data);
  const splits = lines.map((l, i) => ({
    data: inclusive(l, i) && !l.comp && (allIn(l, i) ?? 0) > 0 ? splitOf(allIn(l, i)) : undefined,
  }));
  const inclusiveNote = (l: Line, i: number): string | null => {
    const s = splits[i]?.data;
    const gross = allIn(l, i);
    if (!inclusive(l, i) || l.comp || gross === null || !(gross > 0) || !s) return null;
    if (!s.ok) return s.reason;
    return s.total < gross
      ? `${moneyPrecise(gross)} can't split exactly: the bill will say ${moneyPrecise(s.total)} a night.`
      : null;
  };

  type Priced = Omit<Quote, "taxRate" | "taxPerNight" | "taxNights">;
  const priced = lines.map((l, i): Priced => {
    if (l.comp) return { nightly: 0, unpriced: null, differs: false };
    if (l.rate.trim() !== "") {
      const s = splits[i]?.data;
      const typed = !l.inclusive || !(Number(l.rate) > 0) ? Number(l.rate)
        : s?.ok ? s.pre : null;
      if (typed === null) return { nightly: null, unpriced: null, differs: false };
      return { nightly: typed > 0 ? discounted(typed) : typed, unpriced: null, differs: false };
    }
    const t = tariffs[i]?.data;
    if (!t) return { nightly: null, unpriced: null, differs: false };
    const terms = "contract" in t ? { contract: t.contract?.name ?? null, note: t.note } : {};
    /* A night with no price names itself (D17-82): never a default. */
    const gap = t.nights.find((n) => n.total === null);
    if (gap || t.nights.length === 0) {
      return {
        nightly: null, differs: false, ...terms,
        unpriced: `${gap?.unpriced ?? t.unpriced ?? "this party"}${gap && t.nights.length > 1 ? ` on ${dateShort(gap.night)}` : ""}`,
      };
    }
    /* The list price as the all-in figure: the rate before GST (D27-199). */
    const each = t.nights.map((n) => {
      if (!inclusive(l, i)) return n.total;
      const split = splitOf(n.total);
      return split?.ok ? split.pre : null;
    });
    if (each.some((n) => n === null)) return { nightly: null, unpriced: null, differs: false, ...terms };
    const perNight = (each as number[]).map((n, k) => ({ night: t.nights[k]!.night, rate: discounted(n) }));
    return {
      nightly: perNight[0]!.rate, unpriced: null,
      differs: perNight.some((n) => n.rate !== perNight[0]!.rate), perNight, ...terms,
    };
  });

  /* The tax card's rate for every figure a night is priced at, asked once. */
  const toTax = [...new Set(priced.flatMap((p) => p.perNight?.map((n) => n.rate) ?? (p.nightly === null ? [] : [p.nightly]))
    .filter((n) => n > 0))];
  const taxes = useQueries({
    queries: toTax.map((n) => ({
      queryKey: ["tax-rate", hotelId, "room", n],
      queryFn: () => getTaxRate(hotelId, "room", n),
    })),
  });
  const rateOf = (n: number): number | null | undefined => (n === 0 ? 0 : taxes[toTax.indexOf(n)]?.data?.rate);

  const quotes: Quote[] = priced.map((p) => {
    const taxRate = p.nightly === null ? undefined : rateOf(p.nightly);
    const nightTaxes = p.perNight?.map(({ rate: n }) => { const r = rateOf(n); return r == null ? null : taxOn(n, r); });
    return {
      ...p, taxRate,
      taxPerNight: p.nightly === null || taxRate === null || taxRate === undefined
        ? null : taxOn(p.nightly, taxRate),
      taxNights: !nightTaxes ? null : nightTaxes.some((x) => x === null) ? null
        : nightTaxes.reduce<number>((sum, x) => sum + paise(x ?? 0), 0) / 100,
    };
  });

  return { tariffs, splits, quotes, byContract, inclusive, inclusiveNote };
}

/* ── The figures ──────────────────────────────────────────────────
   It refuses to show a total it cannot stand behind: a dash before any
   price is known, and while any part is unpriced or its tax unknown. */
/** The booking's figures: charges, tax and the bill, each null while not
    known. The summary's, Full payment's (2 December) and Quick booking's. */
export function bookingBill(nights: number, dayUse: boolean, lines: Line[], quotes: Quote[]) {
  /* What is charged: each night, or a day use's one day (D27-227). */
  const units = dayUse ? 1 : nights;
  const priced = lines.length > 0 && quotes.every((q) => q.nightly !== null);
  const taxed = priced && quotes.every((q) => (q.perNight ? q.taxNights != null : q.taxPerNight !== null));
  /* One room's stay: each night at its own price where the line has them
     (D17-82), else the one rate times the nights. In paise. */
  const sum = (stay: (q: Quote) => number) =>
    lines.reduce((p, l, i) => p + stay(quotes[i]!) * l.rooms, 0) / 100;
  const charges = priced ? sum((q) => (q.perNight
    ? q.perNight.reduce((a, n) => a + paise(n.rate), 0) : paise(q.nightly ?? 0) * units)) : null;
  const tax = taxed ? sum((q) => (q.perNight
    ? paise(q.taxNights ?? 0) : paise(q.taxPerNight ?? 0) * units)) : null;
  const bill = charges !== null && tax !== null ? Math.round((charges + tax) * 100) / 100 : null;
  return { units, priced, taxed, charges, tax, bill };
}
