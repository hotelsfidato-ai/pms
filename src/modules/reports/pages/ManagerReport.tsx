import { useState } from "react";
import { DocumentReport } from "@/modules/reports/components/DocumentReport";
import { Input } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { BUSINESS_DATE } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   MANAGER REPORT

   The daily flash, in the owner's eZee layout (D17-62): Today, PTD and
   YTD in every section, in the export's order, with its footnotes. Built
   on the server as one document (api/src/modules/reports/builders/
   manager.ts), where every figure's source is written down once, and
   drawn by ReportView. A "-" is a figure this system does not hold; the
   footnote says so.

   Any day up to the business date (Amrapali, 29 November: "day wise
   manager report to download"): the screen, its PDF, Excel and CSV and
   its email all ask for the day chosen.
   ══════════════════════════════════════════════════════════════════ */

export default function ManagerReportPage() {
  const [asOn, setAsOn] = useState(BUSINESS_DATE);
  return (
    <DocumentReport
      report="manager"
      title="Manager report"
      period={asOn ? `As on ${dateShort(asOn)}` : "Choose the date"}
      query={asOn ? { asOn } : undefined}
      what="the manager report"
      controls={<Input type="date" aria-label="As on" value={asOn} max={BUSINESS_DATE} onChange={(e) => setAsOn(e.target.value)} />}
    />
  );
}
