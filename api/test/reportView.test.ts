import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { applyView, readView } from "../src/modules/reports/index.ts";
import { renderXlsx, inTurn, FilesBusy } from "../src/reportRender.ts";
import type { ReportDoc } from "../src/modules/reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   ONE VIEW OF ANY REPORT, AND THE QUEUE FOR FILES (2 December)

   applyView on a document made by hand: the search keeps rows by their
   words and a band only with a row under it, drops the builder's totals
   for one "Shown" row of money and counts; the sort orders the rows
   between bands and totals, a missing figure last. The .xlsx: a link is a
   hyperlink, a table's header frozen with filter arrows. The queue: two at
   once, the rest in order, a minute's wait refused.
   ══════════════════════════════════════════════════════════════════ */

const doc: ReportDoc = {
  report: "nc-bills", title: "NC bills",
  property: { code: "5EL", name: "5 Elements", address: null, gstin: null },
  orientation: "landscape",
  facts: [{ label: "From", value: "2026-08-01", kind: "date" }],
  sections: [{
    key: "bills", title: "Bills",
    columns: [
      { key: "bill", label: "Bill", kind: "text" }, { key: "items", label: "Items", kind: "text" },
      { key: "covers", label: "Covers", kind: "count" }, { key: "value", label: "Value", kind: "money" },
      { key: "share", label: "Share", kind: "percent" },
    ],
    rows: [
      { kind: "band", cells: { bill: "Restaurant, 01/08/2026" } },
      { kind: "row", cells: { bill: "R-2", items: "2 × Water", covers: 2, value: 40, share: 10 }, links: { bill: "/pos/5EL/bill-history?order=b" } },
      { kind: "row", cells: { bill: "R-10", items: "1 × Paneer Tikka", covers: 1, value: 320, share: 80 } },
      { kind: "row", cells: { bill: "R-3", items: "1 × Water, 1 × Tea", covers: null, value: null, share: 10 } },
      { kind: "total", cells: { bill: "Restaurant, 01/08/2026", covers: 3, value: 360, share: 100 } },
      { kind: "band", cells: { bill: "Bar, 01/08/2026" } },
      { kind: "row", cells: { bill: "B-1", items: "1 × Soda", covers: 1, value: 60, share: 100 } },
      { kind: "total", cells: { bill: "Bar", covers: 1, value: 60, share: 100 } },
    ],
  }],
  footnotes: [],
};
const bills = (d: ReportDoc) => d.sections[0]!.rows.map((r) => `${r.kind}:${r.cells["bill"]}`);

