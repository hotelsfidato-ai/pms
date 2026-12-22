import { it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as apiModule from "@/lib/api";
import * as csvModule from "@/lib/csv";
import { downloadListCsv } from "@/lib/listCsv";

/* A CSV MADE IN THE BROWSER IS WRITTEN IN THE ACTIVITY LOG (audit 18 Dec). */
afterEach(() => vi.restoreAllMocks());

const table = { headers: ["Guest", "Phone"], rows: [["Asha Rao", "9000000001"], ["Ben Ito", null]] };

it("saves the file and says which list and how many rows, never a row", () => {
  const saved = vi.spyOn(csvModule, "downloadCsv").mockImplementation(() => {});
  const api = vi.spyOn(apiModule, "api").mockResolvedValue({ ok: true });
  downloadListCsv("5EL", "bill history", "1 Aug to 2 Aug", table);
  expect(saved).toHaveBeenCalledWith("5el-bill-history-1-aug-to-2-aug.csv", "Guest,Phone\r\nAsha Rao,9000000001\r\nBen Ito,");
  expect(api).toHaveBeenCalledWith("/api/hotels/5EL/exports/noted",
    { method: "POST", body: JSON.stringify({ title: "bill history, 1 Aug to 2 Aug", rows: 2 }) });
});

it("still saves it when the line cannot be written", async () => {
  const saved = vi.spyOn(csvModule, "downloadCsv").mockImplementation(() => {});
  vi.spyOn(apiModule, "api").mockRejectedValue(new Error("no connection"));
  downloadListCsv("5EL", "bill history", "today", table);
  await Promise.resolve();
  expect(saved).toHaveBeenCalledOnce();
});

it("is the only way a list is saved as a CSV", () => {
  const src = join(__dirname, "..");
  const users = readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .filter((f) => /\bdownloadCsv\b/.test(readFileSync(join(src, f), "utf8")));
  /* csv.ts makes it; importSpec.ts saves an import's empty template. */
  expect(users.sort()).toEqual(["lib/csv.ts", "lib/importSpec.ts", "lib/listCsv.ts"]);
});
