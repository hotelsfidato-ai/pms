/* ══════════════════════════════════════════════════════════════════
   A SLIP IN THE PRINTER'S OWN LANGUAGE (1.3.0, the owner's photos of
   6 December: the app printed every slip the whole length of the paper
   chosen in the printer's preferences, with the slip in the middle)

   Electron's silent print on Windows ignores the paper size it is given
   and uses the driver's paper (electron/electron#31705, #39590), and the
   page is then centred on it. So the app no longer prints a page: it takes
   a picture of the slip at the printer's own dots and sends it as ESC/POS -
   a raster image, a little paper, a cut. The slip is exactly as long as it
   is, on every receipt printer that speaks ESC/POS (nearly all of them).
   ══════════════════════════════════════════════════════════════════ */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

/* 203 dpi: 8 dots a millimetre. The printing width of an 80 mm roll is
   72 mm, of a 58 mm roll 48 mm - the papers the Tenax driver lists. */
const DOTS_PER_MM = 8;
const printMm = (paperMm) => (paperMm === 58 ? 48 : 72);

/* Darker than this is ink. Thermal paper has no grey: text in the PMS's
   lighter greys still prints, its anti-aliased edges do not smear. */
const INK = 180;

/** ESC/POS bytes for a BGRA bitmap `width` x `height` (Electron's
    NativeImage.toBitmap() on Windows): blank rows above and below are
    dropped, the picture goes in bands, then the paper to the cutter and a
    cut. */
function raster(bgra, width, height) {
  const bytesPerRow = Math.ceil(width / 8);
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(bytesPerRow);
    let ink = false;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = bgra[i + 3] / 255;
      /* Luminance over white: a transparent pixel is paper. */
      const lum = 255 - a * (255 - (0.114 * bgra[i] + 0.587 * bgra[i + 1] + 0.299 * bgra[i + 2]));
      if (lum < INK) { row[x >> 3] |= 0x80 >> (x & 7); ink = true; }
    }
    rows.push(ink ? row : null);
  }
  const first = rows.findIndex(Boolean);
  if (first < 0) return null;
  let last = rows.length - 1;
  while (!rows[last]) last--;

  const out = [Buffer.from([0x1b, 0x40])];                  // ESC @: start clean
  /* Bands of 256 rows: some printers take no taller picture at once. */
  for (let y = first; y <= last; y += 256) {
    const n = Math.min(256, last + 1 - y);
    out.push(Buffer.from([0x1d, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, n & 0xff, n >> 8]));
    for (let r = y; r < y + n; r++) out.push(rows[r] || Buffer.alloc(bytesPerRow));
  }
  out.push(Buffer.from([0x1d, 0x56, 0x42, 0]));             // GS V B 0: paper to the cutter, cut
  return Buffer.concat(out);
}

/* The bytes to the printer as they are (RAW), through Windows' own spooler:
   a few lines of C# that PowerShell compiles, so the app needs nothing more. */
const RAW_PS = (printer, file) => `
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class FidatoRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int l, DOCINFO d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int w);
  public static string Send(string printer, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "The printer " + printer + " could not be opened (" + Marshal.GetLastWin32Error() + ").";
    try {
      if (StartDocPrinter(h, 1, new DOCINFO { pDocName = "Fidato slip", pDataType = "RAW" }) == 0) return "The printer did not take the slip (" + Marshal.GetLastWin32Error() + ").";
      StartPagePrinter(h); int w; bool ok = WritePrinter(h, bytes, bytes.Length, out w); EndPagePrinter(h); EndDocPrinter(h);
      return ok && w == bytes.Length ? "" : "The printer took only part of the slip.";
    } finally { ClosePrinter(h); }
  }
}
"@
$why = [FidatoRaw]::Send('${printer.replace(/'/g, "''")}', [IO.File]::ReadAllBytes('${file.replace(/'/g, "''")}'))
if ($why) { [Console]::Out.Write($why); exit 1 }
`;

function sendRaw(printer, bytes) {
  const file = path.join(os.tmpdir(), `fidato-slip-${Date.now()}.bin`);
  fs.writeFileSync(file, bytes);
  const script = Buffer.from(RAW_PS(printer, file), "utf16le").toString("base64");
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", script],
      { windowsHide: true, timeout: 30000 }, (error, out) => {
        fs.rm(file, { force: true }, () => {});
        resolve(error ? String(out || "").trim() || "The printer did not take it." : null);
      });
  });
}

module.exports = { DOTS_PER_MM, printMm, raster, sendRaw };
