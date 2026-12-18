// =============================================================================
// Fidato Printer — the PMS's KOT station, with no window (the owner's D27-360)
// =============================================================================
// A printing computer runs the PMS's own restaurant screen in this app instead
// of a Chrome window. It sits in the tray, starts with Windows, keeps the page
// working while hidden, and prints each KOT and bill straight to the default
// printer: no window, no print screen. The page does everything else as it does
// in Chrome - which KOTs this computer prints (Restaurant setup, KOT section),
// the slips' look, the claims - so there is one way to print, not two.
//
// The page asks for a print through `window.fidatoPrinter.print(heightMm)`
// (preload.js); this answers once the printer has it.
//
// 1.2.0 (the owner, 2 December: "when the app is connected, it just needs to
// work - if I click Print in the app, it just prints"): a desk document (the
// registration card, a bill, an invoice) opens in a window of the app, not in
// the computer's browser, and its Print goes through
// `window.fidatoPrinter.printPage()` to the A4 printer, on A4, silently. Two
// printers in the tray: the receipt printer and the A4 printer.
//
// 1.3.0 (the owner's photos, 6 December: every slip printed the whole length of
// the driver's paper, the slip centred on it): a KOT or a restaurant bill goes
// to the receipt printer as ESC/POS - a picture of the slip at the printer's own
// dots, then a cut (escpos.js) - so it is exactly as long as it is.
//
// 1.4.0 (release 42, pan-old-soft P1: "the owner's main complaint"): after each
// slip the app asks the printer for its status (ESC/POS DLE EOT 1, 2, 4) and
// answers the page `confirmed: true` only when the printer says it is well.
// Paper out, cover open, offline, or no answer from a printer that has answered
// before: not printed, taken out of Windows' queue, and the PMS keeps the KOT
// waiting and tries it again. The Windows-driver way cannot ask: `confirmed:
// false`, which the PMS shows as "sent, not confirmed".
// =============================================================================
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, powerSaveBlocker, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const fs = require("node:fs");
const path = require("node:path");
const routing = require("./routing.js");
const escpos = require("./escpos.js");
const { slipPicture } = require("./picture.js");

const SITE = (process.env.FIDATO_SITE || "https://pms.fidatohotels.com").replace(/\/+$/, "");
/* A test on a computer with no receipt printer: each slip saved here as a PDF
   of exactly the page that would print, and a settings folder of its own. */
const PDF_DIR = process.env.FIDATO_PRINT_TO_PDF || null;
if (process.env.FIDATO_USER_DATA) app.setPath("userData", process.env.FIDATO_USER_DATA);
const ICON = path.join(__dirname, "icon.png");
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json");

let win = null;
let tray = null;
let quitting = false;
let printing = 0;   // slips with the printer right now: an update waits for them

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS(), "utf8")); } catch { return {}; }
}
function writeSettings(next) {
  try { fs.writeFileSync(SETTINGS(), JSON.stringify({ ...readSettings(), ...next })); } catch { /* not kept */ }
}

/* Only the PMS itself may ask this app to print, or be shown in it. */
const ours = (url) => routing.ours(SITE, url);

function show() {
  if (!win) return;
  win.show();
  win.focus();
}

function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1100, height: 760, show: false, title: "Fidato Printer", icon: ICON, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      /* Hidden in the tray, its timers and its live line must keep running. */
      backgroundThrottling: false,
    },
  });

  /* The restaurant screen it was last on (the KOT section or the Kitchen),
     else the sign-in. */
  const last = readSettings().page;
  win.loadURL(ours(last) ? last : `${SITE}/signin`);

  const remember = (url) => { if (ours(url) && /\/pos\/[^/]+\//.test(url)) writeSettings({ page: url }); };
  win.webContents.on("did-navigate", (_e, url) => remember(url));
  win.webContents.on("did-navigate-in-page", (_e, url) => remember(url));


  /* Closing the window hides it: the printing goes on. Quit is in the tray. */
  win.on("close", (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  if (!hidden) win.once("ready-to-show", show);
}

/* Every page in the app, the main window's and each document's: nowhere but
   the PMS; a link out opens in the computer's browser. A new window for a PMS
   page (a desk document's own tab) opens in the app, with the same bridge and
   locks, so its Print prints here (1.2.0). */
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-navigate", (e, url) => {
    if (ours(url)) return;
    e.preventDefault();
    /* Web addresses only: file:, ms-msdt: and the like are never handed to Windows. */
    if (routing.opens(SITE, url) === "browser") void shell.openExternal(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    const where = routing.opens(SITE, url);
    if (where === "browser") void shell.openExternal(url);
    if (where !== "app") return { action: "deny" };
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 1000, height: 900, icon: ICON, autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preload.js"),
          contextIsolation: true, sandbox: true, nodeIntegration: false,
        },
      },
    };
  });
});

