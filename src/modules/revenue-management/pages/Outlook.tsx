import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { CalendarClock, History, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { addDays, dateShort, money, percent } from "@/lib/format";
import {
  Page, PageHeader, Card, CardBody, DataTable, EmptyState, ErrorState,
  IconChip, Rings, Skeleton, type Column,
} from "@/components/ui";
import {
  getOutlook, getPace, getPickup, WINDOW_NIGHTS,
} from "@/modules/revenue-management/data/outlook";
import { getNearby, nearbySummary, type CheckedNight } from "@/modules/market-rates";
import { ApprovedRates } from "@/modules/revenue-management/pages/SuggestedRates";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import {
  aheadBy, softestFirst, suggest, temperOf, type DateAhead,
} from "@/modules/revenue-management/logic/outlook";
import {
  onTheBooksAWeekAgo, pickupOn, whyNoPickup,
} from "@/modules/revenue-management/logic/pickup";

/* ══════════════════════════════════════════════════════════════════
   THE COMING NIGHTS

   It SHOWS and SUGGESTS, and since 7 December (D7-4, which replaces
   D18-15 in one way only) the owner, an Admin or the GM may APPROVE a
   suggested rate: that night's rate for that room type changes, and
   nothing else does. Never by itself, never to the channel manager -
   `neverWritesARate.test.ts` reads both of this service's folders and
   refuses every other write. Since lane RD (11 December) the suggestions
   and Approve are on the Rates calendar; this page links there.

   EVERY FIGURE IS THE REPORTS SERVICE'S. Available, sold and occupancy
   come through `@/modules/reports` - the same derivation the Manager
   report and the Dashboard add up. Nothing is worked out twice here.
   PICKUP and the week-ago column of pace (RM-1, 19 September) are this
   service's own route, but they count over the reports service's
   `stay_nights` fragment, imported through its door - so the rooms
   this screen calls sold are the rooms the Manager report calls sold,
   by construction.

   WHO SEES IT: the four roles who may move a rate - the owner, an
   administrator, the GM and the Revenue Manager (`setsRates`). It is
   read-only, but it is the rate conversation, and the people in that
   conversation are the ones `permissions.ts` already names.

   NO FIGURE IS INVENTED. A month the property could not have traded in
   has no comparison - a sentence, never a zero (D17-93).
   ══════════════════════════════════════════════════════════════════ */

const TONE = { soft: "text-brand-orange-700", strong: "text-success-600", steady: "text-grey-600" } as const;
const WORD = { soft: "Soft", strong: "Filling well", steady: "On track" } as const;

/** A figure nobody can set is a dash, never a zero. */
const orDash = (value: number | null, show: (n: number) => string) =>
  value === null ? "-" : show(value);

export default function OutlookPage() {
  const params = useParams();
  const code = (params["code"] ?? "").toUpperCase();

  const outlook = useQuery({
    queryKey: ["revenue-outlook", code],
    queryFn: () => getOutlook(code),
  });

  const today = outlook.data?.today ?? "";
  const pace = useQuery({
    queryKey: ["revenue-pace", code, today],
    queryFn: () => getPace(code, today),
    enabled: Boolean(today),
  });

  /* PICKUP (RM-1). Its own query, so a property whose pickup cannot be
     read still gets its outlook: the dashes and their sentence are a
     smaller failure than a blank screen, and they say which one it is. */
  const pickup = useQuery({
    queryKey: ["revenue-pickup", code, today],
    queryFn: () => getPickup(code, today),
    enabled: Boolean(today),
  });
  const picked = pickup.data ?? null;
  const noPickup = pickup.isLoading ? null : whyNoPickup(picked);

  /* RIVALS' PRICES (D27-270), beside each suggestion: read through
     market-rates' front door, one GET. Its own query, so the outlook stands
     without it; a night nobody checked is a dash. */
  const nearby = useQuery({
    queryKey: ["revenue-nearby", code, today],
    queryFn: () => getNearby(code, today, addDays(today, WINDOW_NIGHTS)),
    enabled: Boolean(today),
  });
  const nearbyOn = new Map((nearby.data?.nights ?? []).map((n) => [n.date, n]));

  const days = outlook.data?.days ?? [];
  const soft = softestFirst(days);
  const suggestions = days.map(suggest).filter((s) => s !== null);

  const columns: Column<DateAhead>[] = [
    { key: "date", header: "Date", width: "w-[150px]",
      cell: (d) => dateShort(d.date) },
    { key: "out", header: "Days out", numeric: true, hideBelow: "sm",
      cell: (d) => (d.daysOut === 0 ? "Tonight" : String(d.daysOut)) },
    { key: "left", header: "Rooms left", numeric: true,
      cell: (d) => String(d.left) },
    { key: "available", header: "Of", numeric: true, hideBelow: "md",
      cell: (d) => String(d.available) },
    { key: "occupancy", header: "Sold", numeric: true,
      cell: (d) => percent(d.occupancyPct) },
    /* Of the rooms sold for that night, how many were booked in the
       last 1, 7 and 30 days. Hidden below the breakpoints named, NOT
       dropped: a narrow screen shows each one as a labelled line in
       the row's card, which is why the headers read as sentences
       rather than as "1d" (DataTable, and 375px). */
    { key: "last1", header: "New 1 day", numeric: true, hideBelow: "lg",
      cell: (d) => orDash(pickupOn(picked, d.date).last1, String) },
    { key: "last7", header: "New 7 days", numeric: true, hideBelow: "sm",
      cell: (d) => orDash(pickupOn(picked, d.date).last7, String) },
    { key: "last30", header: "New 30 days", numeric: true, hideBelow: "lg",
      cell: (d) => orDash(pickupOn(picked, d.date).last30, String) },
    /* The reading in plain coloured words, not a tag in a pill (the
       owner, 4 December): green filling well, grey on track. */
    { key: "temper", header: "", width: "w-[130px]",
      cell: (d) => {
        const t = temperOf(d);
        return <span className={cn("text-sm font-medium", TONE[t])}>{WORD[t]}</span>;
      } },
  ];

  /* The ninety nights in a file (D27-383 item 1), the table's columns. A
     pickup nobody could read is a dash. */
  const nightExport: ExportColumn<DateAhead>[] = [
    { label: "Date", value: (d) => d.date, kind: "date" },
    { label: "Days out", value: (d) => d.daysOut, kind: "count" },
    { label: "Rooms left", value: (d) => d.left, kind: "count" },
    { label: "Of", value: (d) => d.available, kind: "count" },
    { label: "Sold", value: (d) => d.occupancyPct, kind: "percent" },
    { label: "New 1 day", value: (d) => pickupOn(picked, d.date).last1, kind: "count" },
    { label: "New 7 days", value: (d) => pickupOn(picked, d.date).last7, kind: "count" },
    { label: "New 30 days", value: (d) => pickupOn(picked, d.date).last30, kind: "count" },
    { label: "Reads", value: (d) => WORD[temperOf(d)] },
  ];

  if (outlook.isError) {
    return (
      <Page>
        <PageHeader title="Revenue outlook" />
        <ErrorState error={outlook.error} onRetry={() => void outlook.refetch()} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Revenue outlook"
        description={
          "What the coming ninety nights look like, what they suggest, and a rate "
          + "per room type a manager can approve. Nothing changes a price by itself."
        }
        exports={<ExportButtons screen="revenue-outlook" rows={outlook.data ? days : undefined} columns={nightExport}
                    facts={[["From", today], ["Pickup", noPickup]]} />}
      />

      {/* The fidato-design bento (lane RD, 10 December): the month on the
          books as the one navy anchor, its two comparisons beside it as
          levelled figure tiles, then the cards. Below 1280 px every tile
          takes the full width. */}
      <div className="grid grid-cols-12 gap-3">
        <Pace
          loading={pace.isLoading || outlook.isLoading}
          now={pace.data?.now ?? null}
          ahead={pace.data ? aheadBy(pace.data) : null}
          weekAgo={pace.data ? onTheBooksAWeekAgo(pace.data.now, picked) : null}
        />

        {/* What it would suggest: a sentence, and its reason. */}
        <Card className="col-span-12">
          <CardBody className="sm:px-[18px] sm:py-4">
            <h2 className="text-md font-semibold tracking-normal text-ink-900 mb-3">What to consider</h2>

            {outlook.isLoading ? (
              <Skeleton className="h-16" />
            ) : suggestions.length === 0 ? (
              <p className="text-sm text-grey-600">
                Nothing stands out in the next ninety nights.
              </p>
            ) : (
              <ul className="divide-y divide-grey-100">
                {suggestions.slice(0, 5).map((s) => (
                  <li key={s.date} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3.5 py-3 first:pt-0 last:pb-0">
                    {/* Orange only for something to do: a night to lower. */}
                    <IconChip tone={s.temper === "soft" ? "orange" : "neutral"}>
                      {s.temper === "soft" ? <TrendingDown /> : <TrendingUp />}
                    </IconChip>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-medium text-ink-900">{s.text}</span>
                      <span className="text-sm text-grey-600">{s.reason}</span>
                      {!nearby.isLoading && <Nearby night={nearbyOn.get(s.date)} failed={nearby.isError} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <p className="text-xs text-grey-500 mt-3">
              These name no price. Suggested rates, below, do.
            </p>
          </CardBody>
        </Card>

        {/* The suggested rates are on the Rates calendar (lane RD, the owner's
            yes of 11 December); what was approved stays here. */}
        <Card className="col-span-12">
          <CardBody className="sm:px-[18px] sm:py-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-md font-semibold tracking-normal text-ink-900">Suggested rates</h2>
              <Link to={`/h/${code}/rates`}
                className="text-sm font-medium text-ink-900 underline decoration-grey-300 underline-offset-4 hover:decoration-ink-900">
                Suggested rates are on Rates
              </Link>
            </div>
            <ApprovedRates code={code} />
          </CardBody>
        </Card>

        {/* Which dates are soft: a level tile each, orange because each is
            a night to act on. With none soft, the ninety nights stay the
            table they were. */}
        <Card className="col-span-12">
          <CardBody className="sm:px-[18px] sm:py-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-md font-semibold tracking-normal text-ink-900">Dates worth a look</h2>
              {soft.length > 0 && (
                <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-brand-orange-600 text-white text-xs font-semibold tabular">
                  {soft.length}
                </span>
              )}
            </div>
            <p className="text-xs text-grey-500 mt-0.5 mb-3">
              New 1 day, 7 days and 30 days: how many of the rooms sold for that
              night were booked in that long{today
                ? `, counted back from ${dateShort(today)}, the property's own day`
                : ""}.{noPickup ? ` ${noPickup}` : ""}
            </p>
            {soft.length > 0 ? (
              <ul className="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-5 gap-2">
                {soft.map((d) => <SoftDate key={d.date} day={d} picked={picked} />)}
              </ul>
            ) : (
              <DataTable
                columns={columns}
                rows={days}
                rowKey={(d) => d.date}
                loading={outlook.isLoading}
                empty={
                  <EmptyState
                    title="No nights ahead yet"
                    description={
                      "Once there are bookings on the books for the coming nights, "
                      + "they appear here with how full each one is."
                    }
                    compact
                  />
                }
              />
            )}
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}

/* This month against the same month last year. Where there is no last
   year, it SAYS SO - a property that had not opened had nothing to
   sell, and nil available is not nought per cent (D17-93).
   The navy anchor holds the month's occupancy and the rooms behind it;
   the two comparisons sit beside it as levelled figure tiles. */
function Pace({
  loading, now, ahead, weekAgo,
}: {
  loading: boolean;
  now: { occupancyPct: number; roomsSold: number; availableRoomNights: number } | null;
  ahead: number | null;
  /** Rooms on the books for this month a week ago, or null where the
      records do not reach back that far (RM-1). */
  weekAgo: number | null;
}) {
  return (
    <>
      <section className="col-span-12 xl:col-span-5 flex flex-col gap-3 rounded-lg bg-ink-900 text-white px-4 py-3.5 sm:px-[18px] sm:py-4">
        <h2 className="flex items-center gap-2.5 text-sm font-medium tracking-normal text-white/72">
          <IconChip tone="glass"><TrendingUp /></IconChip>
          This month, on the books
        </h2>
        {loading ? (
          <Skeleton className="h-20 bg-white/15" />
        ) : !now ? (
          <p className="text-sm text-white/72">No figures for this property yet.</p>
        ) : (
          <div className="flex-1 grid gap-4 sm:gap-6 items-center sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="grid grid-cols-[80px_auto] gap-4 items-center">
              <Rings seenKey="fidato.outlook.rings" size="size-20"
                arcs={[{ value: now.occupancyPct / 100, color: "var(--color-brand-orange)", track: "rgb(255 255 255 / 0.12)" }]} />
              <div>
                <div className="text-3xl font-semibold tabular">{percent(now.occupancyPct)}</div>
                <p className="text-xs text-white/55 mt-0.5">Occupancy</p>
              </div>
            </div>
            <dl className="grid gap-3">
              {([["Rooms sold", now.roomsSold], ["Room nights", now.availableRoomNights]] as const).map(([label, n]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-sm text-white/60">{label}</dt>
                  <dd className="text-md font-semibold tabular">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      <div className="col-span-12 xl:col-span-7 grid grid-cols-2 grid-rows-[auto_auto_auto] gap-x-3">
        <Figure
          icon={<CalendarClock />}
          label="Against last year"
          loading={loading}
          value={orDash(ahead, (n) => `${n > 0 ? "+" : ""}${percent(n)}`)}
          {...(!loading && now && ahead === null ? { note: "The property was not selling then." } : {})}
        />
        {/* Where the month stood a week ago. The note is not decoration:
            it is the difference between "the books said this last week"
            and "this much of today's book was already there", and the two
            differ by exactly the week's cancellations. */}
        <Figure
          icon={<History />}
          label="A week ago"
          loading={loading}
          value={orDash(weekAgo, String)}
          {...(!loading && now
            ? weekAgo === null
              ? { note: "The records do not reach back a week." }
              : { note: `${now.roomsSold - weekAgo} rooms booked since, still on the books.` }
            : {})}
        />
      </div>
    </>
  );
}

/* One soft night as a level tile (the Figure Rule): the date, how full it
   is, then its counts as label-left, value-right rows. Orange-50: a night
   to act on. A pickup nobody could read is a dash. */
function SoftDate({ day, picked }: { day: DateAhead; picked: Parameters<typeof pickupOn>[0] }) {
  const p = pickupOn(picked, day.date);
  const rows: Array<[string, string]> = [
    ["Days out", day.daysOut === 0 ? "Tonight" : String(day.daysOut)],
    ["Rooms left", `${day.left} of ${day.available}`],
    ["New 1 day", orDash(p.last1, String)],
    ["New 7 days", orDash(p.last7, String)],
    ["New 30 days", orDash(p.last30, String)],
  ];
  return (
    <li className="row-span-3 grid grid-rows-subgrid gap-y-1.5 min-w-0 rounded-lg bg-brand-orange-50 ring-1 ring-inset ring-brand-orange-100 px-3.5 py-3">
      <span className="text-sm font-medium text-grey-700 whitespace-nowrap">{dateShort(day.date)}</span>
      <span className="text-xl font-semibold tabular text-brand-orange-700">{percent(day.occupancyPct)}</span>
      {/* A phone: one tile across, its counts in three level columns,
          label over value (the Data Rule), so "17 of 17" never breaks. */}
      <dl className="border-t border-brand-orange-100 pt-1.5 max-sm:grid max-sm:grid-cols-3 max-sm:gap-x-4 max-sm:gap-y-2">
        {rows.map(([name, v]) => (
          <div key={name} className="flex justify-between gap-3 text-sm leading-[22px] max-sm:flex-col max-sm:justify-start max-sm:gap-0.5">
            <dt className="text-grey-500 whitespace-nowrap max-sm:text-xs">{name}</dt>
            <dd className={cn("font-medium tabular whitespace-nowrap", v === "-" ? "text-grey-500" : "text-grey-700")}>{v}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

/* The nearby hotels' lowest public prices that night (D27-270): a line,
   opening to the list. Prices other hotels showed on Google, never a price
   this hotel sells at, and nothing here sets one. */
function Nearby({ night, failed }: { night: CheckedNight | undefined; failed: boolean }) {
  if (failed) return <span className="text-sm text-grey-600">Nearby: could not be read.</span>;
  const sum = nearbySummary(night);
  if (!sum || !night) return <span className="text-sm text-grey-600">Nearby: -</span>;
  return (
    <details className="text-sm text-grey-600">
      <summary className="cursor-pointer">
        {`Nearby: lowest ${money(sum.lowest)}, middle ${money(sum.middle)} `
          + `(${sum.count} ${sum.count === 1 ? "hotel" : "hotels"}, checked ${dateShort(sum.checkedAt)})`}
      </summary>
      <ul className="mt-1.5 max-w-md">
        {night.hotels.map((h) => (
          <li key={h.name} className="flex justify-between gap-3 py-0.5">
            <span className="min-w-0 truncate">{h.name}</span>
            <span className="tabular-nums whitespace-nowrap">
              {`${money(h.price)}${h.source ? ` on ${h.source}` : ""}`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/* A figure tile (the Figure Rule), levelled with its neighbour by
   subgrid: the label with its chip, the figure, its note. A figure not
   held is a grey dash. Module-local because the kit's FigureTile
   tightens its letters, which the owner's rule of 4 December does not
   allow. */
function Figure({ icon, label, value, note, loading }: {
  icon: ReactNode; label: string; value: string; note?: string; loading: boolean;
}) {
  return (
    <div className="row-span-3 grid grid-rows-subgrid gap-y-2 min-w-0 rounded-lg bg-white ring-1 ring-inset ring-grey-200 px-4 py-3.5 sm:px-[18px] sm:py-4">
      <p className="flex items-start gap-2.5 text-sm font-medium leading-5 text-grey-600 min-w-0">
        <IconChip className="-mt-1 max-sm:hidden">{icon}</IconChip>
        <span className="min-w-0">{label}</span>
      </p>
      <div className={cn("self-end text-xl sm:text-2xl leading-[30px] font-semibold tabular",
                         value === "-" && !loading ? "text-grey-500" : "text-ink-900")}>
        {loading ? <Skeleton className="h-7 w-20" /> : value}
      </div>
      <p className="text-xs leading-[17px] text-grey-500">{note}</p>
    </div>
  );
}
