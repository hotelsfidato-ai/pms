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

/* ── IS IT PRINTED? (1.4.0, release 42) ─────────────────────────────
   After the slip the app asks the printer itself, with ESC/POS real-time
   status (DLE EOT n, answered at once even while the printer is stopped):
     n = 1  printer status   bit 3: offline
     n = 2  offline cause    bit 2: cover open, bit 5: stopped at paper end,
                             bit 6: an error
     n = 4  paper sensor     bits 5 and 6: paper out (2 and 3: running low)
   Every answer has the fixed bits 0001 0010 (bits 1 and 4 on, 0 and 7 off);
   a byte without them is not an answer. Anything wrong, or no answer, is
   NOT printed - the server keeps the slip and it is tried again. */
const ASK_STATUS = Buffer.from([0x10, 0x04, 0x01, 0x10, 0x04, 0x02, 0x10, 0x04, 0x04]);
const isAnswer = (b) => (b & 0x93) === 0x12;

/** The printer's three answers, in the order asked, read as one verdict:
    { ok: true } printed; { ok: false, reason } not printed; { ok: null } the
    printer said nothing (or not three answers) - it cannot be told apart
    from a printer that is off. */
function readStatus(bytes) {
  const got = [...(bytes || [])].filter(isAnswer);
  if (got.length < 3) return { ok: null, reason: "The printer did not answer." };
  const [printer, cause, paper] = got.slice(-3);
  if ((paper & 0x60) === 0x60 || (cause & 0x20)) return { ok: false, reason: "The printer is out of paper." };
  if (cause & 0x04) return { ok: false, reason: "The printer's cover is open." };
  if (cause & 0x40) return { ok: false, reason: "The printer has an error. Switch it off and on." };
  if (printer & 0x08) return { ok: false, reason: "The printer is offline." };
  return { ok: true, reason: null, low: (paper & 0x0c) === 0x0c };
}

/* The bytes to the printer as they are (RAW), through Windows' own spooler:
   a few lines of C# that PowerShell compiles, so the app needs nothing more.
   With `ask` the status question follows the slip in the same job and the
   printer's answer is read back (ReadPrinter, up to 4 seconds): the script
   writes the job's number and the answer in hex, "12|12-12-12". */
const RAW_PS = (printer, file, ask) => `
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
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ReadPrinter(IntPtr h, byte[] b, int n, out int r);
  public static string Send(string printer, byte[] bytes, bool ask) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "!The printer " + printer + " could not be opened (" + Marshal.GetLastWin32Error() + ").";
    try {
      int job = StartDocPrinter(h, 1, new DOCINFO { pDocName = "Fidato slip", pDataType = "RAW" });
      if (job == 0) return "!The printer did not take the slip (" + Marshal.GetLastWin32Error() + ").";
      StartPagePrinter(h); int w; bool ok = WritePrinter(h, bytes, bytes.Length, out w); EndPagePrinter(h);
      if (!ok || w != bytes.Length) { EndDocPrinter(h); return "!The printer took only part of the slip."; }
      var got = new System.Collections.Generic.List<byte>();
      if (ask) {
        /* The port is open until EndDocPrinter: read the answer before it. */
        var until = DateTime.Now.AddSeconds(4); var buf = new byte[16];
        var t = new System.Threading.Thread(() => {
          while (got.Count < 3 && DateTime.Now < until) {
            int r; if (ReadPrinter(h, buf, buf.Length, out r) && r > 0) { lock (got) { for (int i = 0; i < r; i++) got.Add(buf[i]); } }
            else System.Threading.Thread.Sleep(200);
          }
        });
        t.IsBackground = true; t.Start(); t.Join(5000);
      }
      EndDocPrinter(h);
      lock (got) { return job + "|" + BitConverter.ToString(got.ToArray()); }
    } finally { ClosePrinter(h); }
  }
}
"@
$said = [FidatoRaw]::Send('${printer.replace(/['\u2018-\u201B]/g, "''")}', [IO.File]::ReadAllBytes('${file.replace(/['\u2018-\u201B]/g, "''")}'), $${ask ? "true" : "false"})
[Console]::Out.Write($said)
if ($said.StartsWith('!')) { exit 1 }
`;

/* The script's answer: "!why" when the slip was not taken, else the job's
   number and the printer's answer, "12|12-12-12" ("12|" for none). */
function parseSent(out) {
  const text = String(out || "").trim();
  if (!text || text.startsWith("!")) return { error: text.slice(1) || "The printer did not take it." };
  const [job, hex = ""] = text.split("|");
  return { job: Number(job) || null, answer: hex ? Buffer.from(hex.split("-").map((h) => parseInt(h, 16))) : Buffer.alloc(0) };
}

/** Sends the slip; with `ask` the status question after it. Resolves
    { error } when Windows did not take it, else { job, answer }. */
function sendRaw(printer, bytes, ask = false) {
  const file = path.join(os.tmpdir(), `fidato-slip-${Date.now()}.bin`);
  fs.writeFileSync(file, ask ? Buffer.concat([bytes, ASK_STATUS]) : bytes);
  const script = Buffer.from(RAW_PS(printer, file, ask), "utf16le").toString("base64");
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", script],
      { windowsHide: true, timeout: 30000 }, (_error, out) => {
        fs.rm(file, { force: true }, () => {});
        resolve(parseSent(out));
      });
  });
}

/** A slip that did not print is taken out of Windows' queue, so that trying
    it again does not print it twice when the printer comes back. */
function cancelJob(printer, job) {
  if (!job) return Promise.resolve();
  const ps = `Get-PrintJob -PrinterName '${printer.replace(/['\u2018-\u201B]/g, "''")}' -ID ${Number(job)} -ErrorAction SilentlyContinue | Remove-PrintJob -ErrorAction SilentlyContinue`;
  return new Promise((resolve) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
    { windowsHide: true, timeout: 15000 }, () => resolve()));
}

module.exports = { DOTS_PER_MM, printMm, raster, sendRaw, cancelJob, readStatus, parseSent, ASK_STATUS };