/* A printer submenu: the installed printers, else Windows' default. */
function printerMenu(label, key, printers) {
  const chosen = readSettings()[key] || null;
  return {
    label, submenu: [
      { label: "Windows' default printer", type: "radio", checked: !chosen, click: () => writeSettings({ [key]: null }) },
      ...printers.map((p) => ({
        label: p.displayName || p.name, type: "radio", checked: chosen === p.name,
        click: () => writeSettings({ [key]: p.name }),
      })),
    ],
  };
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip(`Fidato Printer ${app.getVersion()} - prints the KOTs, bills and invoices`);
  /* Built each time it opens, so a printer plugged in since is listed. */
  const menu = async () => {
    const printers = win ? await win.webContents.getPrintersAsync() : [];
    return Menu.buildFromTemplate([
    { label: "Open Fidato Printer", click: show },
    { label: "Hide the window", click: () => win && win.hide() },
    { type: "separator" },
    /* Each picked here, else Windows' default printer. `printer` is the
       receipt printer's setting since 1.0.0, kept so an update keeps it. */
    printerMenu("Receipt printer (KOTs and restaurant bills)", "printer", printers),
    printerMenu("A4 printer (bills, invoices, registration cards)", "a4Printer", printers),
    /* 1.3.0 sends slips straight to the printer; this is the old way, for a
       receipt printer that does not understand ESC/POS. */
    {
      label: "Print slips through Windows (old way)", type: "checkbox",
      checked: Boolean(readSettings().throughWindows),
      click: (item) => writeSettings({ throughWindows: item.checked }),
    },
    { type: "separator" },
    {
      label: "Start with Windows", type: "checkbox",
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] }),
    },
    { type: "separator" },
    { label: "Quit (stops printing)", click: () => { quitting = true; app.quit(); } },
    ]);
  };
  const open = async () => tray.popUpContextMenu(await menu());
  tray.on("click", open);
  tray.on("right-click", open);
  tray.on("double-click", show);
}

/* A slip the printer did not take is said on the screen, not lost quietly:
   it can be printed again from Restaurant setup, KOT section, Reprint. */
function failed(reason, again = "Reprint it from Restaurant setup, KOT section.") {
  if (Notification.isSupported()) {
    new Notification({ title: "Fidato Printer: not printed", body: `${reason} ${again}`, icon: ICON }).show();
  }
}

/* The receipt printer's name: the one picked in the tray, else Windows'. */
async function receiptPrinter(sender) {
  const picked = readSettings().printer;
  if (picked) return picked;
  const found = (await sender.getPrintersAsync()).find((p) => p.isDefault);
  if (!found) throw new Error("This computer has no default printer. Pick the receipt printer in the tray.");
  return found.name;
}

async function printDirect(event, paperMm) {
  const image = await slipPicture(BrowserWindow, SITE, event.sender, paperMm);
  if (!image) return null;                                     // no slip found: the old way
  const { width, height } = image.getSize();
  const bytes = escpos.raster(image.toBitmap(), width, height);
  if (!bytes) return { ok: false, reason: "The slip came out blank.", confirmed: false };
  if (PDF_DIR) {
    const t = Date.now();
    fs.writeFileSync(path.join(PDF_DIR, `slip-${t}.png`), image.toPNG());
    fs.writeFileSync(path.join(PDF_DIR, `slip-${t}.bin`), bytes);
    return { ok: true, reason: null, confirmed: true };
  }
  const printer = await receiptPrinter(event.sender);
  const sent = await escpos.sendRaw(printer, bytes, true);
  if (sent.error) { failed(sent.error); return { ok: false, reason: sent.error, confirmed: false }; }
  return judge(printer, sent);
}

/* PRINTED, OR NOT (1.4.0): the printer's own answer after the slip. Wrong in
   any way - paper, cover, offline, an error - and the slip is taken out of
   Windows' queue and said not printed; the server keeps it and it is tried
   again. NO ANSWER is not printed only from a printer that has answered
   before: one that never has (a driver that hides it) would otherwise print
   the same KOT again and again. Its slips are "sent, not confirmed", which
   the PMS says on the screen. */
async function judge(printer, sent) {
  const status = escpos.readStatus(sent.answer);
  const answered = readSettings().answered || {};
  if (status.ok !== null && !answered[printer]) writeSettings({ answered: { ...answered, [printer]: true } });
  if (status.ok === true) return { ok: true, reason: null, confirmed: true };
  if (status.ok === null && !answered[printer]) return { ok: true, reason: null, confirmed: false };
  await escpos.cancelJob(printer, sent.job);
  failed(status.reason, "It prints again by itself once the printer is ready.");
  return { ok: false, reason: status.reason, confirmed: false };
}

