// The slip as a picture for the receipt printer (1.3.0): see escpos.js.
const escpos = require("./escpos.js");

/* THE SLIP AS A PICTURE (1.3.0, escpos.js): the slip the page drew, alone in
   an off-screen window as wide as the printer prints (72 mm, or 48 on 58 mm
   paper), at the printer's 8 dots a millimetre, photographed whole. The slip
   is the one the page marks while it prints (data-fidato-slip: the bill's own
   "Print here"), else the KOT station's. None: null, and the caller prints
   the old way. */
async function slipPicture(BrowserWindow, SITE, sender, paperMm) {
  const slip = await sender.executeJavaScript(`(() => {
    const s = document.querySelector("[data-fidato-slip]") || document.querySelector("body > .kot-print");
    return s && { html: s.matches(".kot-print") ? s.outerHTML : '<div class="kot-print">' + s.outerHTML + "</div>",
      links: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href),
      styles: [...document.querySelectorAll("head style")].map((x) => x.textContent) };
  })()`);
  if (!slip) return null;
  const mm = escpos.printMm(paperMm);
  const dots = mm * escpos.DOTS_PER_MM;
  /* The slip fills the printing width: its own 80 mm (or 58) gives way. */
  const own = `html,body{margin:0;background:#fff}
    .kot-print{position:static!important;left:auto!important;width:${mm}mm}
    .kot-print [data-kot-width],.kot-print [style*="max-width"]{width:auto!important;max-width:none!important}`;
  const doc = `<!doctype html><html><head><meta charset="utf-8">
    ${slip.links.map((h) => `<link rel="stylesheet" href="${h.replace(/"/g, "&quot;")}">`).join("")}
    ${slip.styles.map((s) => `<style>${s}</style>`).join("")}<style>${own}</style></head>
    <body>${slip.html}</body></html>`;
  const off = new BrowserWindow({
    show: false, width: dots, height: 400, useContentSize: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    off.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    await off.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(doc)}`, { baseURLForDataURL: `${SITE}/` });
    const zoom = escpos.DOTS_PER_MM * 25.4 / 96;              // CSS px to printer dots
    off.webContents.setZoomFactor(zoom);
    const cssHeight = await off.webContents.executeJavaScript(
      "document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => r(document.documentElement.scrollHeight))))");
    /* ponytail: one picture; a slip past about 2 m would need it in parts. */
    const height = Math.min(16000, Math.ceil(cssHeight * zoom));
    off.setContentSize(dots, height);
    await new Promise((r) => setTimeout(r, 150));                // the new size painted
    let image = await off.webContents.capturePage({ x: 0, y: 0, width: dots, height });
    if (image.getSize().width !== dots) image = image.resize({ width: dots });
    return image;
  } finally {
    off.destroy();
  }
}

module.exports = { slipPicture };
