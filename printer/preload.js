// What the PMS page may ask of the Fidato Printer app (see main.js):
//   print(heightMm, widthMm) - a slip on the receipt printer, 80 mm paper
//     (58 mm for a KOT whose design says so), this many mm long;
//   printPage() - this page on the A4 printer, on A4 (1.2.0): the desk's
//     bills, invoices and registration cards.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("fidatoPrinter", {
  print: (heightMm, widthMm) => ipcRenderer.invoke("fidato-print", { heightMm, widthMm }),
  printPage: () => ipcRenderer.invoke("fidato-print-page"),
});
