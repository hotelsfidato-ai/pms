import { useState, useMemo, useEffect, useRef, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight, Ban, LogIn, LogOut, Check, Pencil, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { money, dateShort, percent, number } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole, useSession } from "@/lib/session";
import { setsRates } from "@/lib/permissions";
import {
  Page, PageHeader, Card, CardHeader, CardBody, Button, Skeleton, EmptyState, toast,
  Dialog, DialogContent, DialogClose, Field, fieldProps, Input, NativeSelect,
  Segmented, Checkbox, Switch, Popover, PopoverTrigger, PopoverContent, BottomSheet,
} from "@/components/ui";
import {
  getSuggestions, setBounds, approveRate, approveNights, type Suggestions, type SuggestedNight,
} from "@/modules/revenue-management";
import { getNearby, nearbySummary, type CheckedNight } from "@/modules/market-rates";
import { getInventory, setRestriction, type InventoryCell, type Restriction } from "@/modules/inventory/data/rates";
import {
  getPricing, getBreakup, setBasis, setBasePrice, setAddon,
  type Pricing, type Addons, type PricingCell, type BreakupDay, type PricingRoomType,
} from "@/modules/inventory/data/pricing";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { getRateDays, type RateDay } from "@/modules/inventory/data/rateGrid";
import { removeRate, setRackRate } from "@/modules/inventory/data/rateSetup";

/* ══════════════════════════════════════════════════════════════════
   RATES — one screen for the price and how the day sold (D27-188, D27-194)

   A room's price is a BASE plus ADD-ONS. The base is one guest, room
   only: each room type's own, or one base room type the others are
   derived from (+₹ or +%). The add-ons are set once per hotel - the meal
   plans per guest, double occupancy, extra adult, extra child - and ride
   on every base. The calendar changes only the base; the add-ons follow.

   Under each day, how it sold: paying rooms sold, occupancy, ADR and
   revenue (D27-151). Rooms left and the restrictions are the title
   row's other view. Replaces Pricing, Rate plans, the Rate calendar and
   Rate performance, whose addresses open this.

   Everyone who reads prices sees it; only the rate setters change
   anything, here and on the server.

   NO PRICE IS EVER INVENTED. Nothing set is a DASH, never a zero, and a
   price typed before the change is kept exactly and drawn as what it is.
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params["code"] ?? fallback;
}

const DAYS = 14;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const rules = () =>
  useSession.getState().hotels.find((h) => h.id === useSession.getState().hotelId)?.deskRules;
const dayLabel = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return {
    dow: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
    day: d.getUTCDate(),
    /* The hotel's own weekend (D27-243 3.4) and its holidays (192), shading only. */
    weekend: (rules()?.weekendDays ?? [0, 6]).includes(d.getUTCDay())
      || (rules()?.holidays ?? []).some((h) => h.day === s),
  };
};

/** A figure, "Free" for a typed 0, or a dash for nothing set. */
const figure = (v: number | null) => (v === null ? "-" : v === 0 ? "Free" : money(v));

const ADDONS: { key: keyof Addons; kind: "meal_plan" | "double" | "extra_adult" | "extra_child"; plan?: string; label: string }[] = [
  { key: "CP", kind: "meal_plan", plan: "CP", label: "Breakfast (CP), per guest" },
  { key: "MAP", kind: "meal_plan", plan: "MAP", label: "MAP, per guest" },
  { key: "AP", kind: "meal_plan", plan: "AP", label: "AP, per guest" },
  { key: "AI", kind: "meal_plan", plan: "AI", label: "All inclusive (AI), per guest" },
  { key: "double", kind: "double", label: "Double occupancy (the second guest)" },
  { key: "extraAdult", kind: "extra_adult", label: "Extra adult (from the third guest)" },
  { key: "extraChild", kind: "extra_child", label: "Extra child (from the third guest)" },
];

export default function RatesPage() {
  const hotelId = useHotel();
  const qc = useQueryClient();
  const mayEdit = setsRates(useRole());
  const [from, setFrom] = useState<string | null>(null);
  /* The business date: the window the server chose first, where Today returns. */
  const [today, setToday] = useState<string | null>(null);
  const [view, setView] = useState<"prices" | "rooms">("prices");
  /* "Set prices" (D27-206): the same dialog and call as a tapped price. */
  const [setting, setSetting] = useState(false);

  const inventory = useQuery({
    queryKey: ["inventory", hotelId, from],
    queryFn: () => getInventory(hotelId, from ?? undefined,
      from ? addDays(from, DAYS - 1) : undefined),
  });

  /* The window the SERVER chose on the first load (the business date)
     becomes the window the arrows move. */
  useEffect(() => {
    if (!from && inventory.data) { setFrom(inventory.data.from); setToday(inventory.data.from); }
  }, [from, inventory.data]);

  const pricing = useQuery({
    queryKey: ["pricing", hotelId, from],
    /* The base plan's cells only: the calendar shows the base (EP). An older
       base on another plan shows as it is until the setup is saved. */
    queryFn: () => getPricing(hotelId, from!, DAYS, "EP"),
    enabled: Boolean(from),
  });
  const days = useQuery({
    queryKey: ["rate-days", hotelId, from],
    queryFn: () => getRateDays(hotelId, from!, DAYS),
    enabled: Boolean(from),
  });
  /* The suggestions and rivals' lowest (lane RD): the revenue and market-rates
     services' own reads, through their front doors. A refusal or a failure
     leaves the calendar as it was, without them. */
  const suggestions = useQuery({
    queryKey: ["revenue-suggestions", hotelId],
    queryFn: () => getSuggestions(hotelId),
    retry: false,
  });
  const nearby = useQuery({
    queryKey: ["rates-nearby", hotelId, from],
    queryFn: () => getNearby(hotelId, from!, addDays(from!, DAYS - 1)),
    enabled: Boolean(from),
    retry: false,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["inventory", hotelId] });
    void qc.invalidateQueries({ queryKey: ["pricing", hotelId] });
    void qc.invalidateQueries({ queryKey: ["pricing-breakup", hotelId] });
    void qc.invalidateQueries({ queryKey: ["rate-days", hotelId] });
    /* FD-26: the Calendar prints each night's price (D27-271), so it reads again too. */
    void qc.invalidateQueries({ queryKey: ["stay-view", hotelId] });
  };

  const dates = useMemo(
    () => (from ? Array.from({ length: DAYS }, (_, i) => addDays(from, i)) : []),
    [from]);

  /* With a base room type chosen, only its base is typed; the rest follow. */
  const offered = (pricing.data?.roomTypes ?? []).filter((t) =>
    !pricing.data?.basis || pricing.data.basis.roomTypeId === t.id || t.difference === null);

  if (inventory.isLoading || !from) {
    return (
      <Page>
        <PageHeader title="Rates" description="Loading…" />
        <Skeleton className="h-96" />
      </Page>
    );
  }
  if (!inventory.data) {
    return (
      <Page>
        <PageHeader title="Rates" />
        <EmptyState
          title="No room types"
          description="Add room types to this property and the calendar fills in."
        />
      </Page>
    );
  }

  /* The fortnight's base prices in a file (D27-383 item 1): a room type a
     line, a day a column, one guest room only (EP) as the grid. A price is
     a price, not money owed; none set is a dash. */
  const cells = pricing.data?.cells ?? [];
  const priceExport: ExportColumn<PricingRoomType>[] = [
    { label: "Room type", value: (t) => t.name },
    ...dates.map((d): ExportColumn<PricingRoomType> => ({
      label: d, kind: "money",
      value: (t) => cells.find((c) => c.roomTypeId === t.id && c.date === d && c.mealPlan === "EP")?.price ?? null,
    })),
  ];

  return (
    <Page>
      <PageHeader
        title="Rates"
        description="Each day's price, and how the day sold. The add-ons follow the base."
        actions={
          <>
          {view === "prices" && (
            <ExportButtons screen="rates" rows={pricing.data?.roomTypes} columns={priceExport}
              facts={[["Days", dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : null], ["Plan", "EP, one guest, room only"]]} />
          )}
          <Segmented<"prices" | "rooms">
            value={view}
            onChange={setView}
            className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
            options={[
              { value: "prices", label: "Prices" },
              { value: "rooms", label: "Rooms left" },
            ]}
          />
          {mayEdit && view === "prices" && offered.length > 0 && (
            <Button variant="primary" onClick={() => setSetting(true)}>Set prices</Button>
          )}
          </>
        }
      />

      {view === "rooms" ? (
        <InventoryGrid
          hotelId={hotelId}
          dates={dates}
          nav={{ from, today: today ?? from, onMove: setFrom }}
          cells={inventory.data.cells}
          restrictions={inventory.data.restrictions}
          mayEdit={mayEdit}
          onDone={refresh}
        />
      ) : pricing.isLoading || !pricing.data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="flex flex-col gap-5">
          <BaseGrid
            hotelId={hotelId}
            dates={dates}
            nav={{ from, today: today ?? from, onMove: setFrom }}
            pricing={pricing.data}
            left={inventory.data.cells}
            days={days.data ?? []}
            mayEdit={mayEdit}
            onDone={refresh}
            suggestions={suggestions.data}
            nearby={nearby.data?.nights ?? []}
          />
          {/* Below the calendar (D27-237 5.3): the calendar is what is read daily. */}
          <SetupCard hotelId={hotelId} pricing={pricing.data} mayEdit={mayEdit} onDone={refresh} />
          <OlderPrices hotelId={hotelId} pricing={pricing.data} mayEdit={mayEdit} onDone={refresh} />
          <ReportLinks hotelId={hotelId} />
        </div>
      )}
      {setting && offered[0] && (
        <BaseDialog hotelId={hotelId} types={offered}
          target={{ roomTypeId: offered[0].id, roomType: offered[0].name, date: from, price: null }}
          onClose={() => setSetting(false)} onDone={refresh} />
      )}
    </Page>
  );
}

