import { api, ApiError, downloadFile } from "@/lib/api";

/* What an import would do, or did — shared by the menu and room imports.

   Service: core. Moved out of till.ts on 15 September in the
   service-folder move (docs/SERVICE-FOLDERS-PLAN.md); the code is
   unchanged. */

export interface ImportVerdict {
  line: number;
  name: string;
  action: "create" | "update" | "rejected";
  detail: string;
}

export interface ImportReport {
  ok: boolean;
  reason?: string;
  dryRun: boolean;
  verdicts: ImportVerdict[];
  creates: number;
  updates: number;
  rejected: number;
  /** Headings in the file that this import does not use (a file read on
      the server). Said, never an error. */
  unknown?: string[];
}

/* ── A file the SERVER reads (the owner, 5 December) ─────────────────
   Excel or CSV, sent as it is: the website holds no spreadsheet library
   (its bundle sits near the PWA's precache limit). The template is made
   on the server from the same columns the import reads. */

export type ImportKind = "items" | "opening-stock" | "suppliers" | "menu" | "companies" | "guests" | "bookings";

export interface ImportFile { name: string; data: string }

/** A chosen file as the import routes take it: its name and its bytes in base64. */
export async function importFileOf(file: File): Promise<ImportFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { name: file.name, data: btoa(binary) };
}

/** Saves the blank .xlsx template for one kind. */
export function downloadImportTemplate(hotelId: string, kind: ImportKind): Promise<string> {
  return downloadFile(`/api/hotels/${hotelId}/import-templates/${kind}`);
}

/** Where each kind's import is. Guests and bookings are the old-system
    importer's own page, with its column matching, choices and Undo. */
const IMPORT_PATH: Record<Exclude<ImportKind, "guests" | "bookings">, string> = {
  items: "stores/import",
  "opening-stock": "stores/opening-stock",
  suppliers: "suppliers/import",
  menu: "till/menu/import",
  /* Release 42, FIN-3: companies and their opening bills (finance's route). */
  companies: "companies/import",
};

/** Check (`dryRun`) or import a file of one kind. A refusal is a report
    with its reason, never a throw. */
export async function importFromFile(
  hotelId: string, kind: keyof typeof IMPORT_PATH, file: ImportFile, dryRun: boolean,
): Promise<ImportReport> {
  try {
    return await api<ImportReport>(`/api/hotels/${hotelId}/${IMPORT_PATH[kind]}`,
      { method: "POST", body: JSON.stringify({ file, dryRun }) });
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message, dryRun, verdicts: [], creates: 0, updates: 0, rejected: 0 };
    }
    throw error;
  }
}
