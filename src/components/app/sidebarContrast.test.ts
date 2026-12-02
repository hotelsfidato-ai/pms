import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* VIS-03 (D27-400, the owner's "go with the council"): the sidebar's text
   uses the three on-navy tokens, the faintest 55% white (about 6:1 on
   ink-900). The 35% section labels and the 25% folded count failed AA. */
describe("the sidebar's text on navy", () => {
  it("uses only the on-navy steps, never a faint white of its own", () => {
    const sidebar = readFileSync("src/components/app/Sidebar.tsx", "utf8");
    expect(sidebar.match(/text-white\/\d+/g) ?? []).toEqual([]);
    const theme = readFileSync("src/styles/theme.css", "utf8");
    const faint = /--color-on-navy-faint:\s*rgb\(255 255 255 \/ ([\d.]+)\)/.exec(theme);
    expect(Number(faint?.[1])).toBeGreaterThanOrEqual(0.55);
  });
});
