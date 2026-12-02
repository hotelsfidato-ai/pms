import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, Link } from "react-router";
import { ArrowRight, UserPlus } from "lucide-react";
import { addDays, dateLong } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { Page, PageHeader, StatusPill, Input, Button } from "@/components/ui";
import { StayTable, type StayColumn } from "@/modules/front-desk/components/StayTable";
import { fetchStaysWhere } from "@/modules/front-desk/data/stays";
import { queryKeys, BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   WALK-INS

   A record, and since UXF-16 (D27-400) its New walk-in: New booking for
   tonight with the Walk-in source, the room picked there. An empty cell
   on the Calendar still opens it with the room already chosen.
   ══════════════════════════════════════════════════════════════════ */

const COLUMNS: StayColumn[] = [
  "room", "guest", "type", "plan", "arrival", "departure", "nights", "status", "rate",
];

export default function WalkInsPage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params.code ?? fallback;
  const mayBook = can(useRole(), "create", "reservation");
  /* The last 90 days and everything ahead, as All bookings opens (the owner, 2 November). */
  const [since, setSince] = useState(() => addDays(BUSINESS_DATE, -90));

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.stays(hotelId, { walkIns: since }),
    queryFn: async () => {
      const all = await fetchStaysWhere(hotelId, `source=Walk-in&since=${since}`);
      return all.sort((a, b) => b.arrival.localeCompare(a.arrival));
    },
  });

  const today = (data ?? []).filter((s) => s.arrival === BUSINESS_DATE).length;

  return (
    <Page>
      <PageHeader
        title="Walk-ins"
        description={`Guests taken at the desk without a booking, leaving from ${dateLong(since)} on. ${today} today, ${dateLong(BUSINESS_DATE)}.`}
        badge={data ? <StatusPill tone="neutral">{data.length} shown</StatusPill> : undefined}
        actions={<>
          {/* A visible label (UXF-33): a bare date box said nothing. */}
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
          {/* UXF-16: the menu says Walk-ins, so the act is here - tonight,
              the Walk-in source, the room picked on the page. */}
          {mayBook && (
            <Button asChild variant="primary" leadingIcon={<UserPlus className="size-4" />}>
              <Link to={`/h/${hotelId}/book?walkin=1`}>New walk-in</Link>
            </Button>
          )}
        </>}
      />

      <div className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border border-grey-200 bg-white px-4 py-3.5 mb-5">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-medium text-ink-900">Or from the Calendar</p>
          <p className="text-sm text-grey-600 mt-0.5 leading-relaxed">
            Click any empty cell on the chart: the room and the night are already
            chosen when the form opens.
          </p>
        </div>
        <Link
          to={`/h/${hotelId}/calendar`}
          className="inline-flex items-center gap-1.5 text-sm text-brand-orange-700 hover:underline shrink-0 mt-0.5
            pointer-coarse:min-h-11"
        >
          Open Calendar
          <ArrowRight className="size-3.5" />
        </Link>
      </div>

      <StayTable
        hotelId={hotelId}
        businessDate={BUSINESS_DATE}
        rows={data}
        isLoading={isLoading}
        error={error}
        onRetry={() => refetch()}
        columns={COLUMNS}
        exportAs={{ screen: "walk-ins", facts: [["Leaving from", dateLong(since)]] }}
        offerCheckIn
        emptyTitle="No walk-ins on record"
        emptyBody="One appears here the moment it is taken from an empty cell on the Calendar."
      />
    </Page>
  );
}