describe("applyView", () => {
  it("changes nothing when nothing is asked", () => {
    expect(applyView(doc, {})).toBe(doc);
  });

  it("keeps the rows whose words hold the search, a band only with a row under it, and one Shown total", () => {
    const shown = applyView(doc, { q: "WATER" });
    expect(bills(shown)).toEqual(["band:Restaurant, 01/08/2026", "row:R-2", "row:R-3", "total:Shown"]);
    expect(shown.sections[0]!.rows.at(-1)!.cells).toEqual(
      { bill: "Shown", items: null, covers: 2, value: 40, share: null });
    expect(shown.sections[0]!.rows[1]!.links, "a link travels with its row").toEqual({ bill: "/pos/5EL/bill-history?order=b" });
    expect(shown.facts.at(-1)).toEqual({ label: "Showing rows with", value: "WATER", kind: "text" });
  });

  it("says so when nothing matches, and adds no total", () => {
    const none = applyView(doc, { q: "biryani" });
    expect(none.sections[0]!.rows).toEqual([]);
    expect(none.sections[0]!.empty).toBe('Nothing here matches "biryani".');
  });

  it("sorts the rows within each band, bands and totals where they were, a missing figure last", () => {
    expect(bills(applyView(doc, { sort: { key: "value", dir: "desc" } }))).toEqual([
      "band:Restaurant, 01/08/2026", "row:R-10", "row:R-2", "row:R-3", "total:Restaurant, 01/08/2026",
      "band:Bar, 01/08/2026", "row:B-1", "total:Bar"]);
    expect(bills(applyView(doc, { sort: { key: "value", dir: "asc" } })).slice(1, 4)).toEqual(["row:R-2", "row:R-10", "row:R-3"]);
    expect(bills(applyView(doc, { sort: { key: "bill", dir: "asc" } })).slice(1, 4), "R-2 before R-10")
      .toEqual(["row:R-2", "row:R-3", "row:R-10"]);
  });

  it("leaves a running column out of the Shown total: its figures are not to be added (audit 13)", () => {
    const running: ReportDoc = { ...doc, sections: [{ key: "days", title: "Days",
      columns: [{ key: "day", label: "Day", kind: "text" }, { key: "difference", label: "Difference", kind: "money" },
        { key: "open", label: "Not yet banked", kind: "money", sum: false }],
      rows: [{ kind: "row", cells: { day: "Monday", difference: 100, open: 100 } },
        { kind: "row", cells: { day: "Tuesday", difference: 50, open: 150 } }] }] };
    expect(applyView(running, { q: "day" }).sections[0]!.rows.at(-1)!.cells).toEqual({ day: "Shown", difference: 150, open: null });
  });

  it("every running or balance column a builder makes opts out (audit 13)", async () => {
    const builders = "../src/modules/reports/builders/";
    const { readFileSync } = await import("node:fs");
    const read = (f: string) => readFileSync(new URL(`${builders}${f}`, import.meta.url), "utf8");
    expect(read("cashReconciliation.ts")).toMatch(/\{ \.\.\.col\("open", "Not yet banked"\), sum: false \}/);
    expect(read("supplierDues.ts")).toMatch(/\{ \.\.\.col\("balance", "Balance"\), sum: false \}/);
    expect(read("cityLedger.ts")).toMatch(/\{ \.\.\.col\("balance", "Balance"\), sum: false \}/);
  });

  it("reads the view from the address and refuses a malformed one in a sentence", () => {
    expect(readView({ q: "  water ", sort: "value:desc" })).toEqual({ q: "water", sort: { key: "value", dir: "desc" } });
    expect(readView({ q: "   " })).toEqual({});
    expect(readView({ sort: "value" })).toEqual({ error: "Sort must be written column:asc or column:desc." });
    expect(readView({ q: "x".repeat(101) })).toEqual({ error: "The search can be at most 100 letters." });
  });
});

describe("the .xlsx", () => {
  it("makes a link a hyperlink, and freezes the table's header with filter arrows on it", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await renderXlsx(doc, { name: "GM", at: new Date("2026-08-02T10:00:00Z"), timezone: "Asia/Kolkata" }) as never); // exceljs's Buffer type, as in ncAndItemSales.test.ts
    const sheet = book.worksheets[0]!;
    let head = 0;
    let link: ExcelJS.CellHyperlinkValue | null = null;
    sheet.eachRow((row, n) => {
      if (row.getCell(1).value === "Bill") head = n;
      const v = row.getCell(1).value;
      if (v && typeof v === "object" && "hyperlink" in v) link = v;
    });
    expect(link).toMatchObject({ text: "R-2" });
    expect(link!.hyperlink).toMatch(/^https?:\/\/[^/]+\/pos\/5EL\/bill-history\?order=b$/);
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: head });
    /* Read back, exceljs gives the filter as its range: the header row, columns A to E, down to the last row. */
    expect(sheet.autoFilter).toBe(`A${head}:E${sheet.rowCount - 2}`);
  });
});

describe("the queue for files", () => {
  it("makes two at once, the rest in order, and refuses one that waited too long", async () => {
    const started: number[] = [];
    const release: Array<() => void> = [];
    const job = (n: number) => () => {
      started.push(n);
      return new Promise<number>((resolve) => release.push(() => resolve(n)));
    };
    const a = inTurn(job(1));
    const b = inTurn(job(2));
    const c = inTurn(job(3));
    const late = inTurn(job(4), 30);
    await new Promise((r) => setTimeout(r, 5));
    expect(started, "two at once; three and four wait").toEqual([1, 2]);
    await expect(late).rejects.toBeInstanceOf(FilesBusy);
    await expect(late).rejects.toThrow("The server is busy making other files. Try again in a minute.");
    release.shift()!();
    expect(await a).toBe(1);
    await new Promise((r) => setTimeout(r, 5));
    expect(started, "three takes the turn one gave back; four left the line").toEqual([1, 2, 3]);
    release.shift()!();
    release.shift()!();
    expect(await Promise.all([b, c])).toEqual([2, 3]);
    /* Every turn given back: two more start at once. */
    const d = inTurn(job(5));
    const e = inTurn(job(6));
    await new Promise((r) => setTimeout(r, 5));
    expect(started.slice(-2)).toEqual([5, 6]);
    release.splice(0).forEach((go) => go());
    await Promise.all([d, e]);
  });
});
