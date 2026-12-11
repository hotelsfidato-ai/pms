// The Fidato Printer app's ESC/POS slip (escpos.js), run by the web's vitest.
import { raster, printMm, readStatus, parseSent, ASK_STATUS } from "./escpos.js";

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

/* IS IT PRINTED? (1.4.0) The printer's answers to DLE EOT 1, 2 and 4, as the
   ESC/POS manual gives them for each state (fixed bits 0001 0010). Not yet
   recorded from the hotel's own printer: when it is, its bytes go here too. */
describe("Fidato Printer: the printer's answer", () => {
  const said = (...b) => readStatus(Buffer.from(b));
  it("asks DLE EOT 1, 2 and 4 after the slip", () => {
    expect([...ASK_STATUS]).toEqual([0x10, 4, 1, 0x10, 4, 2, 0x10, 4, 4]);
  });
  it("all well is printed - the drawer pin (bit 2 of the first) changes nothing", () => {
    expect(said(0x12, 0x12, 0x12).ok).toBe(true);
    expect(said(0x16, 0x12, 0x12).ok).toBe(true);
  });
  it("paper running low still printed, and says so", () => {
    expect(said(0x12, 0x12, 0x1e)).toMatchObject({ ok: true, low: true });
  });
  it("paper out is not printed", () => {
    expect(said(0x1a, 0x32, 0x72)).toEqual({ ok: false, reason: "The printer is out of paper." });
    expect(said(0x1a, 0x32, 0x12).ok).toBe(false);
  });
  it("the cover open is not printed", () => {
    expect(said(0x1a, 0x16, 0x12)).toEqual({ ok: false, reason: "The printer's cover is open." });
  });
  it("an error is not printed", () => {
    expect(said(0x1a, 0x52, 0x12).reason).toMatch(/error/);
  });
  it("offline for any other reason is not printed", () => {
    expect(said(0x1a, 0x12, 0x12)).toEqual({ ok: false, reason: "The printer is offline." });
  });
  it("no answer, or not three answers, cannot be told from a printer that is off", () => {
    expect(said().ok).toBeNull();
    expect(said(0x12, 0x12).ok).toBeNull();
    /* Bytes without the fixed bits are not answers: noise on the line. */
    expect(said(0xff, 0x00, 0x12).ok).toBeNull();
  });
  it("reads the script's answer: the job and the bytes, or why Windows refused", () => {
    expect(parseSent("41|12-12-72")).toEqual({ job: 41, answer: Buffer.from([0x12, 0x12, 0x72]) });
    expect(parseSent("41|").answer.length).toBe(0);
    expect(parseSent("!The printer X could not be opened (1801).")).toEqual({ error: "The printer X could not be opened (1801)." });
    expect(parseSent("").error).toBeTruthy();
  });
});
