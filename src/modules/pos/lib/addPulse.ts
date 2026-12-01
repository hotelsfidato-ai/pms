import { useEffect, useRef, type RefObject } from "react";
import type { Order } from "@/modules/pos/data/till";
import { oneLinePerDish } from "./oneLinePerDish";

/* ══════════════════════════════════════════════════════════════════
   A DISH WENT ON (MOT-05, the council's plan; built 2 December)

   On a phone the bill hides behind the running-total bar, so the only sign
   a tapped dish reached the bill was a count changing in small text, and
   waiters tapped again. When a bill line is new or its quantity rises, the
   bar and that line flash once: orange-50 to white and a 1.02 swell, 300ms,
   through the browser's own animation (no library). Reduced motion: the
   colour only. Nothing on the first read of an order, or on another one.
   ══════════════════════════════════════════════════════════════════ */

export function pulse(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement) || typeof el.animate !== "function") return;
  const tint = getComputedStyle(document.documentElement)
    .getPropertyValue("--color-brand-orange-50").trim() || "#fdf1eb";
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.animate(still
    ? [{ backgroundColor: tint }, { backgroundColor: "#fff" }]
    : [
      { backgroundColor: tint, transform: "scale(1)" },
      { transform: "scale(1.02)", offset: 0.4 },
      { backgroundColor: "#fff", transform: "scale(1)" },
    ], { duration: 300, easing: "ease-out" });
}

/** Pulses `bar` and each line in `bill` (marked `data-line`) that is new or
    grew since the last read of the same order. */
export function useAddPulse(
  order: Order | null, bar: RefObject<HTMLElement | null>, bill: RefObject<HTMLElement | null>,
) {
  const was = useRef<{ id: string | null; qty: Map<string, number> }>({ id: null, qty: new Map() });
  useEffect(() => {
    const before = was.current;
    const qty = new Map((order ? oneLinePerDish(order.lines) : [])
      .filter((l) => !l.voided).map((l) => [l.id, l.qty] as const));
    was.current = { id: order?.id ?? null, qty };
    if (!order || before.id !== order.id) return;
    const grew = [...qty].filter(([id, n]) => n > (before.qty.get(id) ?? 0)).map(([id]) => id);
    if (grew.length === 0) return;
    pulse(bar.current);
    for (const id of grew) pulse(bill.current?.querySelector(`[data-line="${id}"]`));
  }, [order, bar, bill]);
}
