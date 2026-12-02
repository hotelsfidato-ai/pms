import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* ══════════════════════════════════════════════════════════════════
   MOTION (the owner, 2 December: "smooth transitions, the Apple way")

   jsdom draws nothing, so this reads theme.css itself:
   1. the motion tokens exist and nothing is slower than 320ms;
   2. keyframes move only opacity and transform (never the layout);
   3. under prefers-reduced-motion every transition and keyframe is cut,
      and the surfaces that explain a change only fade, never move.
   ══════════════════════════════════════════════════════════════════ */

const CSS = readFileSync(join(__dirname, "..", "styles", "theme.css"), "utf8");

/** The body of every `@media (prefers-reduced-motion: reduce) { ... }`. */
function reducedBlocks(css: string): string[] {
  const out: string[] = [];
  let at = css.indexOf("@media (prefers-reduced-motion: reduce)");
  while (at >= 0) {
    let i = css.indexOf("{", at) + 1, depth = 1;
    const start = i;
    while (depth > 0) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; }
    out.push(css.slice(start, i - 1));
    at = css.indexOf("@media (prefers-reduced-motion: reduce)", i);
  }
  return out;
}

describe("motion tokens", () => {
  it("has the curves and the four durations, none over 320ms", () => {
    for (const name of ["--ease-out", "--ease-in-out", "--ease-drawer"]) {
      expect(CSS).toMatch(new RegExp(`${name}: cubic-bezier\\(`));
    }
    const durations = [...CSS.matchAll(/--duration-(\w+): (\d+)ms;/g)];
    expect(durations.map((d) => d[1])).toEqual(["quick", "menu", "base", "slow"]);
    for (const d of durations) expect(Number(d[2])).toBeLessThanOrEqual(320);
  });

  it("every keyframe animates only opacity, transform (scale, translate) or a filter", () => {
    const frames = [...CSS.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)];
    expect(frames.length).toBeGreaterThan(5);
    for (const [, name, body] of frames) {
      const props = [...(body ?? "").matchAll(/([a-z-]+):/g)].map((m) => m[1]);
      for (const p of props) expect([name, p]).toEqual([name, expect.stringMatching(/^(opacity|transform|scale|translate|filter)$/)]);
    }
  });
});

describe("reduced motion turns the animations off", () => {
  const blocks = reducedBlocks(CSS);

  it("cuts every transition and keyframe to nothing", () => {
    const all = blocks.join("\n");
    expect(all).toMatch(/animation-duration: 0\.01ms !important/);
    expect(all).toMatch(/transition-duration: 0\.01ms !important/);
    expect(all).toMatch(/animation-iteration-count: 1 !important/);
  });

  it("gives every moving surface a fade instead of its movement", () => {
    const all = blocks.join("\n");
    const surfaces = new Set([...CSS.matchAll(/\.(motion-[\w-]+)\[data-state="open"\]/g)].map((m) => m[1]));
    expect(surfaces.size).toBeGreaterThanOrEqual(5);
    for (const s of surfaces) expect(all).toContain(`.${s}[data-state="open"]`);
    /* Inside the reduced blocks no animation names anything but a fade. */
    const named = [...all.matchAll(/animation: (fidato-[\w-]+)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    for (const n of named) expect(n).toMatch(/^fidato-fade-(in|out)$/);
    expect(all).not.toMatch(/transform:(?!\s*none)/);
  });
});
