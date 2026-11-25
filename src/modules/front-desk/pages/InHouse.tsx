import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useLocation, useNavigate, Link } from "react-router";
import { dateLong, money, timeOnly } from "@/lib/format";
import { isOnline, watchConnection } from "@/lib/offline";
import { useUi } from "@/lib/ui";
import { Button, Page, PageHeader, Segmented, StatusPill } from "@/components/ui";
import { StayTable, type StayColumn, type StayRow } from "@/modules/front-desk/components/StayTable";
import { listInHouse, listDepartures, getHouseNow } from "@/modules/front-desk/data/stays";
import { queryKeys, BUSINESS_DATE } from "@/data/repositories";
import { getFolioBalances, QuickCheckOut } from "@/modules/finance";
import { canCheckOut } from "@/lib/rules";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";

/* ══════════════════════════════════════════════════════════════════
   IN HOUSE · DUE OUT

   Every guest checked in now (the owner's D17-10), and those of them
   leaving today. Both carry a
   folio balance, because on the departure list that number is the one
   thing standing between a guest and the door — check-out stays
   disabled until it reaches zero.
   ══════════════════════════════════════════════════════════════════ */

const COLUMNS: StayColumn[] = [
  "room", "guest", "type", "plan", "arrival", "departure", "status", "balance",
];

/** Attaches each stay's live folio balance - all of them in one request
    (UXF-23, D27-400); it was one request per guest. */
async function withBalances(hotelId: string, stays: StayRow[]): Promise<StayRow[]> {
  const balances = await getFolioBalances(hotelId, stays.map((s) => s.id));
  /* No bill is no figure (D17-16): undefined prints the table's mark, never ₹0. */
  return stays.map((s) => ({ ...s, balance: balances.get(s.id) }));
}

export default function InHousePage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params.code ?? fallback;
  const { pathname } = useLocation();
  const dueOut = pathname.endsWith("/due-out");
  const navigate = useNavigate();

  /* No bill reads for a role without bills (D27-143): each one was a 403.
     The balance column prints its dash. */
  const role = useRole();
  const bills = can(role, "view", "invoice");
  const mayCheckOut = can(role, "edit", "reservation");
  const inHouse = useQuery({
    queryKey: queryKeys.inHouse(hotelId, BUSINESS_DATE),
    queryFn: async () => {
      const stays: StayRow[] = await listInHouse(hotelId, BUSINESS_DATE);
      return bills ? withBalances(hotelId, stays) : stays;
    },
  });

  const departures = useQuery({
    queryKey: queryKeys.departures(hotelId, BUSINESS_DATE),
    queryFn: async () => {
      const stays: StayRow[] = await listDepartures(hotelId, BUSINESS_DATE);
      return bills ? withBalances(hotelId, stays) : stays;
    },
  });

  /* HOW MANY ROOMS are in house is the server's one count (D21-36), the
     number the Dashboard's In house tile shows. The list can hold more
     bookings than rooms: a guest due out and not yet checked out, and the
     guest arriving into the same room, are two rows in one room. */
  const house = useQuery({
    queryKey: ["house-now", hotelId],
    queryFn: () => getHouseNow(hotelId),
    enabled: !dueOut,
  });

  const active = dueOut ? departures : inHouse;
  const rooms = dueOut ? departures.data?.length : house.data?.inHouse;

  /* OFFLINE, THE LAST LOAD STAYS AND SAYS HOW OLD IT IS (D27-271, the
     owner). A read that fails for want of the server keeps the rows rather
     than putting its error in their place; the balances are marked. */
  const [online, setOnline] = useState(isOnline);
  useEffect(() => watchConnection(() => setOnline(isOnline())), []);
  const kept = !online && active.data !== undefined;
  const asOf = kept && bills ? timeOnly(new Date(active.dataUpdatedAt)) : null;

  /* What a clerk needs to know before the queue forms at 11am. */
  const outstanding = (departures.data ?? []).filter((s) => (s.balance ?? 0) > 0);
  const owed = outstanding.reduce((t, s) => t + (s.balance ?? 0), 0);

  return (
    <Page>
      <PageHeader
        title={dueOut ? "Due out" : "In house"}
        description={
          dueOut
            ? `Departing ${dateLong(BUSINESS_DATE)}. Check-out unlocks when the bill reaches zero.`
            : `Guests checked in now, on ${dateLong(BUSINESS_DATE)}.`
        }
        badge={
          rooms !== undefined ? (
            <StatusPill tone={dueOut ? "warning" : "info"}>
              {rooms} room{rooms === 1 ? "" : "s"}
            </StatusPill>
          ) : undefined
        }
        actions={
          <Segmented<"now" | "due-out">
            value={dueOut ? "due-out" : "now"}
            onChange={(v) => navigate(v === "due-out" ? `/h/${hotelId}/in-house/due-out` : `/h/${hotelId}/in-house`)}
            className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
            options={[
              /* The menu's word (D27-271): one name for one screen. */
              { value: "now", label: <>In house now<Count n={inHouse.data?.length} /></> },
              { value: "due-out", label: <>Due out<Count n={departures.data?.length} /></> },
            ]}
          />
        }
      />

      {asOf && (
        <p className="text-sm text-grey-600 mb-3">
          Balances as of {asOf}, may be out of date.
        </p>
      )}

      {dueOut && outstanding.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-brand-red-100 bg-brand-red-50 px-4 py-3.5 mb-5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-900">
              {outstanding.length} departure{outstanding.length === 1 ? "" : "s"} still owing{" "}
              <span className="tabular">{money(owed)}</span>
            </p>
            <p className="text-sm text-grey-600 mt-0.5">
              Settle from the Bill tab. Check-out stays disabled with its reason until each
              balance clears.
            </p>
          </div>
        </div>
      )}

      <StayTable
        hotelId={hotelId}
        businessDate={BUSINESS_DATE}
        rows={active.data}
        isLoading={active.isLoading}
        error={kept ? undefined : active.error}
        onRetry={() => active.refetch()}
        columns={COLUMNS}
        exportAs={dueOut
          ? { screen: "due-out", facts: [["Departing", dateLong(BUSINESS_DATE)]] }
          : { screen: "in-house", facts: [["In house on", dateLong(BUSINESS_DATE)]] }}
        defaultTab={dueOut ? "folio" : "stay"}
        /* QUICK CHECK-OUT (PAT-16, the owner's D27-400 (11)): on Due out, a
           guest who owes nothing, to whoever may check out. Not a foreign
           guest: Form III's next destination is asked on the bill. */
        rowAction={dueOut && bills && mayCheckOut ? (s, openRow) =>
          s.balance === 0 && (s.nationality ?? "IN").toUpperCase() === "IN"
          && canCheckOut(s, 0, money).allowed
            ? <QuickCheckOut hotelId={hotelId} stay={s} onOpenBill={openRow} />
            : null : undefined}
        emptyTitle={dueOut ? "Nobody departing today" : "Nobody in house"}
        emptyBody={
          dueOut
            ? "Every room stays another night."
            : "The house is empty tonight."
        }
        /* UXF-18: an empty house sends the clerk to who is coming. */
        emptyAction={!dueOut && (
          <Button asChild variant="secondary"><Link to={`/h/${hotelId}/arrivals`}>Arrivals</Link></Button>
        )}
      />
    </Page>
  );
}

/** A count beside a switch's words, quiet. */
function Count({ n }: { n: number | undefined }) {
  return n === undefined ? null : <span className="ml-1.5 text-xs text-grey-500 tabular">{n}</span>;
}
