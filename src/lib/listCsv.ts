import { api } from "@/lib/api";
import { downloadCsv, reportFilename, toCsv } from "@/lib/csv";

/* A LIST SAVED AS A CSV BY THE BROWSER, and written in the activity log
   (audit 18 Dec): who, which list, how many rows, when - never a row. The
   server makes the PDF and Excel and writes those itself
   (api/src/filesTaken.ts); this file is made here from what the screen already
   shows, so the line is on this browser's word, and a file made with no
   connection leaves none. Every CSV of a list goes through here
   (listCsv.test.ts holds it to that); only an import's empty template does not. */
export function downloadListCsv(
  hotel: string, list: string, period: string,
  table: { headers: string[]; rows: unknown[][] },
  /** The property's name for the file, where it is not the code. */
  property = hotel,
): void {
  downloadCsv(reportFilename(property, list, period), toCsv(table.headers, table.rows));
  void api(`/api/hotels/${hotel}/exports/noted`, {
    method: "POST", body: JSON.stringify({ title: `${list}, ${period}`, rows: table.rows.length }),
  }).catch(() => { /* The person has their file; nothing to tell them. */ });
}
