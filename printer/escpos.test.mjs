// The Fidato Printer app's ESC/POS slip (escpos.js), run by the web's vitest.
import { raster, printMm } from "./escpos.js";

/* A BGRA bitmap w x h, white, with black rows at `ink`. */
const bitmap = (w, h, ink) => {
  const b = Buffer.alloc(w * h * 4, 255);
  for (const y of ink) b.fill(0, y * w * 4, y * w * 4 + w * 4 - 4 * 8); // the last 8 dots stay white
  for (let i = 3; i < b.length; i += 4) b[i] = 255;
  return b;
};

describe("Fidato Printer: the slip as ESC/POS", () => {
  it("is as long as its ink: the blank above and below is dropped, then a cut", () => {
    const out = raster(bitmap(16, 10, [3, 5]), 16, 10);
    expect([...out.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    // GS v 0, 2 bytes a row, rows 3 to 5: three rows
    expect([...out.subarray(2, 10)]).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 3, 0]);
    expect([...out.subarray(10, 16)]).toEqual([0xff, 0x00, 0x00, 0x00, 0xff, 0x00]);
    expect([...out.subarray(16)]).toEqual([0x1d, 0x56, 0x42, 0]);
  });
  it("a blank slip is nothing to print", () => {
    expect(raster(bitmap(8, 4, []), 8, 4)).toBeNull();
  });
  it("a long slip goes in bands of 256 rows", () => {
    const out = raster(bitmap(16, 600, [0, 599]), 16, 600);
    const bands = [...out].filter((_, i) => out[i] === 0x1d && out[i + 1] === 0x76).length;
    expect(bands).toBe(3);
  });
  it("prints 72 mm of an 80 mm roll, 48 of a 58", () => {
    expect(printMm(80)).toBe(72);
    expect(printMm(58)).toBe(48);
  });
});
