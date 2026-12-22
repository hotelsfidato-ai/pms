import { withUser } from "./db.ts";
import type { ReportDoc } from "./modules/reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   WHO TOOK WHICH LIST AWAY AS A FILE (audit 18 Dec; migration 352)

   One line in the activity log for each report, and each list of money, of
   guests' or of people's details, made into a PDF, Excel, CSV, Tally or GSTR-1
   file: who, which one, which kind of file, how many rows, when. Never a row
   of it, nor what was searched for (a guest's name).

   Written after the file is made and before it is sent: a file that could not
   be written down is not given. A CSV the browser makes itself is written by
   POST /:code/exports/noted, as the browser says (reports/listFiles.ts).
   ══════════════════════════════════════════════════════════════════ */

export type FileFormat = "pdf" | "xlsx" | "csv" | "xml" | "json";

export async function noteFileTaken(
  subject: string, hotelId: string, title: string, format: FileFormat, rows: number | null,
  madeBy: "server" | "browser" = "server",
): Promise<void> {
  await withUser(subject, (client) => client.query(
    "select app.note_file_taken($1, $2, $3, $4, $5)", [hotelId, title.slice(0, 200), format, rows, madeBy]));
}

/** The lines a document lists: not its totals, nor its bands. */
export const rowsIn = (doc: ReportDoc): number =>
  doc.sections.reduce((n, s) => n + s.rows.filter((r) => r.kind === "row").length, 0);
