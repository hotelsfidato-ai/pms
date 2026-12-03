import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/* ══════════════════════════════════════════════════════════════════
   ONE PAGE SHAPE (the owner, 2 December, from the eZee study)

   Title on the left; on the right the page's one main action, then
   Export, then Search - in PageHeader's own slots (`primary`, `exports`,
   `search`), which draw them in that order. A list that put PDF and
   Excel before its Add button, or two primaries side by side, read
   differently from the list next to it. This refuses a PageHeader whose
   `actions` hold a primary button or the export buttons.
   ══════════════════════════════════════════════════════════════════ */

const ROOT = join(__dirname, "..", "..", "..");

/* Not lists, or not this lane's: each with its reason. A record page's
   buttons follow its state, and a form's sit beside its Cancel. */
const NOT_A_LIST = new Set([
  "src/modules/banquet/pages/BanquetEvent.tsx", // one function's record
  "src/modules/laundry/pages/Docket.tsx", // one bag's record
  "src/modules/purchasing/pages/PurchaseRequest.tsx", // one order's record, by its state
  "src/modules/stores/pages/Stores.tsx", // the count sheet: Cancel and Save the count
  "src/modules/admin/pages/Property.tsx", // Setup: one property's record
  "src/modules/admin/pages/People.tsx", // Setup (another lane's, 3 December)
  "src/modules/admin/pages/Activity.tsx", // Setup
  "src/modules/admin/pages/Admin.tsx", // Setup
  "src/modules/admin/pages/SignIns.tsx", // Setup
  "src/modules/guests/pages/BookingSources.tsx", // Setup
  "src/modules/inventory/pages/CancellationTerms.tsx", // Setup
  "src/modules/inventory/pages/Rates.tsx", // Setup
  "src/modules/pos/pages/BillHistory.tsx", // the restaurant's place
  "src/modules/pos/pages/Menu.tsx", // the restaurant's place
  "src/modules/pos/pages/Pos.tsx", // the restaurant's place
  "src/modules/pos/pages/TableBookings.tsx", // the restaurant's place
]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** The text of a `{...}` starting at `at`, braces balanced. */
function braced(src: string, at: number): string {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  return "";
}

/** Where a JSX opening tag starting at `at` ends. */
function tagEnd(src: string, at: number): number {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") depth--;
    else if (src[i] === ">" && depth === 0) return i;
  }
  return src.length;
}

function offenders(): string[] {
  const out: string[] = [];
  for (const file of sources(join(ROOT, "src"))) {
    const name = relative(ROOT, file).replace(/\\/g, "/");
    if (NOT_A_LIST.has(name)) continue;
    const src = readFileSync(file, "utf8");
    for (let at = src.indexOf("<PageHeader"); at >= 0; at = src.indexOf("<PageHeader", at + 1)) {
      const end = tagEnd(src, at);
      const a = src.indexOf("actions={", at);
      if (a < 0 || a > end) continue;
      const actions = braced(src, a + "actions=".length);
      const line = src.slice(0, at).split("\n").length;
      if (/variant="primary"/.test(actions)) out.push(`${name}:${line} a primary in actions (use primary=)`);
      if (/<ExportButtons\b/.test(actions)) out.push(`${name}:${line} export in actions (use exports=)`);
    }
  }
  return out;
}

describe("one page shape", () => {
  it("puts the main action and the exports in PageHeader's own slots", () => {
    expect(offenders()).toEqual([]);
  });
});