/* ── A scrolling grid, shared by both tabs ────────────────────────
   In the Calendar's look (D27-237 5.1): the fortnight's arrows, its range
   and Today in the card's own toolbar; a weekday caption over each day,
   the business date in navy, weekends a grey wash. The label column is
   sticky because the dates run off the right of every screen this is used
   on, and a number with no row label is not information. */

/** The window the arrows move, and the business date Today returns to. */
interface Nav { from: string; today: string; onMove: (from: string) => void }

/** The wash a body cell takes from its day: a weekend, or the business date. */
const dayWash = (d: string, today: string) =>
  d === today ? "bg-ink-900/[0.035]" : dayLabel(d).weekend ? "bg-grey-50" : "";

/** The row-label column: one line, wide enough for "+ per extra adult". */
const LABEL = "sticky left-0 z-10 border-r border-grey-200 px-3.5 max-sm:px-2.5 text-left whitespace-nowrap min-w-38 max-sm:min-w-24 max-sm:w-24 max-sm:whitespace-normal";

function GridShell({ dates, nav, children, corner, tools, occupancy }: {
  dates: string[]; nav: Nav; corner: React.ReactNode; children: React.ReactNode;
  /** The card's own controls on the right of its toolbar (lane RD: the
      Suggestions switch and its key; a phone's room type). */
  tools?: React.ReactNode;
  /** Each night's occupancy, drawn under its date as a capsule (lane RD). */
  occupancy?: Map<string, number | null>;
}) {
  const { from, today, onMove } = nav;
  return (
    <Card className="overflow-hidden max-sm:-mx-5 max-sm:rounded-none max-sm:border-x-0">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-3 sm:py-2.5 border-b border-grey-200">
        <Button variant="secondary" size="icon" aria-label="Previous two weeks"
          onClick={() => onMove(addDays(from, -DAYS))}>
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="secondary" size="icon" aria-label="Next two weeks"
          onClick={() => onMove(addDays(from, DAYS))}>
          <ChevronRight className="size-4" />
        </Button>
        <span className="ml-1.5 text-md font-semibold text-ink-900 tabular whitespace-nowrap">
          {dateShort(from)} – {dateShort(addDays(from, DAYS - 1))}
        </span>
        {from !== today && (
          <Button variant="ghost" size="sm" onClick={() => onMove(today)}>Today</Button>
        )}
        {tools && <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:ml-0 max-sm:w-full">{tools}</div>}
      </div>
      <div className="overflow-x-auto scrollbar-quiet overscroll-x-contain max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-pl-24">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={cn(LABEL, "bg-white border-b text-xs font-medium text-grey-500 whitespace-normal leading-4",
                occupancy ? "h-[76px]" : "h-[50px]")}>
                {corner}
              </th>
              {dates.map((d) => {
                const { dow, day, weekend } = dayLabel(d);
                const isToday = d === today;
                return (
                  <th
                    key={d}
                    className={cn(
                      "border-b border-r border-grey-200 border-r-grey-100 last:border-r-0 px-2 text-center min-w-18",
                      "max-sm:min-w-[calc((100vw-96px)/3.25)] max-sm:snap-start",
                      occupancy ? "h-[76px]" : "h-[50px]",
                      weekend && "bg-grey-50",
                      isToday && "bg-ink-900",
                    )}
                  >
                    {/* Sentence case (the owner's 4 December rule), and under the
                        date how full the night is: why its price moves. */}
                    <span className={cn("block text-xs font-medium",
                      isToday ? "text-white/72" : "text-grey-500")}>{dow}</span>
                    <span className={cn("block text-md font-semibold tabular",
                      isToday ? "text-white" : "text-ink-900")}>{day}</span>
                    {occupancy && (() => {
                      const o = occupancy.get(d) ?? null;
                      return (
                        <span className="mt-1 grid justify-items-center gap-1">
                          <span className={cn("block w-full max-w-12 h-1 rounded-full overflow-hidden", isToday ? "bg-white/12" : "bg-grey-100")}>
                            <span className="block h-full rounded-full bg-brand-orange" style={{ width: `${Math.min(o ?? 0, 100)}%` }} />
                          </span>
                          <span className={cn("block text-xs leading-4 tabular", isToday ? "text-white/72" : "text-grey-500")}>
                            {o === null ? "-" : percent(o, 0)}
                          </span>
                        </span>
                      );
                    })()}
                  </th>
                );
              })}
            </tr>
          </thead>
          {children}
        </table>
      </div>
    </Card>
  );
}

/* ── Inventory ────────────────────────────────────────────────── */

function InventoryGrid({ hotelId, dates, nav, cells, restrictions, mayEdit, onDone }: {
  hotelId: string; dates: string[]; nav: Nav;
  cells: InventoryCell[]; restrictions: Restriction[];
  /* Restrictions are set by the rate setters only, as prices are. */
  mayEdit: boolean;
  onDone: () => void;
}) {
  const [editing, setEditing] = useState<
    { roomTypeId: string; roomType: string; date: string } | null>(null);

  const types = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of cells) if (!seen.has(c.roomTypeId)) seen.set(c.roomTypeId, c.roomType);
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [cells]);

  const at = useMemo(() => {
    const m = new Map<string, InventoryCell>();
    for (const c of cells) m.set(`${c.roomTypeId}/${c.date}`, c);
    return m;
  }, [cells]);

  const ruleAt = useMemo(() => {
    const m = new Map<string, Restriction>();
    for (const r of restrictions) m.set(`${r.roomTypeId}/${r.date}`, r);
    return m;
  }, [restrictions]);

  if (types.length === 0) {
    return (
      <EmptyState title="No room types"
        description="Add room types to this property and both grids fill in." />
    );
  }

  return (
    <>
      <GridShell dates={dates} nav={nav} corner="Room type">
        <tbody>
          {types.map((t) => (
            <tr key={t.id}>
              <th className={cn(LABEL, "bg-white border-b text-sm font-medium text-ink-900")}>
                {t.name}
              </th>
              {dates.map((d) => {
                const cell = at.get(`${t.id}/${d}`);
                const rule = ruleAt.get(`${t.id}/${d}`);
                const closed = rule?.stopSell === true;
                const none = cell && cell.available === 0;
                return (
                  <td
                    key={d}
                    className={cn("border-b border-grey-200 p-0 text-center", dayWash(d, nav.today))}
                  >
                    <button
                      type="button"
                      disabled={!mayEdit}
                      onClick={() => setEditing({
                        roomTypeId: t.id, roomType: t.name, date: d })}
                      className={cn(
                        "w-full min-h-14 px-1 py-1.5",
                        mayEdit && "cursor-pointer transition-colors duration-150 hover:bg-grey-100",
                        closed && "bg-brand-red-50",
                        !closed && none && "bg-brand-yellow-50",
                      )}
                      aria-label={`${t.name} on ${d}`}
                    >
                      {/* Available is the number a person acts on. */}
                      <span className={cn(
                        "block text-lg font-semibold tabular",
                        closed ? "text-danger" : none ? "text-warning-dark" : "text-ink-900",
                      )}>
                        {cell ? cell.available : "-"}
                      </span>
                      <span className="block text-xs text-grey-500 tabular">
                        {cell ? `${cell.sold}/${cell.sellable}` : ""}
                      </span>
                      {/* HELD, NEVER SOLD (267, D27-383 item 8). */}
                      {(cell?.held ?? 0) > 0 && (
                        <span className="block text-xs font-medium text-brand-orange-700 tabular" data-held>
                          {cell!.held} held
                        </span>
                      )}
                      {rule && <RuleMarks rule={rule} />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </GridShell>

      <Legend />

      {editing && (
        <RestrictionDialog
          hotelId={hotelId}
          target={editing}
          existing={ruleAt.get(`${editing.roomTypeId}/${editing.date}`)}
          onClose={() => setEditing(null)}
          onDone={onDone}
        />
      )}
    </>
  );
}

function RuleMarks({ rule }: { rule: Restriction }) {
  return (
    <span className="flex items-center justify-center gap-0.5 mt-0.5">
      {rule.stopSell && <Ban className="size-3 text-danger" aria-label="Stop sell" />}
      {rule.closedArrival && <LogIn className="size-3 text-warning-dark" aria-label="Closed to arrival" />}
      {rule.closedDeparture && <LogOut className="size-3 text-warning-dark" aria-label="Closed to departure" />}
      {(rule.minNights || rule.maxNights) && (
        <span className="text-xs text-grey-600 tabular">
          {rule.minNights ?? ""}
          {rule.minNights && rule.maxNights ? "–" : ""}
          {rule.maxNights ?? ""}
        </span>
      )}
    </span>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-grey-600">
      <span className="flex items-center gap-1.5">
        <span className="inline-block w-6 h-3 rounded-xs bg-brand-red-50 border border-danger" />
        Stop sell
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block w-6 h-3 rounded-xs bg-brand-yellow-50 border border-brand-yellow" />
        Nothing left
      </span>
      <span className="flex items-center gap-1.5">
        <LogIn className="size-3.5 text-warning-dark" /> Closed to arrival
      </span>
      <span className="flex items-center gap-1.5">
        <LogOut className="size-3.5 text-warning-dark" /> Closed to departure
      </span>
      <span className="text-grey-500">
        The small figures are <b>paying rooms sold / sellable</b>. Complimentary
        and tentative rooms hold a room but are left out; occupancy on the reports
        counts complimentary rooms. <b>Held</b> is rooms an allotment keeps for a
        company: not free, and not sold.
      </span>
    </div>
  );
}

/* ── How rates are built ──────────────────────────────────────────── */

function SetupCard({ hotelId, pricing, mayEdit, onDone }: {
  hotelId: string; pricing: Pricing; mayEdit: boolean; onDone: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const { basis } = pricing;
  const derived = pricing.roomTypes.filter((t) => basis && t.id !== basis.roomTypeId);

  return (
    <Card>
      <CardHeader
        title="How rates are built"
        description={basis
          ? `Every room type is derived from ${basis.roomType}. The add-ons ride on every base.`
          : "Each room type has its own base. The add-ons ride on every base."}
        actions={mayEdit && (
          <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
        )}
      />
      <CardBody>
        <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2 text-sm">
          {derived.map((t) => (
            <div key={t.id} className="flex justify-between gap-4">
              <dt className="text-grey-600">{t.name}</dt>
              <dd className={cn("tabular", t.difference ? "text-ink-900" : "text-grey-500")}>
                {t.difference === null ? "-"
                  : t.difference.unit === "percent"
                    ? `${t.difference.amount >= 0 ? "+" : ""}${t.difference.amount}%`
                    : `${t.difference.amount >= 0 ? "+" : "-"}${money(Math.abs(t.difference.amount))}`}
              </dd>
            </div>
          ))}
          {ADDONS.map((a) => (
            <div key={a.key} className="flex justify-between gap-4">
              <dt className="text-grey-600">{a.label}</dt>
              <dd className={cn("tabular", pricing.addons[a.key] === null ? "text-grey-500" : "text-ink-900")}>
                {figure(pricing.addons[a.key])}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-grey-500">
          A base covers one guest, room only. A dash is not set: nothing that needs it is sold.
        </p>
      </CardBody>
      {editing && (
        <SetupDialog hotelId={hotelId} pricing={pricing}
          onClose={() => setEditing(false)} onDone={onDone} />
      )}
    </Card>
  );
}

type Amount = { value: string; free: boolean };
const amountOf = (v: number | null): Amount =>
  ({ value: v === null || v === 0 ? "" : String(v), free: v === 0 });
/** What the form holds, as the API takes it: null clears, 0 only when Free. */
const sent = (a: Amount): number | null =>
  (a.free ? 0 : a.value.trim() === "" ? null : Number(a.value));

function SetupDialog({ hotelId, pricing, onClose, onDone }: {
  hotelId: string; pricing: Pricing; onClose: () => void; onDone: () => void;
}) {
  const [baseType, setBaseType] = useState(pricing.basis?.roomTypeId ?? "");
  const [diffs, setDiffs] = useState(() => Object.fromEntries(pricing.roomTypes.map((t) => [
    t.id, { value: t.difference ? String(t.difference.amount) : "", unit: t.difference?.unit ?? "rupees" },
  ])));
  const [addons, setAddons] = useState(() => Object.fromEntries(
    ADDONS.map((a) => [a.key, amountOf(pricing.addons[a.key])])) as Record<keyof Addons, Amount>);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const steps: (() => Promise<{ ok: true } | { ok: false; reason: string }>)[] = [];
    /* Also when an older base sits on another meal plan: the base is room only (D27-188). */
    if (baseType !== (pricing.basis?.roomTypeId ?? "")
        || (baseType !== "" && pricing.basis?.mealPlan !== "EP")) {
      steps.push(() => setBasis(hotelId, baseType || null));
    }
    if (baseType) {
      for (const t of pricing.roomTypes) {
        if (t.id === baseType) continue;
        const d = diffs[t.id]!;
        const amount = d.value.trim() === "" ? null : Number(d.value);
        if (amount === (t.difference?.amount ?? null)
            && (amount === null || d.unit === t.difference?.unit)) continue;
        steps.push(() => setAddon(hotelId, {
          kind: "room_type", roomTypeId: t.id, amount, unit: d.unit as "rupees" | "percent",
        }));
      }
    }
    for (const a of ADDONS) {
      const amount = sent(addons[a.key]);
      if (amount === pricing.addons[a.key]) continue;
      steps.push(() => setAddon(hotelId, {
        kind: a.kind, ...(a.plan ? { mealPlan: a.plan } : {}),
        amount, ...(amount === 0 ? { free: true } : {}),
      }));
    }
    for (const step of steps) {
      const res = await step();
      if (!res.ok) {
        setSaving(false);
        onDone();
        return toast.error("Not saved", res.reason);
      }
    }
    setSaving(false);
    toast.success("Saved", "Every price follows the base and the add-ons.");
    onClose();
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="How rates are built">
        <div className="space-y-4">
          <Field label="Room types" hint="Derived: the others are the base room type plus a difference.">
            {(f) => (
              <NativeSelect {...fieldProps(f)} value={baseType}
                onChange={(e) => setBaseType(e.target.value)}>
                <option value="">Each room type has its own base</option>
                {pricing.roomTypes.map((t) => (
                  <option key={t.id} value={t.id}>Derived from {t.name}</option>
                ))}
              </NativeSelect>
            )}
          </Field>

          {baseType && pricing.roomTypes.filter((t) => t.id !== baseType).map((t) => (
            <div key={t.id} className="grid grid-cols-[1fr_auto] gap-3 items-end">
              <Field label={`${t.name}: more than the base`}>
                {(f) => (
                  <Input {...fieldProps(f)} type="number" inputMode="decimal" numeric
                    value={diffs[t.id]!.value} placeholder="-"
                    onChange={(e) => setDiffs({ ...diffs, [t.id]: { ...diffs[t.id]!, value: e.target.value } })} />
                )}
              </Field>
              <NativeSelect aria-label={`${t.name}: rupees or percent`}
                value={diffs[t.id]!.unit}
                onChange={(e) => setDiffs({ ...diffs, [t.id]: { ...diffs[t.id]!, unit: e.target.value as "rupees" | "percent" } })}>
                <option value="rupees">₹</option>
                <option value="percent">%</option>
              </NativeSelect>
            </div>
          ))}

          {ADDONS.map((a) => (
            <div key={a.key} className="grid grid-cols-[1fr_auto] gap-3 items-end">
              <Field label={a.label}>
                {(f) => (
                  <Input {...fieldProps(f)} type="number" inputMode="decimal" min={0} numeric
                    value={addons[a.key].free ? "0" : addons[a.key].value} placeholder="-"
                    disabled={addons[a.key].free}
                    onChange={(e) => setAddons({ ...addons, [a.key]: { value: e.target.value, free: false } })} />
                )}
              </Field>
              <Checkbox label="Free" checked={addons[a.key].free}
                onCheckedChange={(on) => setAddons({ ...addons, [a.key]: { value: "", free: on } })} />
            </div>
          ))}

          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="flex-1">Cancel</Button>
            </DialogClose>
            <Button variant="primary" className="flex-1" disabled={saving}
              onClick={() => void save()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── The calendar: each type's base, its suggestion, and each day's run ──
   SUGGESTIONS INSIDE THE CALENDAR (lane RD, the owner's yes of 11 December).
   Each night: the price, under it the suggestion with its arrow (orange only
   at 5% or more off the price, grey under that; the Suggestions switch hides
   the line), then the rooms left. Under the room types, Rivals' lowest. A
   room type's floor and ceiling sit in its row header, edited from a pencil.
   A night tapped opens a popover (a bottom sheet on a phone): now, the
   suggestion, rivals, the reason, the price filled in and Approve. Nights
   dragged across (or shift-clicked) in one room type get one outline and a
   bar: Approve these N, or Set one price - one call, all or nothing.
   Approving changes only Fidato's Rates; nothing goes to the booking sites.
   Every figure is the server's; a missing one is a dash, never a nought. */

const PHONE = "(max-width: 639px)";
function usePhone(): boolean {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia?.(PHONE); m?.addEventListener("change", on); return () => m?.removeEventListener("change", on); },
    () => window.matchMedia?.(PHONE).matches ?? false,
    () => false,
  );
}

/** How far a suggestion is from the price now, as a fraction; null with none. */
const gapOf = (s: SuggestedNight | undefined) =>
  !s || s.suggested === null || s.current === null || s.current === 0 || s.suggested === s.current
    ? null : (s.suggested - s.current) / s.current;
/** The suggestion is orange only at 5% or more off (the owner's yes, 11 December). */
const LOUD = 0.05;
const arrow = (gap: number) => (gap > 0 ? "↑" : "↓");

interface Sel { typeId: string; from: string; to: string }

function BaseGrid({ hotelId, dates, nav, pricing, left, days, mayEdit, onDone, suggestions, nearby }: {
  hotelId: string; dates: string[]; nav: Nav; pricing: Pricing;
  /** The Rooms left tab's own read: what is left of each type on each day (5.2). */
  left: InventoryCell[];
  days: RateDay[]; mayEdit: boolean; onDone: () => void;
  /** The revenue service's suggestions, through its front door; undefined while unread or refused. */
  suggestions: Suggestions | undefined;
  /** Rivals' lowest per night (market-rates' front door). */
  nearby: CheckedNight[];
}) {
  const qc = useQueryClient();
  const phone = usePhone();
  const [editing, setEditing] = useState<
    { roomTypeId: string; roomType: string; date: string; price: number | null } | null>(null);
  const [showSug, setShowSug] = useState(true);
  const [open, setOpen] = useState<{ typeId: string; date: string } | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [anchor, setAnchor] = useState<{ typeId: string; date: string } | null>(null);
  /* The night tapped last, where a shift-click's run starts. */
  const lastTap = useRef<{ typeId: string; date: string } | null>(null);
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const [phoneType, setPhoneType] = useState<string>("");
  const plan = "EP";            // the base: one guest, room only (D27-188)

  const at = useMemo(() => {
    const m = new Map<string, PricingCell>();
    for (const c of pricing.cells) if (c.mealPlan === plan) m.set(`${c.roomTypeId}/${c.date}`, c);
    return m;
  }, [pricing.cells, plan]);
  const leftAt = useMemo(() => new Map(left.map((c) => [`${c.roomTypeId}/${c.date}`, c.available])), [left]);
  const dayAt = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const sugAt = useMemo(() => new Map((suggestions?.nights ?? []).map((n) => [`${n.roomTypeId}/${n.date}`, n])), [suggestions]);
  const boundsOf = useMemo(() => new Map((suggestions?.roomTypes ?? []).map((t) => [t.id, t])), [suggestions]);
  const rivalOn = useMemo(() => new Map(nearby.map((n) => [n.date, nearbySummary(n)?.lowest ?? null])), [nearby]);
  const occupancy = useMemo(() => new Map(days.map((d) => [d.date, d.occupancy])), [days]);

  if (pricing.roomTypes.length === 0) {
    return <EmptyState title="No room types" description="Add room types and the calendar fills in." />;
  }

  /* Mode b: only the base room type's base is typed here; the rest follow it. */
  /* An Independent type (no difference from the master, D27-258 Q2) types its own base too. */
  const editable = (id: string) => mayEdit && (!pricing.basis || pricing.basis.roomTypeId === id
    || pricing.roomTypes.find((t) => t.id === id)?.difference === null);
  /* Approve is the owner's, an Admin's or the GM's (the server's mayApprove),
     on a type with its own rate and a floor and ceiling. */
  const approvable = (id: string) => {
    const b = boundsOf.get(id);
    return Boolean(suggestions?.mayApprove && b && !b.follows && b.floor !== null && b.ceiling !== null);
  };
  const sugOn = showSug && Boolean(suggestions);
  const MORE: { label: string; show: (d: RateDay) => string }[] = [
    { label: "ADR", show: (d) => (d.adr === null ? "-" : money(d.adr)) },
    { label: "Revenue", show: (d) => money(d.revenue) },
  ];
  const phoneTypeId = phoneType || pricing.roomTypes[0]!.id;
  const inSel = (typeId: string, d: string) => Boolean(sel && sel.typeId === typeId && d >= sel.from && d <= sel.to);
  const refreshAll = () => { void qc.invalidateQueries({ queryKey: ["revenue-suggestions", hotelId] }); onDone(); };

  /* Arrow keys move across the nights and the room types; Enter opens. */
  const move = (e: React.KeyboardEvent, r: number, c: number) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!step) return;
    const next = document.querySelector<HTMLElement>(`[data-cell="${r + step[0]!},${c + step[1]!}"]`);
    if (next) { e.preventDefault(); next.focus(); }
  };

  const openType = open ? pricing.roomTypes.find((t) => t.id === open.typeId) : undefined;
  const panel = open && openType ? (
    <NightPanel key={`${open.typeId}/${open.date}`}
      hotelId={hotelId} roomType={openType.name} date={open.date}
      price={at.get(`${open.typeId}/${open.date}`)?.price ?? null}
      night={sugAt.get(`${open.typeId}/${open.date}`)}
      bounds={boundsOf.get(open.typeId)}
      rival={rivalOn.get(open.date) ?? null}
      mayApprove={approvable(open.typeId)}
      onApproved={() => { setOpen(null); refreshAll(); }}
      onSetPrice={editable(open.typeId) ? () => {
        const cell = at.get(`${open.typeId}/${open.date}`);
        const older = cell?.source === "rack" || (cell?.covers ?? 1) > 1;
        setEditing({ roomTypeId: open.typeId, roomType: openType.name, date: open.date,
          price: older || cell?.source === "derived" ? null : cell?.price ?? null });
        setOpen(null);
      } : undefined}
    />
  ) : null;

  const tools = (
    <>
      {/* A phone shows one room type at a time (3.25 nights in view). */}
      {phone && pricing.roomTypes.length > 1 && (
        <Segmented<string> value={phoneTypeId} onChange={setPhoneType} className="flex w-full [&>button]:flex-1"
          options={pricing.roomTypes.map((t) => ({ value: t.id, label: t.name }))} />
      )}
      {suggestions && (
        <>
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-ink-900 cursor-pointer select-none">
            <Switch checked={showSug} onCheckedChange={setShowSug} />
            Suggestions
          </label>
          {showSug && (
            <span className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs leading-4 text-grey-600">
              <span><b className="font-semibold text-brand-orange-700">↑ ↓</b> suggested, 5% or more off</span>
              <span><b className="font-semibold text-grey-500">↑ ↓</b> under 5%</span>
            </span>
          )}
        </>
      )}
    </>
  );

  return (
    <>
      <GridShell dates={dates} nav={nav} corner="Base, one guest, room only" tools={tools} occupancy={occupancy}>
        {pricing.roomTypes.map((t, ri) => {
          const b = boundsOf.get(t.id);
          const isOpen = unfolded.has(t.id);
          return (
          <tbody key={t.id} aria-label={t.name} className={cn(phone && t.id !== phoneTypeId && "hidden")}>
            <tr>
              <th className={cn(LABEL, "bg-white border-b h-16 align-middle")}>
                {/* Desktop: the name and floor to ceiling (common region). A
                    phone: the three lines' names, as the cells read. */}
                <span className="max-sm:hidden flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-ink-900">{t.name}</span>
                  {b && !b.follows && (
                    <Bounds hotelId={hotelId} type={t.name} id={t.id} floor={b.floor} ceiling={b.ceiling}
                      may={Boolean(suggestions?.mayApprove)} onSaved={refreshAll} />
                  )}
                </span>
                <span className={cn("sm:hidden grid text-xs leading-4 font-normal text-grey-500", sugOn ? "grid-rows-[20px_16px_16px]" : "grid-rows-[20px_16px]")}>
                  <span className="leading-5">Price</span>
                  {sugOn ? <span>Suggested</span> : null}
                  <span>Left</span>
                </span>
              </th>
              {dates.map((d, ci) => {
                const cell = at.get(`${t.id}/${d}`);
                const rooms = leftAt.get(`${t.id}/${d}`);
                const older = cell?.source === "rack" || (cell?.covers ?? 1) > 1;
                const derived = cell?.source === "derived";
                const s = sugAt.get(`${t.id}/${d}`);
                const gap = gapOf(s);
                const picked = inSel(t.id, d);
                const first = picked && d === sel!.from;
                const last = picked && d === sel!.to;
                /* Three levelled lines: the base, the suggestion, the rooms
                   left (5.2). The suggestion's line is kept empty, not
                   dropped, so every price in a row shares its baseline. */
                const content = (
                  <span className={cn("grid place-content-center", sugOn ? "grid-rows-[20px_16px_16px]" : "grid-rows-[20px_16px]")}>
                    {cell?.price === null || cell?.price === undefined ? (
                      <span className="text-sm leading-5 text-grey-500">-</span>
                    ) : (
                      <span className={cn(
                        "text-sm leading-5 tabular",
                        older ? "text-grey-400"
                          : derived ? "text-grey-600" : "text-ink-900 font-semibold",
                      )}>
                        {money(cell.price)}
                      </span>
                    )}
                    {sugOn && (
                      <span className={cn("text-xs leading-4 tabular whitespace-nowrap",
                        gap === null ? "" : Math.abs(gap) >= LOUD ? "text-brand-orange-700 font-semibold" : "text-grey-500 font-medium")}>
                        {gap === null ? "" : `${arrow(gap)} ${number(s!.suggested!)}`}
                      </span>
                    )}
                    <span className={cn("text-xs leading-4 tabular",
                      rooms === 0 ? "text-brand-red-700" : "text-grey-500")}>
                      {rooms === undefined ? "-" : `${rooms} left`}
                    </span>
                  </span>
                );
                const title = older
                  ? `A price set before, covering ${cell?.covers ?? 2} guests`
                  : derived ? `From ${pricing.basis?.roomType ?? "the base room type"}` : undefined;
                const isOpenCell = open?.typeId === t.id && open.date === d;
                return (
                  <td key={d} className={cn("border-b border-r border-grey-200 border-r-grey-100 last:border-r-0 p-0 text-center",
                    dayWash(d, nav.today))}>
                    {editable(t.id) || approvable(t.id) ? (
                      <Popover open={!phone && isOpenCell} onOpenChange={(o) => setOpen(o ? { typeId: t.id, date: d } : null)}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            data-cell={`${ri},${ci}`}
                            onKeyDown={(e) => { move(e, ri, ci); if (e.key === "Escape") setSel(null); }}
                            onPointerDown={(e) => {
                              if (e.pointerType === "mouse" && e.button === 0 && approvable(t.id) && !e.shiftKey) setAnchor({ typeId: t.id, date: d });
                            }}
                            onPointerEnter={(e) => {
                              if (e.buttons !== 1 || !anchor || anchor.typeId !== t.id || anchor.date === d) return;
                              setOpen(null);
                              setSel({ typeId: t.id, from: anchor.date < d ? anchor.date : d, to: anchor.date < d ? d : anchor.date });
                            }}
                            onPointerUp={() => setAnchor(null)}
                            onClick={(e) => {
                              /* Shift-click: the nights from the last one tapped to this one. */
                              if (e.shiftKey && approvable(t.id)) {
                                e.preventDefault();
                                const from = sel?.typeId === t.id ? sel.from : lastTap.current?.typeId === t.id ? lastTap.current.date : d;
                                setOpen(null);
                                setSel({ typeId: t.id, from: from < d ? from : d, to: from < d ? d : from });
                                return;
                              }
                              lastTap.current = { typeId: t.id, date: d };
                              if (sel && !picked) setSel(null);
                              if (picked) e.preventDefault();
                            }}
                            title={title}
                            className={cn(
                              "w-full h-16 px-1 cursor-pointer transition-colors duration-150 select-none",
                              "hover:bg-grey-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-orange",
                              isOpenCell && "ring-2 ring-inset ring-ink-900 rounded-sm",
                              picked && "bg-ink-900/[0.04]",
                              picked && "shadow-[inset_0_2px_0_var(--color-ink-900),inset_0_-2px_0_var(--color-ink-900)]",
                              first && "shadow-[inset_2px_0_0_var(--color-ink-900),inset_0_2px_0_var(--color-ink-900),inset_0_-2px_0_var(--color-ink-900)] rounded-l-sm",
                              last && "shadow-[inset_-2px_0_0_var(--color-ink-900),inset_0_2px_0_var(--color-ink-900),inset_0_-2px_0_var(--color-ink-900)] rounded-r-sm",
                              first && last && "shadow-[inset_0_0_0_2px_var(--color-ink-900)] rounded-sm",
                            )}
                            aria-label={`${t.name} on ${d}`}
                            aria-pressed={picked || undefined}
                          >
                            {content}
                          </button>
                        </PopoverTrigger>
                        {!phone && isOpenCell && (
                          <PopoverContent sideOffset={8} className="w-[300px] rounded-lg px-4 pt-3.5 pb-4">
                            {panel}
                          </PopoverContent>
                        )}
                      </Popover>
                    ) : (
                      <div className="h-16 px-1 grid place-items-center" title={title}>{content}</div>
                    )}
                  </td>
                );
              })}
            </tr>
            {/* The add-ons' break-up (D27-237), folded behind a chevron per
                room type, closed by default (lane RD, the owner's yes). */}
            <tr>
              <th className={cn(LABEL, "bg-white border-b p-0")}>
                <button type="button" aria-expanded={isOpen}
                  aria-label={`${t.name}: add-ons`}
                  onClick={() => setUnfolded((s) => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}
                  className="w-full h-9 pointer-coarse:h-11 px-3.5 max-sm:px-2.5 flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-grey-600 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-orange">
                  {isOpen ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
                  Add-ons
                </button>
              </th>
              <td colSpan={dates.length} className="border-b border-grey-200" />
            </tr>
            {isOpen && <BreakupRows hotelId={hotelId} roomTypeId={t.id} sleeps={t.maxOccupancy} dates={dates} today={nav.today} />}
          </tbody>
          );
        })}
        {/* Rivals' lowest: one quiet reference row under the room types. */}
        {nearby.length > 0 && (
          <tbody aria-label="Rivals' lowest">
            <tr>
              <th className={cn(LABEL, "bg-white border-b h-11 text-sm font-medium text-grey-600")}>
                <span className="max-sm:hidden">Rivals' lowest</span><span className="sm:hidden text-xs">Rivals</span>
              </th>
              {dates.map((d) => {
                const r = rivalOn.get(d) ?? null;
                return (
                  <td key={d} className={cn("border-b border-r border-grey-100 last:border-r-0 px-1 text-center text-sm tabular",
                    r === null ? "text-grey-500" : "text-grey-600", dayWash(d, nav.today))}>
                    {r === null ? "-" : number(r)}
                  </td>
                );
              })}
            </tr>
          </tbody>
        )}
        {/* How each day sold. Its occupancy is under each date now. */}
        <tbody aria-label="How the day sold">
          <tr className="border-t border-grey-300">
            <th className={cn(LABEL, "bg-white border-b h-10 text-sm font-semibold text-ink-900")}>Paying rooms sold</th>
            {dates.map((d) => {
              const day = dayAt.get(d);
              return (
                <td key={d} className={cn("border-b border-r border-grey-100 last:border-r-0 px-1 text-center text-sm font-semibold text-ink-900 tabular",
                  dayWash(d, nav.today))}>
                  {day ? day.paidSold : "-"}
                </td>
              );
            })}
          </tr>
          {MORE.map((p) => (
            <tr key={p.label}>
              <th className={cn(LABEL, "bg-white border-b h-10 text-sm font-medium text-grey-600")}>{p.label}</th>
              {dates.map((d) => {
                const day = dayAt.get(d);
                return (
                  <td key={d} className={cn("border-b border-r border-grey-100 last:border-r-0 px-1 text-center text-sm tabular text-grey-700",
                    dayWash(d, nav.today))}>
                    {day ? p.show(day) : "-"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </GridShell>

      {sel && !phone && (
        <SelectionBar hotelId={hotelId} sel={sel}
          roomType={pricing.roomTypes.find((t) => t.id === sel.typeId)?.name ?? ""}
          nights={dates.filter((d) => d >= sel.from && d <= sel.to).map((d) => sugAt.get(`${sel.typeId}/${d}`))}
          onClose={() => setSel(null)} onApproved={() => { setSel(null); refreshAll(); }} />
      )}

      {phone && (
        <BottomSheet open={Boolean(open)} onOpenChange={(o) => { if (!o) setOpen(null); }}
          title={open && openType ? `${openType.name}, ${nightName(open.date)}` : ""}>
          {panel}
        </BottomSheet>
      )}

      {mayEdit && (
        <p className="-mt-2 text-sm text-grey-600">
          Tap any price to change it, for that day or through a later day.
          {suggestions ? " Approving a suggestion changes only Fidato's Rates; nothing is sent to the booking sites." : ""}
        </p>
      )}
      <div className="-mt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-grey-600">
        <span><b className="text-ink-900">4,000</b> a base</span>
        <span className="text-grey-600">4,000 from the base room type</span>
        <span className="text-grey-400">4,000 a price set before (covers 2)</span>
        <span className="text-grey-500">- not priced</span>
        <span className="text-grey-500">3 left: rooms of the type still to sell that day</span>
        <span className="text-grey-500">
          Paying rooms sold, ADR and revenue leave complimentary rooms and day use out;
          occupancy counts complimentary rooms, as the reports do.
        </span>
      </div>

      {editing && (
        <BaseDialog hotelId={hotelId} target={editing}
          onClose={() => setEditing(null)} onDone={onDone} />
      )}
    </>
  );
}

/** "Sat 12 Dec": the night as the popover's title says it. */
const nightName = (d: string) => {
  const { dow, day } = dayLabel(d);
  return `${dow} ${day} ${new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}`;
};

/* Floor to ceiling in the row header, edited from a pencil popover; saved
   through the revenue service's own floor and ceiling call. */
function Bounds({ hotelId, type, id, floor, ceiling, may, onSaved }: {
  hotelId: string; type: string; id: string; floor: number | null; ceiling: number | null; may: boolean; onSaved: () => void;
}) {
  const [opened, setOpened] = useState(false);
  const [f, setF] = useState(floor === null ? "" : String(floor));
  const [c, setC] = useState(ceiling === null ? "" : String(ceiling));
  const save = useMutation({
    mutationFn: () => setBounds(hotelId, id, f === "" ? null : Number(f), c === "" ? null : Number(c)),
    onSuccess: () => { toast.success("Floor and ceiling saved"); setOpened(false); onSaved(); },
    onError: (e) => toast.error("Not saved", e instanceof Error ? e.message : String(e)),
  });
  const words = floor === null || ceiling === null ? "Floor and ceiling" : `${money(floor)} to ${money(ceiling)}`;
  if (!may) return <span className="text-xs leading-4 text-grey-500 tabular">{floor === null ? "" : words}</span>;
  return (
    <Popover open={opened} onOpenChange={(o) => { setOpened(o); if (o) { setF(floor === null ? "" : String(floor)); setC(ceiling === null ? "" : String(ceiling)); } }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${type}: floor and ceiling`}
          className="inline-flex items-center gap-1 text-xs leading-4 text-grey-500 tabular hover:text-ink-900 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-brand-orange rounded-xs">
          {words}<Pencil className="size-3" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent sideOffset={8} className="w-[260px] rounded-lg p-4">
        <p className="text-sm font-semibold text-ink-900 mb-3">{type}: floor and ceiling</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Floor (₹)">
            {(p) => <Input {...fieldProps(p)} numeric type="number" min={1} value={f} onChange={(e) => setF(e.target.value)} />}
          </Field>
          <Field label="Ceiling (₹)">
            {(p) => <Input {...fieldProps(p)} numeric type="number" min={1} value={c} onChange={(e) => setC(e.target.value)} />}
          </Field>
        </div>
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* One night, opened: now, the suggestion and how far off, rivals' lowest, the
   reason in one line, the price filled in and Approve. */
function NightPanel({ hotelId, roomType, date, price, night, bounds, rival, mayApprove, onApproved, onSetPrice }: {
  hotelId: string; roomType: string; date: string; price: number | null;
  night: SuggestedNight | undefined; bounds: Suggestions["roomTypes"][number] | undefined;
  rival: number | null; mayApprove: boolean; onApproved: () => void; onSetPrice: (() => void) | undefined;
}) {
  const gap = gapOf(night);
  /* null until typed over: the suggestions may load after the night is opened (INV-10). */
  const [own, setOwn] = useState<string | null>(null);
  const typed = own ?? String(night?.suggested ?? "");
  const approve = useMutation({
    mutationFn: () => approveRate(hotelId, night!.roomTypeId, date, Number(typed), night!.current!),
    onSuccess: (r) => { toast.success(`${dateShort(date)}: ${money(r.from)} to ${money(r.to)}`, "Approved. The rate on Rates has changed."); onApproved(); },
    onError: (e) => toast.error("Not approved", e instanceof Error ? e.message : String(e)),
  });
  const now = night?.current ?? price;
  const why = night?.line ?? night?.why ?? null;
  const rows: Array<[string, React.ReactNode, boolean]> = [
    ["Now", now === null ? "-" : money(now), false],
    ["Suggested", night?.suggested == null ? "-"
      : `${money(night.suggested)}${gap === null ? "" : ` ${arrow(gap)} ${Math.round(Math.abs(gap) * 100)}%`}`,
      gap !== null && Math.abs(gap) >= LOUD],
    ["Rivals' lowest", rival === null ? "-" : money(rival), false],
  ];
  return (
    <div>
      <p className="max-sm:hidden text-md font-semibold text-ink-900 mb-1.5">{roomType}, {nightName(date)}</p>
      <dl>
        {rows.map(([k, v, loud]) => (
          <div key={k} className="flex justify-between gap-3 py-1.5 border-t border-grey-100 text-sm leading-5">
            <dt className="text-grey-500 whitespace-nowrap">{k}</dt>
            <dd className={cn("tabular whitespace-nowrap", v === "-" ? "text-grey-500" : loud ? "text-brand-orange-700 font-semibold" : "font-medium text-grey-700")}>{v}</dd>
          </div>
        ))}
      </dl>
      {why && <p className="pt-2 border-t border-grey-100 text-sm leading-5 text-grey-600">{why}</p>}
      {night?.offer && <p className="mt-1 text-xs leading-4 text-grey-500">{night.offer}</p>}
      {mayApprove && night?.suggested != null && night.current !== null && (
        <div className="mt-3 flex gap-2">
          <Input numeric type="number" aria-label={`Rate for ${dateShort(date)}`} className="flex-1"
            value={typed} onChange={(e) => setOwn(e.target.value)} />
          <Button variant="primary" loading={approve.isPending}
            disabled={typed === "" || Number(typed) === night.current}
            onClick={() => approve.mutate()}>Approve</Button>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-xs leading-4 text-grey-500 tabular">
          {bounds && !bounds.follows && bounds.floor !== null && bounds.ceiling !== null
            ? `Floor ${money(bounds.floor)}, ceiling ${money(bounds.ceiling)}` : ""}
        </p>
        {onSetPrice && <Button size="sm" variant="ghost" className="-mr-3" onClick={onSetPrice}>Set prices</Button>}
      </div>
    </div>
  );
}

/* The dark bar under selected nights: Approve these N (each night its own
   suggestion) or Set one price (one typed price for them all). One call,
   all or nothing; the server refuses the whole run in words. */
function SelectionBar({ hotelId, sel, roomType, nights, onClose, onApproved }: {
  hotelId: string; sel: Sel; roomType: string;
  nights: Array<SuggestedNight | undefined>; onClose: () => void; onApproved: () => void;
}) {
  const [one, setOne] = useState<string | null>(null);
  const priced = nights.filter((n): n is SuggestedNight => Boolean(n && n.current !== null));
  const suggested = priced.filter((n) => n.suggested !== null && n.suggested !== n.current);
  const range = (xs: number[]) => {
    if (xs.length === 0) return "-";
    const lo = Math.min(...xs), hi = Math.max(...xs);
    return lo === hi ? money(lo) : `${money(lo)} to ${money(hi)}`;
  };
  const go = useMutation({
    mutationFn: (list: { night: string; rate: number; seen: number }[]) => approveNights(hotelId, sel.typeId, list),
    onSuccess: (r) => { toast.success(`${roomType}: ${r.approved.length} ${r.approved.length === 1 ? "night" : "nights"} approved`, "The rates on Rates have changed."); onApproved(); },
    onError: (e) => toast.error("Not approved", e instanceof Error ? e.message : String(e)),
  });
  const n = nights.length;
  const month = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  const span = sel.from === sel.to ? nightName(sel.from)
    : month(sel.from) === month(sel.to) ? `${dayLabel(sel.from).day} to ${dayLabel(sel.to).day} ${month(sel.to)}`
      : `${dayLabel(sel.from).day} ${month(sel.from)} to ${dayLabel(sel.to).day} ${month(sel.to)}`;
  return (
    <div className="sticky bottom-4 z-20 -mt-2 flex justify-center pointer-events-none">
      <div role="region" aria-label="Selected nights"
        className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg bg-ink-900 text-white pl-4 pr-2 py-2 shadow-overlay">
        <span className="flex flex-col mr-2">
          <b className="text-sm leading-5 font-semibold whitespace-nowrap">{roomType}, {span}</b>
          <small className="text-xs leading-4 text-white/72 tabular whitespace-nowrap">
            {n} {n === 1 ? "night" : "nights"} at {range(priced.map((x) => x.current!))} now, suggested {range(suggested.map((x) => x.suggested!))}
          </small>
        </span>
        {one === null ? (
          <>
            <Button variant="primary" disabled={suggested.length === 0} loading={go.isPending}
              onClick={() => go.mutate(suggested.map((x) => ({ night: x.date, rate: x.suggested!, seen: x.current! })))}>
              {`Approve these ${suggested.length}`}
            </Button>
            <Button variant="ghost" className="text-white ring-1 ring-inset ring-white/30 hover:bg-white/10" onClick={() => setOne("")}>Set one price</Button>
          </>
        ) : (
          <>
            <Input numeric type="number" min={1} aria-label="One price for these nights" className="w-28 text-ink-900"
              value={one} onChange={(e) => setOne(e.target.value)} />
            <Button variant="primary" disabled={one === "" || priced.length === 0} loading={go.isPending}
              onClick={() => go.mutate(priced.map((x) => ({ night: x.date, rate: Number(one), seen: x.current! })))}>
              Approve
            </Button>
          </>
        )}
        <button type="button" aria-label="Clear the selection" onClick={onClose}
          className="grid place-items-center size-9 pointer-coarse:size-11 rounded-md text-white/72 hover:text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-orange">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/* ── A room type's break-up (D27-206; folded behind a chevron since lane RD) ─────
   What the room really sells for on each day: for two guests on room only
   and on each meal plan, and what a further guest adds. EVERY FIGURE IS
   THE SERVER'S - app.tariff_for's, through GET /pricing?breakup= - so an
   older "covers 2" price shows what it sells for and nothing is added up
   here. Not set is a dash, never a zero. */
function BreakupRows({ hotelId, roomTypeId, sleeps, dates, today }: {
  hotelId: string; roomTypeId: string; sleeps: number; dates: string[]; today: string;
}) {
  const q = useQuery({
    queryKey: ["pricing-breakup", hotelId, dates[0], roomTypeId],
    queryFn: () => getBreakup(hotelId, dates[0]!, dates.length, roomTypeId),
  });
  const at = new Map((q.data ?? []).map((d) => [d.date, d]));
  const guests = q.data?.[0]?.guests ?? 2;
  const who = guests === 1 ? "1 guest" : `${guests} guests`;
  const ROWS: { label: string; pick: (d: BreakupDay) => number | null }[] = [
    /* A room that sleeps one: its base line is this row already. */
    ...(guests > 1 ? [{ label: who, pick: (d: BreakupDay) => d.EP }] : []),
    { label: `CP · ${who}`, pick: (d) => d.CP },
    { label: `MAP · ${who}`, pick: (d) => d.MAP },
    { label: `AP · ${who}`, pick: (d) => d.AP },
    { label: `AI · ${who}`, pick: (d) => d.AI },
    /* Only where a further guest fits: a guest who can never be sold must
       not show a figure (the owner, D27-206) - the same rule as the dash. */
    ...(sleeps > guests ? [
      { label: "+ per extra adult", pick: (d: BreakupDay) => d.extraAdult },
      { label: "+ per extra child", pick: (d: BreakupDay) => d.extraChild },
    ] : []),
  ];
  return (
    <>
      {ROWS.map((r) => (
        <tr key={r.label}>
          <th className={cn(LABEL, "bg-white border-b h-10 text-sm font-medium text-grey-600")}>
            {r.label}
          </th>
          {dates.map((d) => {
            const day = at.get(d);
            return (
              <td key={d} className={cn("border-b border-r border-grey-100 last:border-r-0 px-1 text-center text-sm tabular text-grey-700",
                dayWash(d, today))}>
                {q.isLoading ? "…" : figure(day ? r.pick(day) : null)}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

/* A tapped price (one room type, from its day) and "Set prices" (`types`:
   the room type and the first day are chosen here) - one dialog, one call. */
function BaseDialog({ hotelId, target, types, onClose, onDone }: {
  hotelId: string;
  target: { roomTypeId: string; roomType: string; date: string; price: number | null };
  types?: { id: string; name: string }[];
  onClose: () => void; onDone: () => void;
}) {
  const [typeId, setTypeId] = useState(target.roomTypeId);
  const [from, setFrom] = useState(target.date);
  const roomType = types?.find((t) => t.id === typeId)?.name ?? target.roomType;
  const [price, setPrice] = useState(target.price === null || target.price === 0 ? "" : String(target.price));
  /* X-1 (D27-120): 0 only when ticked Free; empty is not priced yet. */
  const [free, setFree] = useState(target.price === 0);
  const [until, setUntil] = useState(target.date);
  const [saving, setSaving] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  const nights = Math.max(1,
    Math.round((Date.parse(`${until}T00:00:00Z`)
      - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);

  const save = async (clearing: boolean) => {
    setSaving(true);
    const res = await setBasePrice(hotelId, {
      roomTypeId: typeId,
      from,
      /* Half-open: `to` is the first day NOT covered. */
      to: addDays(until, 1),
      price: clearing ? null : free ? 0 : Number(price),
      ...(free && !clearing ? { free } : {}),
    });
    setSaving(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    toast.success(clearing ? "Base cleared" : "Base set",
      `${roomType} · ${nights} ${nights === 1 ? "day" : "days"} from ${dateShort(from)}`);
    onClose();
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={types ? "Set prices" : `${roomType} · base`}>
        <div className="space-y-4">
          {types && (
            <>
              <Field label="Room type">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={typeId}
                    onChange={(e) => setTypeId(e.target.value)}>
                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="From" hint="The first day this base applies to.">
                {(f) => (
                  <Input {...fieldProps(f)} type="date" value={from}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      if (until < e.target.value) setUntil(e.target.value);
                    }} />
                )}
              </Field>
            </>
          )}
          <Field label="Base per night" hint="One guest, room only. The add-ons follow it.">
            {(f) => (
              <Input {...fieldProps(f)} ref={first}
                type="number" inputMode="decimal" min={0}
                value={free ? "0" : price} onChange={(e) => setPrice(e.target.value)}
                disabled={free} className="text-lg tabular" />
            )}
          </Field>
          <Checkbox label="Free" checked={free} onCheckedChange={setFree} />
          <Field label="Through" hint="The last day this base applies to.">
            {(f) => (
              <Input {...fieldProps(f)} type="date" min={from}
                value={until} onChange={(e) => setUntil(e.target.value)} />
            )}
          </Field>
          <p className="text-sm text-grey-600">
            {nights === 1
              ? `${dateShort(from)} only.`
              : `${nights} days, ${dateShort(from)} through ${dateShort(until)}.`}
          </p>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="flex-1">Cancel</Button>
            </DialogClose>
            {target.price !== null && (
              <Button variant="secondary" disabled={saving} onClick={() => void save(true)}>
                Clear
              </Button>
            )}
            <Button variant="primary" className="flex-1"
              disabled={saving || (price.trim() === "" && !free)}
              onClick={() => void save(false)}>
              {saving ? "Saving…" : "Set base"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Prices typed before the change, kept exactly (D27-194) ────────── */

function OlderPrices({ hotelId, pricing, mayEdit, onDone }: {
  hotelId: string; pricing: Pricing; mayEdit: boolean; onDone: () => void;
}) {
  const [removing, setRemoving] = useState<{ what: string; run: () => Promise<{ ok: boolean; reason?: string }> } | null>(null);
  const name = (id: string) => pricing.roomTypes.find((t) => t.id === id)?.name ?? "";
  const racks = pricing.roomTypes.filter((t) => t.rack !== null);
  if (pricing.older.length === 0 && racks.length === 0) return null;

  return (
    <Card>
      <CardHeader title="Prices set before"
        description="Kept exactly as they were: each covers the guests it always did, and wins over the base on its dates." />
      <CardBody className="pt-0">
        <ul className="divide-y divide-grey-100">
          {pricing.older.map((o) => {
            const what = `${name(o.roomTypeId)} · ${o.mealPlan} · ${money(o.price)}, covers ${o.covers}`;
            return (
              <li key={o.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="text-ink-900">{what}</span>
                  <span className="block text-grey-500">
                    {dateShort(o.from)}{o.to ? ` to ${dateShort(addDays(o.to, -1))}` : " onwards"}
                    {o.label ? ` · ${o.label}` : ""}
                  </span>
                </span>
                {mayEdit && (
                  <Button variant="secondary" onClick={() => setRemoving({
                    what, run: () => removeRate(hotelId, o.id) })}>Remove</Button>
                )}
              </li>
            );
          })}
          {racks.map((t) => {
            const what = `${t.name} · old rack rate ${money(t.rack!)}, covers ${t.baseOccupancy}`;
            return (
              <li key={t.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="text-ink-900">{what}</span>
                  <span className="block text-grey-500">Used only on dates no base covers.</span>
                </span>
                {mayEdit && (
                  <Button variant="secondary" onClick={() => setRemoving({
                    what, run: () => setRackRate(hotelId, t.id, null) })}>Remove</Button>
                )}
              </li>
            );
          })}
        </ul>
      </CardBody>
      {removing && (
        <Dialog open onOpenChange={(o) => { if (!o) setRemoving(null); }}>
          <DialogContent title="Remove this price?">
            <p className="text-sm text-grey-600 mb-4">
              {removing.what}. Its dates then take the base and the add-ons, or a dash where
              there is no base. Bookings already made keep their rate.
            </p>
            <div className="flex gap-2">
              <DialogClose asChild>
                <Button variant="secondary" className="flex-1">Cancel</Button>
              </DialogClose>
              <Button variant="danger" className="flex-1" onClick={async () => {
                const res = await removing.run();
                setRemoving(null);
                if (!res.ok) return toast.error("Not removed", res.reason ?? "");
                toast.success("Removed", removing.what);
                onDone();
              }}>Remove</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

/* ── The reports, one tap away ────────────────────────────────────── */

function ReportLinks({ hotelId }: { hotelId: string }) {
  const LINKS = [
    { label: "Manager report", to: "/reports/manager" },
    { label: "Monthly occupancy", to: "/reports/monthly-occupancy" },
    { label: "Monthly statistics", to: "/reports/monthly-stats" },
    { label: "Revenue outlook", to: `/h/${hotelId}/revenue-outlook` },
  ];
  return (
    <nav aria-label="Reports" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {LINKS.map((l) => (
        <Link key={l.to} to={l.to} className="text-brand-orange-700 hover:underline">{l.label}</Link>
      ))}
    </nav>
  );
}

/* ── Setting a restriction ────────────────────────────────────── */

function RestrictionDialog({ hotelId, target, existing, onClose, onDone }: {
  hotelId: string;
  target: { roomTypeId: string; roomType: string; date: string };
  existing: Restriction | undefined;
  onClose: () => void; onDone: () => void;
}) {
  const [stopSell, setStopSell] = useState(existing?.stopSell ?? false);
  const [coa, setCoa] = useState(existing?.closedArrival ?? false);
  const [cod, setCod] = useState(existing?.closedDeparture ?? false);
  const [min, setMin] = useState(existing?.minNights?.toString() ?? "");
  const [max, setMax] = useState(existing?.maxNights?.toString() ?? "");
  const [until, setUntil] = useState(target.date);
  const [saving, setSaving] = useState(false);

  const days = Math.max(1,
    Math.round((Date.parse(`${until}T00:00:00Z`)
      - Date.parse(`${target.date}T00:00:00Z`)) / 86_400_000) + 1);

  const save = async () => {
    setSaving(true);
    const res = await setRestriction(hotelId, {
      roomTypeId: target.roomTypeId,
      from: target.date,
      /* Inclusive here — the API applies across [from, to] with a
         generate_series, unlike the rate range. */
      to: until,
      stopSell, closedArrival: coa, closedDeparture: cod,
      minNights: min.trim() === "" ? null : Number(min),
      maxNights: max.trim() === "" ? null : Number(max),
    });
    setSaving(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    toast.success("Applied",
      `${target.roomType} · ${days} ${days === 1 ? "day" : "days"}`);
    onClose();
    onDone();
  };

  const Toggle = ({ on, set, label, hint }: {
    on: boolean; set: (v: boolean) => void; label: string; hint: string;
  }) => (
    <button
      type="button"
      onClick={() => set(!on)}
      className={cn(
        "w-full min-h-14 px-4 py-3 rounded-lg border text-left cursor-pointer",
        "flex items-center gap-3 press-tile",
        on ? "bg-ink-900 border-ink-900 text-white"
           : "bg-white border-grey-300 hover:border-grey-400",
      )}
    >
      <span className={cn(
        "size-5 rounded-xs grid place-items-center shrink-0 border",
        on ? "bg-white/20 border-white/40" : "border-grey-300",
      )}>
        {on && <Check className="size-3.5" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className={cn("block text-xs",
          on ? "text-white/70" : "text-grey-500")}>{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`${target.roomType} · ${dateShort(target.date)}`}>
        <div className="space-y-3">
          <Toggle on={stopSell} set={setStopSell}
            label="Stop sell" hint="Nothing may be booked at all" />
          <Toggle on={coa} set={setCoa}
            label="Closed to arrival"
            hint="A stay may not begin here - protects a long weekend" />
          <Toggle on={cod} set={setCod}
            label="Closed to departure" hint="A stay may not end here" />

          <div className="grid grid-cols-2 gap-3">
            <Field label="Minimum nights">
              {(f) => (
                <Input {...fieldProps(f)} type="number" inputMode="numeric" min={1}
                  value={min} onChange={(e) => setMin(e.target.value)}
                  placeholder="-" numeric />
              )}
            </Field>
            <Field label="Maximum nights">
              {(f) => (
                <Input {...fieldProps(f)} type="number" inputMode="numeric" min={1}
                  value={max} onChange={(e) => setMax(e.target.value)}
                  placeholder="-" numeric />
              )}
            </Field>
          </div>

          <Field label="Through" hint="Apply the same rules to every day up to here.">
            {(f) => (
              <Input {...fieldProps(f)} type="date" min={target.date}
                value={until} onChange={(e) => setUntil(e.target.value)} />
            )}
          </Field>

          <p className="text-sm text-grey-600">
            {days === 1 ? `${dateShort(target.date)} only.`
                        : `${days} days, ${dateShort(target.date)} through ${dateShort(until)}.`}
            {" "}Clearing everything removes the rule rather than storing a
            row that says nothing.
          </p>

          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="flex-1">Cancel</Button>
            </DialogClose>
            <Button variant="primary" className="flex-1" disabled={saving}
                    onClick={() => void save()}>
              {saving ? "Applying…" : "Apply"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
