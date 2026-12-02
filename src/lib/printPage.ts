import { toast } from "@/components/ui";

/* THE FIDATO PRINTER APP (the owner's D27-360): on a printing computer the
   PMS runs inside a small app that prints straight to the printer - no
   window, no print screen. It hands the page `window.fidatoPrinter`:
     print       a restaurant slip on the receipt printer (pos/lib/printRoll.ts);
     printPage   this page on the A4 printer, on A4 (app 1.2.0, the owner,
                 2 December: "if I click Print in the app, it just prints").
   Anywhere else the browser's own print is used, as before. */
declare global {
  interface Window {
    fidatoPrinter?: {
      print: (heightMm: number, widthMm?: number) => Promise<{ ok: boolean; reason: string | null }>;
      /** Absent in the app before 1.2.0. */
      printPage?: () => Promise<{ ok: boolean; reason: string | null }>;
    };
  }
}

/** A desk document's Print: through the app's A4 printer when the page runs
    in it, else the browser's print screen. */
export async function printPage(): Promise<void> {
  const app = window.fidatoPrinter?.printPage;
  if (!app) {
    window.print();
    return;
  }
  toast.info("Printing…");
  const done = await app().catch((e: unknown) => ({ ok: false, reason: String(e) }));
  if (done.ok) toast.success("Printed");
  else toast.error("Not printed", done.reason ?? "The printer did not take it.");
}
