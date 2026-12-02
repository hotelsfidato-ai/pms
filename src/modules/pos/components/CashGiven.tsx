import { useState } from "react";
import { cn } from "@/lib/cn";
import { moneyPrecise } from "@/lib/format";

/* ══════════════════════════════════════════════════════════════════
   THE AMOUNT ON THE PAY BUTTON, AND THE CHANGE (UXO-03, 25 November)

   Cash, Card and UPI settled on one tap with no figure on them, and only
   Part - pay two ways had a Cash given box. Each button now says what it
   takes, and one Cash given box under them works out the change - the
   Till's Part-pay row, for the Till and the Terminal alike.

   Cash is whole rupees (NA-2): the server rounds a bill paid wholly in
   cash to the rupee at the settle, so its button says the rounded figure.
   Card and UPI stay to the paisa. A tip typed with it is in the same
   notes, so it comes off the change too.
   ══════════════════════════════════════════════════════════════════ */

/** What a pay button takes: cash to the rupee, as the server settles it -
    and card and UPI too at a hotel on automatic round-off (192), which the
    order says (`autoRoundOff`). */
export function toPay(method: string, payable: number, autoRound = false): number {
  return method === "cash" || autoRound ? Math.round(payable) : payable;
}

/** Cash given less the cash bill and any tip; null until a figure is typed. */
export function changeDue(given: string, payable: number, tip: string): number | null {
  const g = given.trim() === "" ? NaN : Number(given);
  if (!Number.isFinite(g)) return null;
  return Math.round((g - toPay("cash", payable) - (Number(tip) || 0)) * 100) / 100;
}

export function CashGiven({ id, payable, tip, disabled, className }: {
  id: string; payable: number; tip: string; disabled?: boolean;
  /** The box, in the screen's own field look. */
  className?: string;
}) {
  const [given, setGiven] = useState("");
  const change = changeDue(given, payable, tip);
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm text-grey-600 shrink-0">Cash given</label>
      <input id={id} value={given} inputMode="decimal" disabled={disabled}
        onChange={(e) => setGiven(e.target.value)} placeholder="₹"
        className={cn(className, "w-28 tabular pointer-coarse:text-[16px] disabled:bg-grey-50")} />
      {change !== null && (
        <span className="ml-auto text-base font-semibold tabular text-ink-900" data-change>
          {change >= 0 ? `Change due ${moneyPrecise(change)}` : `Still to take ${moneyPrecise(-change)}`}
        </span>
      )}
    </div>
  );
}
