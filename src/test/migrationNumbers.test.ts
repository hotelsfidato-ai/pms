import { it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/* ══════════════════════════════════════════════════════════════════
   ONE NUMBER, ONE MIGRATION

   The database history is one sequence, replayed from 001 on every
   deploy (db/migrate.sh), and later files build on earlier ones across
   services — so it stays one folder even though the code is split by
   service. With several agents working at once, two of them reaching for
   "the next number" would both write 090. The number is claimed in
   HANDOVER first; this is what refuses the collision if it happens anyway.
   ══════════════════════════════════════════════════════════════════ */

const DIR = join(__dirname, "..", "..", "db", "migrations");

it("migrations are numbered 001 upwards, once each, with no gaps", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  const badNames = files.filter((f) => !/^\d{3}_[a-z0-9_]+\.sql$/.test(f));
  expect(badNames).toEqual([]);

  const numbers = files.map((f) => Number(f.slice(0, 3)));
  const taken = new Map<number, string[]>();
  files.forEach((f, i) => taken.set(numbers[i]!, [...(taken.get(numbers[i]!) ?? []), f]));
  const twice = [...taken.values()].filter((names) => names.length > 1);
  expect(twice).toEqual([]);

  const expected = Array.from({ length: files.length }, (_, i) => i + 1);
  expect(numbers).toEqual(expected);
});

/* A DEPLOY REPLAYS EVERY FILE OVER LIVE ROWS (MEMORY 522). A list of allowed
   values that a later file widens must be as wide in the earlier one, or the
   first row to use the new value stops the next deploy. Inside a `do $$` block
   the older files ask first whether the wider list is there, so only a bare
   `add constraint` is read. */
it("no earlier migration puts back a shorter list than a later one allows", () => {
  const last = new Map<string, Set<string>>();
  const shorter: string[] = [];
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql")).sort().reverse()) {
    const sql = readFileSync(join(DIR, f), "utf8").replace(/--[^\n]*/g, "");
    const bare = sql.replace(/\bdo\s+(\$\w*\$)[\s\S]*?\1/gi, "");
    const lists = (text: string) => [...text.matchAll(/add\s+constraint\s+(\w+)\s+check\s*([\s\S]*?);/gi)]
      .map((m) => [m[1]!, new Set([...m[2]!.matchAll(/'([^']+)'/g)].map((v) => v[1]!))] as const);
    for (const [name, values] of lists(bare)) {
      const missing = [...(last.get(name) ?? [])].filter((v) => !values.has(v));
      if (missing.length) shorter.push(`${f}: ${name} lacks ${missing.join(", ")}`);
    }
    for (const [name, values] of lists(sql)) if (!last.has(name)) last.set(name, values);
  }
  expect(shorter).toEqual([]);
});
