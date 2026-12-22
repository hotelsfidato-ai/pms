import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";

/* ══════════════════════════════════════════════════════════════════
   THIS SERVICE CHANGES A RATE IN ONE PLACE ONLY: A PERSON'S APPROVE

   D7-4, the owner, 7 December. It replaces D18-15 ("it shows and
   suggests; it never changes a price by itself") in ONE way only: the
   owner, an Admin or the GM presses Approve on a suggestion and the PMS
   rate for that night and room type changes, inside the floor and
   ceiling, recorded with who, when, from and to. Never automatic. No
   channel manager.

   A promise a person keeps by remembering is a promise somebody forgets.
   A later session adding "just a nightly auto-apply", "just a stop-sell"
   or "just a nudge to the channel manager" would break the rule this
   service lives under, and every other gate would stay green. So this
   reads every file in both of this service's folders and refuses:

     an SQL write to any table but this service's own five - and an
       update or delete of the approvals record, which is kept
     a router answering a write on any address but its own four
     a write over HTTP from the screen to any address but those four
     an address of the inventory service's price writers
     the inventory service, by import
     the channel manager

   and it holds the ONE write of a rate to exactly one line: the base
   writer, named once, inside the approve route of suggestions.ts and
   nowhere else in either folder.

   WHY A TEXT SEARCH AND NOT A TYPE. There is no type that says "this
   module cannot write a price". The write could be SQL in a route, a
   `fetch` in a screen, or a call into another service; the only thing
   they share is that they are written down in this folder. A false
   positive fails SAFE.

   SEEN TO FAIL, 7 December, each fault put in and taken out again: an
   update of `rates` in pickup.ts; a second call of the base writer in
   the bounds route; a new `.post(` route; a PUT to /pricing/base from
   the screen; an import of the inventory service; a delete from
   rate_approvals; a channel-manager import.

   THIS FILE IS EXCLUDED FROM ITS OWN SEARCH - it is where the banned
   words are written down.
   ══════════════════════════════════════════════════════════════════ */

/* This file lives in src/modules/revenue-management. */
const ROOT = join(__dirname, "..", "..", "..");
const FOLDERS = [
  join(ROOT, "src", "modules", "revenue-management"),
  join(ROOT, "api", "src", "modules", "revenue-management"),
];
const SELF = "neverWritesARate.test.ts";
const SOURCE = /\.(ts|tsx)$/;

/* This service's own tables (migration 303; the pricing rules' two, 349), and the
   addresses that write them. A rule is kept there; it is never a rate. */
const OWN = /\b(rate_bounds|rate_comp_set|rate_approvals|rate_rules|rate_rule_settings)\b/;
const KEPT = /\brate_approvals\b/;
const OWN_ADDRESS = /\/revenue\/(bounds|comp-set|approve|rules)\b/;

/* The inventory service's writers of a price, in SQL (053, 090, 162). */
const RATE_WRITER = /\b(set_rate|set_base_price|set_basis_price|set_offset|set_addon|set_restriction)\b|\b(setRate|setRestriction)\b/;
const THE_ONE = "api/src/modules/revenue-management/suggestions.ts";

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (SOURCE.test(name) && name !== SELF) out.push(path);
  }
  return out;
}

const RULES: Array<{ what: string; bad: (line: string) => boolean }> = [
  { what: "an SQL insert into another service's table",
    bad: (l) => /\binsert\s+into\b/i.test(l) && !OWN.test(l) },
  { what: "an SQL update of a table not this service's, or of the approvals record",
    bad: (l) => /\bupdate\s+[a-z_."]+\s+set\b/i.test(l) && (!OWN.test(l) || KEPT.test(l)) },
  { what: "an SQL delete from a table not this service's, or from the approvals record",
    bad: (l) => /\bdelete\s+from\b/i.test(l) && (!OWN.test(l) || KEPT.test(l)) },
  /* Every shape a write takes over HTTP in this codebase: the options bag
     `@/lib/api` takes, and a Hono router answering a write. */
  { what: "a write over HTTP to another address",
    bad: (l) => /method\s*:\s*["'`](post|put|patch|delete)/i.test(l) && !OWN_ADDRESS.test(l) },
  { what: "a router answering a write on another address",
    bad: (l) => /\.(post|put|patch|delete)\s*\(/i.test(l) && !OWN_ADDRESS.test(l) },
  { what: "an address of the inventory service's price writers",
    bad: (l) => /\/(pricing|rate-grid|restrictions|rate-plans|group\/rate-change)\b|room-types\/[^"'`]*\/rate\b/.test(l) },
  { what: "the inventory service, by import",
    bad: (l) => /from\s+["'`][^"'`]*(modules|\.\.)\/inventory\b/.test(l) },
  /* Nothing here talks to SU. The channel manager pushes rates to the
     booking sites; an approval that reached it would be a price moved at
     every site at once (D7-4: no OTA push until one is connected). */
  { what: "the channel manager", bad: (l) => /channel-manager|channelManager|pushRate|\/api\/channel\b/i.test(l) },
];

const name = (file: string) => relative(ROOT, file).split(sep).join("/");

describe("revenue management changes a rate only when a person approves it", () => {
  const files = FOLDERS.flatMap(walk);

  it("has files to check - an empty search proves nothing", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("contains nothing else that could write", () => {
    const found: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        for (const { what, bad } of RULES) {
          if (bad(line)) found.push(`${name(file)}:${i + 1} - ${what}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it("names the rate writer exactly once, inside the approve route", () => {
    const uses: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (RATE_WRITER.test(line)) uses.push(`${name(file)}:${i + 1}`);
      });
    }
    expect(uses).toHaveLength(1);
    const [where, at] = uses[0]!.split(":") as [string, string];
    expect(where).toBe(THE_ONE);

    /* Inside the approve route: after its line, and no other route in between. */
    const lines = readFileSync(join(ROOT, THE_ONE), "utf8").split("\n");
    const route = lines.findIndex((l) => /\.post\(\s*["'`]\/:code\/revenue\/approve["'`]/.test(l));
    expect(route).toBeGreaterThan(-1);
    expect(Number(at) - 1).toBeGreaterThan(route);
    const between = lines.slice(route + 1, Number(at) - 1);
    expect(between.filter((l) => /^\s*\w+\.(get|post|put|patch|delete)\s*\(/.test(l))).toEqual([]);
    expect(lines[Number(at) - 1]).toMatch(/select app\.set_base_price\(/);
  });
});
