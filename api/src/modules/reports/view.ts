import type { Cell, ReportDoc, ReportRow, ReportSection } from "./document.ts";

/* ══════════════════════════════════════════════════════════════════
   ONE VIEW OF ANY REPORT, MADE ON THE SERVER (the owner, 2 December:
   "the front end is just a show"; .local/dec02/reports-decision.md, B)

   What the person asked of the table - a search, a column to sort by - is
   applied here, to the built document, by the screen's route and the file
   routes alike, so the PDF, the .xlsx and the CSV are what is on screen.

     q        keep the rows whose words contain it (any case); a band stays
              only when a row under it does. The builder's totals were of
              every row, so they go, and each section gets one "Shown" row
              adding up its money and counts over the rows kept (a percent
              or a ratio does not add up: "-"; nor does a running column,
              one marked `sum: false`).
     sort     key:asc or key:desc - the rows between two bands or totals,
              in that order; bands and totals stay where they are. A figure
              nobody holds sorts last either way.
   ══════════════════════════════════════════════════════════════════ */

export interface ReportViewParams {
  q?: string;
  sort?: { key: string; dir: "asc" | "desc" };
}

/** The view, checked as readQuery checks the rest: a malformed part is refused in a sentence. */
export function readView(q: Record<string, string | undefined>): { error: string } | ReportViewParams {
  const view: ReportViewParams = {};
  const words = q["q"]?.trim();
  if (words) {
    if (words.length > 100) return { error: "The search can be at most 100 letters." };
    view.q = words;
  }
  if (q["sort"]) {
    const m = /^([A-Za-z0-9_-]{1,40}):(asc|desc)$/.exec(q["sort"]);
    if (!m) return { error: "Sort must be written column:asc or column:desc." };
    view.sort = { key: m[1]!, dir: m[2] as "asc" | "desc" };
  }
  return view;
}

const SUMMED = new Set(["money", "rupees", "count"]);

/** Nulls last; numbers as numbers; words as a person reads them ("T2" before "T10"). */
function compare(a: Cell | undefined, b: Cell | undefined, dir: 1 | -1): number {
  const none = (v: Cell | undefined) => v === null || v === undefined || v === "";
  if (none(a) || none(b)) return none(a) === none(b) ? 0 : none(a) ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * dir;
  return String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" }) * dir;
}

function viewSection(section: ReportSection, view: ReportViewParams): ReportSection {
  let rows = section.rows;
  const extra: Partial<ReportSection> = {};

  if (view.q) {
    const needle = view.q.toLowerCase();
    const words = section.columns.filter((c) => c.kind === "text");
    const kept: ReportRow[] = [];
    let band: ReportRow | null = null;
    for (const r of rows) {
      if (r.kind === "band") { band = r; continue; }
      if (r.kind === "total") continue;
      if (!words.some((c) => String(r.cells[c.key] ?? "").toLowerCase().includes(needle))) continue;
      if (band) { kept.push(band); band = null; }
      kept.push(r);
    }
    const plain = kept.filter((r) => r.kind === "row");
    rows = kept;
    if (plain.length) {
      const cells: Record<string, Cell> = {};
      section.columns.forEach((c, i) => {
        /* Added up only where every row kept holds this column's own unit. */
        const summed = c.sum !== false && SUMMED.has(c.kind) && plain.every((r) => (r.unit ?? c.kind) === c.kind);
        cells[c.key] = i === 0 ? "Shown"
          : summed ? Math.round(plain.reduce((s, r) => s + (Number(r.cells[c.key]) || 0), 0) * 100) / 100
          : null;
      });
      rows = [...kept, { kind: "total", cells }];
    }
    if (section.rows.length) extra.empty = `Nothing here matches "${view.q}".`;
  }

  if (view.sort && section.columns.some((c) => c.key === view.sort!.key)) {
    const { key, dir } = view.sort;
    const sign = dir === "asc" ? 1 : -1;
    const out: ReportRow[] = [];
    let run: ReportRow[] = [];
    const flush = () => { out.push(...run.sort((a, b) => compare(a.cells[key], b.cells[key], sign))); run = []; };
    for (const r of rows) {
      if (r.kind === "row") { run.push(r); continue; }
      flush();
      out.push(r);
    }
    flush();
    rows = out;
  }

  return { ...section, ...extra, rows };
}

/** The document as the person asked to see it. Untouched when nothing was asked. */
export function applyView(doc: ReportDoc, view: ReportViewParams): ReportDoc {
  if (!view.q && !view.sort) return doc;
  return {
    ...doc,
    /* The file says it is a part: "Showing rows with" the words asked. */
    facts: view.q ? [...doc.facts, { label: "Showing rows with", value: view.q, kind: "text" }] : doc.facts,
    sections: doc.sections.map((s) => viewSection(s, view)),
  };
}
