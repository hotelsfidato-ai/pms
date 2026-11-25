import { useEffect } from "react";
import { useDocumentIdentity } from "@/lib/documentIdentity";

/* ══════════════════════════════════════════════════════════════════
   THE BROWSER TAB SAYS WHERE YOU ARE

   Nothing in the app ever set `document.title`, so every tab read
   "Fidato PMS". A front desk runs four tabs at once — Rooms, a bill, a
   report, the till — and they were indistinguishable in the tab strip,
   in the taskbar, and to a screen reader announcing the page.

   The tab now carries the page and the property: "Rooms · 5 Elements
   Akkalkot". The title is the page's own heading, so the menu entry, the
   heading and the tab say the same words (the clarity plan's rule 5).
   ══════════════════════════════════════════════════════════════════ */

/* A COUNT IN FRONT, for a tab in the background (PAT-18, UXO-20, PAT-19,
   D27-400): "(3) Kitchen · 5 Elements Akkalkot" - room-service orders
   waiting, dishes nobody has started, unread notifications, added up. */
const counts = new Map<string, number>();
let base = "";

function paint() {
  const name = base || document.title.replace(/^\(\d+\) /, "");
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  document.title = total > 0 ? `(${total}) ${name}` : name;
}

export function useDocumentTitle(title: string | null | undefined) {
  const { property } = useDocumentIdentity();

  useEffect(() => {
    if (!title) return;
    base = `${title} · ${property ?? "Fidato"}`;
    paint();
  }, [title, property]);
}

/** Puts `count` in the tab's title while the caller is on screen. */
export function useTitleCount(source: string, count: number) {
  useEffect(() => {
    counts.set(source, count);
    paint();
    return () => { counts.delete(source); paint(); };
  }, [source, count]);
}