/* THE PRINT: straight to the receipt printer as ESC/POS (1.3.0), unless
   "Print slips through Windows" is ticked in the tray - the way of 1.2.0,
   for a printer that does not speak ESC/POS. A KOT whose design says 58 mm
   paper prints 58 mm wide (D27-368); nothing else. */
async function printSlip(event, input) {
  if (!ours(event.senderFrame && event.senderFrame.url)) return { ok: false, reason: "Not the PMS." };
  const widthMm = Number(input && input.widthMm) === 58 ? 58 : 80;
  if (!readSettings().throughWindows) {
    try {
      const done = await printDirect(event, widthMm);
      if (done) return done;
    } catch (error) {
      const why = String((error && error.message) || error);
      failed(why);
      return { ok: false, reason: why, confirmed: false };
    }
  }
  const heightMm = Math.max(90, Math.min(3000, Math.round(Number(input && input.heightMm) || 90)));
  if (PDF_DIR) {
    return event.sender.printToPDF({
      printBackground: true, margins: { marginType: "none" }, pageSize: { width: widthMm / 25.4, height: heightMm / 25.4 },
    }).then((pdf) => {
      fs.writeFileSync(path.join(PDF_DIR, `slip-${Date.now()}.pdf`), pdf);
      return { ok: true, reason: null, confirmed: false };
    }, (error) => ({ ok: false, reason: String(error), confirmed: false }));
  }
  return new Promise((resolve) => {
    event.sender.print({
      silent: true, printBackground: true, margins: { marginType: "none" },
      deviceName: readSettings().printer || undefined,
      pageSize: { width: widthMm * 1000, height: heightMm * 1000 },
    }, (ok, reason) => {
      const why = ok ? null : String(reason || "The printer did not take it.");
      if (why) failed(why);
      /* Through Windows' driver the app cannot ask the printer: sent, not confirmed. */
      resolve({ ok, reason: why, confirmed: false });
    });
  });
}
ipcMain.handle("fidato-print", async (event, input) => {
  printing += 1;
  try { return await printSlip(event, input); } finally { printing -= 1; }
});

/* THE A4 PRINT (1.2.0): a desk document - the registration card, a bill, an
   invoice - silently to the A4 printer, on A4, as the page draws it for paper
   (its own @page margins, its colours). */
function printA4(event) {
  if (!ours(event.senderFrame && event.senderFrame.url)) return { ok: false, reason: "Not the PMS." };
  if (PDF_DIR) {
    return event.sender.printToPDF({ printBackground: true, pageSize: "A4", preferCSSPageSize: true }).then((pdf) => {
      fs.writeFileSync(path.join(PDF_DIR, `a4-${Date.now()}.pdf`), pdf);
      return { ok: true, reason: null };
    }, (error) => ({ ok: false, reason: String(error) }));
  }
  return new Promise((resolve) => {
    event.sender.print({
      silent: true, printBackground: true, pageSize: "A4",
      deviceName: readSettings().a4Printer || undefined,
    }, (ok, reason) => {
      const why = ok ? null : String(reason || "The printer did not take it.");
      if (why) failed(why, "Press Print on the document again.");
      resolve({ ok, reason: why });
    });
  });
}
ipcMain.handle("fidato-print-page", async (event) => {
  printing += 1;
  try { return await printA4(event); } finally { printing -= 1; }
});

/* THE UPDATE (the owner's D27-365, D27-366): at start and once a day it asks
   our server (package.json, build.publish: api.fidatohotels.com/downloads/
   latest.yml); a newer version downloads and installs straight away, silently,
   and the app starts again in a few seconds. The KOTs sent meanwhile wait on
   the server: the page asks for every unprinted KOT of the day when it is back.
   Never in the middle of a slip. The server unreachable, it asks again the
   next day; printing goes on. Not when run from the source (npm start). */
autoUpdater.on("update-downloaded", function install() {
  if (printing > 0) return void setTimeout(install, 1000);
  autoUpdater.quitAndInstall(true, true);   // silent, then started again with --updated
});
const checkForUpdate = () => autoUpdater.checkForUpdates().then((r) => r && r.downloadPromise).catch(() => {});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", show);
  app.whenReady().then(() => {
    /* The first time: start with Windows, and show the window to sign in. */
    const first = !readSettings().started;
    if (first) {
      app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });
      writeSettings({ started: new Date().toISOString() });
    }
    createTray();
    /* Started by Windows (--hidden) or after an update (--updated): no window. */
    createWindow(!first && (process.argv.includes("--hidden") || process.argv.includes("--updated")));
    /* The computer does not go to sleep while it prints (the screen may). */
    powerSaveBlocker.start("prevent-app-suspension");
    if (app.isPackaged) {
      void checkForUpdate();
      setInterval(checkForUpdate, 24 * 60 * 60 * 1000);
    }
  });
  /* No window is not "quit": it lives in the tray. */
  app.on("window-all-closed", () => {});
  app.on("before-quit", () => { quitting = true; });
}
