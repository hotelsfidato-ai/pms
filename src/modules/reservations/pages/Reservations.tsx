import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { ClipboardList, LogIn, Users, LogOut, UserX, BookPlus } from "lucide-react";
import { listWaitlist } from "@/modules/reservations/data/waitlist";
import { takeHandedSearch } from "@/modules/reservations/data/booking";
import { HoldMark } from "@/modules/reservations/flows/HoldRelease";
import { cn } from "@/lib/cn";
import { addDays, dateLong } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { Page, PageHeader, StatusPill, SearchInput, IconChip, Input, Button } from "@/components/ui";
import { StayTable, type StayColumn } from "@/modules/front-desk";
import { fetchStaysWhere } from "@/modules/front-desk";
import { queryKeys, BUSINESS_DATE, type Stay, type StayStatus } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   RESERVATIONS — the whole book

   Arrivals, In house and Folios each answer one question about today.
   This answers the other one: where is a particular booking, whatever
   state it is in. So it filters rather than scopes, and cancelled and
   no-show stays are included — they are exactly what someone comes
   here looking for.

   IT OPENS ON THE LAST 90 DAYS AND EVERYTHING AHEAD (the owner's D27-387):
   every booking ever was 64 s and 3.7 MB at a hotel three years in. An older
   one is a search away - a search looks through every booking - or an
   earlier From date.
   ══════════════════════════════════════════════════════════════════ */

const COLUMNS: StayColumn[] = [
  "room", "guest", "type", "plan", "source",
  "arrival", "departure", "nights", "status", "rate",
];

/* The chips are the key, in each state's own colour (D27-48): due in
   orange, in house blue; the rest neutral. */
const FILTERS: Array<{
  key: string; label: string; status?: StayStatus[];
  icon: typeof LogIn; chip: "neutral" | "orange" | "blue";
}> = [
  { key: "all", label: "All", icon: ClipboardList, chip: "neutral" },
  { key: "due-in", label: "Due in", status: ["due-in"], icon: LogIn, chip: "orange" },
  { key: "in-house", label: "In house", status: ["in-house", "due-out"], icon: Users, chip: "blue" },
  { key: "checked-out", label: "Checked out", status: ["checked-out"], icon: LogOut, chip: "neutral" },
  /* A voided booking was in All and in no tab (QA BK-10). The API sends
     "void"; StayStatus (the core's types.ts) does not list it yet. */
  { key: "lost", label: "Cancelled, void & no-show", status: ["cancelled", "void" as StayStatus, "no-show"], icon: UserX, chip: "neutral" },
];

export default function ReservationsPage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params.code ?? fallback;

  /* THE TAB AND THE DATE IN THE ADDRESS (PAT-12, D27-400), so Back and a
     reload keep them. Never the search: it holds names and phones, and the
     owner's rule keeps no guest data on the PC. Replaced, not pushed, so
     Back leaves the list rather than stepping through filters. */
  const [url, setUrl] = useSearchParams();
  const filter = FILTERS.some((f) => f.key === url.get("tab")) ? url.get("tab")! : "all";
  const defaultSince = addDays(BUSINESS_DATE, -90);
  const since = /^\d{4}-\d{2}-\d{2}$/.test(url.get("since") ?? "") ? url.get("since")! : defaultSince;
  const keep = (key: string, value: string, fallback: string) =>
    setUrl((p) => {
      if (value === fallback) p.delete(key); else p.set(key, value);
      return p;
    }, { replace: true });
  const setFilter = (v: string) => keep("tab", v, "all");
  const setSince = (v: string) => keep("since", v, defaultSince);
  /* A guest opened from the Guests list: their name, handed in memory. */
  const [search, setSearch] = useState(takeHandedSearch);
  const mayBook = can(useRole(), "create", "reservation");
  const q = search.trim().toLowerCase();
  /* The server is asked once the typing stops, three letters or more. */
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setAsked(q.length >= 3 ? q : ""), 300);
    return () => clearTimeout(t);
  }, [q]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.stays(hotelId, { book: asked ? `q:${asked}` : `since:${since}` }),
    queryFn: () => fetchStaysWhere(hotelId,
      asked ? `q=${encodeURIComponent(asked)}` : `since=${since}`),
  });

  /* Who on the waitlist has a room free now (268). A failed read says nothing. */
  const waiting = useQuery({
    queryKey: ["waitlist", hotelId], queryFn: () => listWaitlist(hotelId), retry: false,
  });
  const freeForWaiting = (waiting.data?.entries ?? []).filter((e) => (e.free ?? 0) > 0).length;

  const active = FILTERS.find((f) => f.key === filter) ?? FILTERS[0]!;
  /* A phone is found by its digits, however it was typed (QA BK-10). */
  const digits = q.replace(/\D/g, "");

  /* Filtering happens here rather than in the query so switching a
     tab does not re-fetch, and the counts on every tab stay live. */
  const rows = (data ?? [])
    .filter((s) => !active.status || active.status.includes(s.status))
    .filter(
      (s) =>
        !q ||
        s.guest.toLowerCase().includes(q) ||
        s.reference.toLowerCase().includes(q) ||
        s.roomNumber.toLowerCase().includes(q) ||
        (digits.length >= 3 && (s.phone ?? "").replace(/\D/g, "").includes(digits)),
    )
    .sort((a, b) => b.arrival.localeCompare(a.arrival));

  /* D22D-6 (347): Waiting bookings past their release or within a day of it.
     A stay carries `hold` only where the hotel has release dates on. */
  const holds = (data ?? []).filter((s) => s.hold && (s.hold.past || s.hold.soon))
    .sort((a, b) => a.hold!.releaseAt.localeCompare(b.hold!.releaseAt));

  const countFor = (f: (typeof FILTERS)[number]) =>
    (data ?? []).filter((s) => !f.status || f.status.includes(s.status)).length;

  return (
    <Page>
      <PageHeader
        title="All bookings"
        description={asked
          ? "Every booking ever made that matches the search, in any state."
          : `Bookings leaving from ${dateLong(since)} on, and everything ahead, in any state. A search looks through every booking. Business date ${dateLong(BUSINESS_DATE)}.`}
        badge={data ? <StatusPill tone="neutral">{data.length} shown</StatusPill> : undefined}
        /* The search sits in the title row, the filters under it; the
           page shape's order: the date, New booking, then Search. */
        actions={
          /* A visible label on the date (UXF-33): a bare date box said nothing. */
          <label className="flex w-full items-center gap-2 text-sm text-grey-600 sm:w-auto">
            <span className="shrink-0">Leaving from</span>
            <Input
              type="date"
              className="w-full sm:w-40"
              value={since}
              max={BUSINESS_DATE}
              onChange={(e) => e.currentTarget.value && setSince(e.currentTarget.value)}
            />
          </label>
        }
        /* UXF-17: taking a booking starts where bookings are looked for. */
        primary={mayBook && (
          <Button asChild variant="primary" leadingIcon={<BookPlus className="size-4" />}>
            <Link to={`/h/${hotelId}/book`}>New booking</Link>
          </Button>
        )}
        search={
          <SearchInput
            className="sm:w-64"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            placeholder="Guest, reference or room"
            aria-label="Search bookings"
          />
        }
      />

      {/* D27-383 item 8: a room freed up for somebody on the waitlist. */}
      {freeForWaiting > 0 && (
        <p className="mb-4 text-sm text-ink-900" data-waitlist-free>
          {freeForWaiting === 1 ? "1 guest" : `${freeForWaiting} guests`} on the waitlist can have a room now.{" "}
          <Link to={`/h/${hotelId}/waitlist`} className="font-medium text-brand-orange-700 hover:underline underline-offset-4">
            Open the waitlist
          </Link>
        </p>
      )}

      {holds.length > 0 && (
        <section className="mb-4 rounded-lg bg-white px-4 py-3 ring-1 ring-inset ring-grey-200" data-holds-due>
          <h2 className="text-md font-semibold text-ink-900">Waiting bookings at their release</h2>
          <p className="text-sm text-grey-600">Past their release, or within a day of it. Confirm or cancel each one from its panel.</p>
          <ul className="mt-2 divide-y divide-grey-100">
            {holds.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
                <Link to={`?res=${s.id}`} className="text-base font-medium text-ink-900 hover:underline underline-offset-4">
                  {s.reference} · {s.guest}
                </Link>
                <HoldMark stay={s} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* The filters: a row of level count tiles, as on Rooms and the
          Calendar (tapped more than anything else here, so 44px and more
          under a thumb). The chosen one is navy. The label comes first in
          the markup and sits under the count on screen. On a phone the
          row scrolls inside itself, snapping. */}
      <div
        role="group"
        aria-label="Filter bookings"
        className="mb-5 grid sm:grid-cols-5 gap-2
                   max-sm:flex max-sm:overflow-x-auto max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-px-5
                   max-sm:-mx-5 max-sm:px-5 max-sm:py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden
                   max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]"
      >
        {FILTERS.map((f) => {
          const on = filter === f.key;
          const Icon = f.icon;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(f.key)}
              className={cn(
                "press-tile row-span-2 grid grid-rows-subgrid gap-y-1 rounded-lg px-3 py-2.5 text-left ring-1 ring-inset",
                "max-sm:shrink-0 max-sm:min-w-[116px] max-sm:snap-start max-sm:px-3.5 max-sm:py-3",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange",
                on ? "bg-ink-900 ring-ink-900" : "bg-white ring-grey-200 hover:ring-grey-400",
              )}
            >
              <span className={cn(
                "row-start-2 text-sm leading-[18px] max-sm:whitespace-nowrap",
                on ? "text-white/72" : "text-grey-600",
              )}>
                {f.label}
              </span>
              <span className="row-start-1 flex items-center gap-2">
                <IconChip size={24} tone={on ? "glass" : f.chip}><Icon /></IconChip>
                {/* Not read yet is a dash, never a 0. */}
                <b className={cn(
                  "text-xl leading-6 font-semibold tabular",
                  on ? "text-white" : data ? "text-ink-900" : "text-grey-500",
                )}>
                  {data ? countFor(f) : "-"}
                </b>
              </span>
            </button>
          );
        })}
      </div>

      <StayTable
        hotelId={hotelId}
        businessDate={BUSINESS_DATE}
        rows={rows as Stay[]}
        isLoading={isLoading}
        error={error}
        onRetry={() => refetch()}
        columns={COLUMNS}
        exportAs={{ screen: "all-bookings", facts: [
          ["Showing", active.label],
          ["Search", search.trim()],
          [asked ? "Searched" : "Leaving from", asked ? "every booking" : dateLong(since)],
          ["Sorted", "arrival, latest first"],
        ] }}
        offerCheckIn
        /* One search on this screen, the one in the title row (the owner,
           27 September). */
        showFilter={false}
        emptyTitle={q ? "Nothing matches that" : "No bookings in this state"}
        emptyBody={
          q
            ? "Try a shorter search - a surname, or the last few digits of a reference."
            : "Bookings move between these states as the day runs. Nothing here is missing; there is simply nothing in this state."
        }
        emptyNext={mayBook && !q ? { to: `/h/${hotelId}/book`, label: "New booking" } : undefined}
      />
    </Page>
  );
}
