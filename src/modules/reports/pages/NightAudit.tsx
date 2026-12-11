import { useState } from "react";
import { DocumentReport } from "@/modules/reports/components/DocumentReport";
import { Input } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   NIGHT AUDIT REPORT

   The printed proof of a day, in the owner's eZee layout (D17-62): the
   rooms charged and the complimentary ones, who checked out, the day's
   sales by type, every receipt, the miscellaneous charges, the room and
   pax counts and the restaurant. The owner's decision of 17 September:
   it lives in All reports, and the Night audit screen - where the audit
   is run - is unchanged.

   Any closed day, not only today (release 42, pan-old-soft build 11: the
   zero hour report of any night): the screen, its files and its email ask
   for the day chosen. It opens on the business date, as before.
   ══════════════════════════════════════════════════════════════════ */

export default function NightAuditReportPage() {
  const [asOn, setAsOn] = useState(BUSINESS_DATE);
  return (
    <DocumentReport
      report="night-audit"
      title="Night audit report"
      period={asOn ? `As on ${dateShort(asOn)}` : "Choose the date"}
      query={asOn ? { asOn } : undefined}
      what="the night audit report"
      controls={<Input type="date" aria-label="As on" value={asOn} max={BUSINESS_DATE} onChange={(e) => setAsOn(e.target.value)} />}
    />
  );
}
