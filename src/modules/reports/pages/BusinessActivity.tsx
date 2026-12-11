import { useState } from "react";
import { DocumentReport } from "@/modules/reports/components/DocumentReport";
import { Input, Segmented } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { BUSINESS_DATE } from "@/data/repositories";
import { monthOf } from "@/modules/reports/data/statistics";
import type { ReportQuery } from "@/modules/reports/data/document";

/* ══════════════════════════════════════════════════════════════════
   BUSINESS ACTIVITY (release 42, pan-old-soft build 9)

   The owner's daily screen in HotelMate, as one report with three tabs:
   Business (by outlet), Settlement (by way of payment) and Collection (by
   the person who took it), over any From and To, a column per day or per
   month with a Total. Built on the server from the Manager report's own
   figures (api/src/modules/reports/builders/businessActivity.ts), so the two
   never disagree. The owner, an Admin and the GM (roleGate BUSINESS_ACTIVITY).
   ══════════════════════════════════════════════════════════════════ */

type Tab = NonNullable<ReportQuery["by"]>;
type Per = NonNullable<ReportQuery["per"]>;
const MAX_DAY_COLUMNS = 62;  // the server's, builders/businessActivity.ts

export default function BusinessActivityPage() {
  const [by, setBy] = useState<Tab>("business");
  const [per, setPer] = useState<Per>("day");
  const [from, setFrom] = useState(monthOf(BUSINESS_DATE).from);
  const [to, setTo] = useState(BUSINESS_DATE);
  const ok = Boolean(from && to && from <= to);
  const days = ok ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : 0;
  return (
    <DocumentReport
      report="business-activity"
      title="Business Activity"
      period={ok ? `${dateShort(from)} to ${dateShort(to)}` : "Choose the days"}
      query={ok ? { from, asOn: to, by, per } : undefined}
      what="the business activity"
      controls={
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<Tab> value={by} onChange={setBy} options={[
            { value: "business", label: "Business" },
            { value: "settlement", label: "Settlement" },
            { value: "collection", label: "Collection" },
          ]} />
          <Input type="date" className="w-44" aria-label="From" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" className="w-44" aria-label="To" value={to} min={from} max={BUSINESS_DATE} onChange={(e) => setTo(e.target.value)} />
          <Segmented<Per> value={per} onChange={setPer} options={[
            { value: "day", label: "Day-wise" },
            { value: "month", label: "Month-wise" },
          ]} />
          {per === "day" && days > MAX_DAY_COLUMNS && (
            <span className="text-sm text-grey-600">Over {MAX_DAY_COLUMNS} days: shown month by month.</span>
          )}
        </div>
      }
    />
  );
}
