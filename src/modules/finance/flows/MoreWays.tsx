import { Plus, X } from "lucide-react";
import { moneyPrecise, parseAmount } from "@/lib/format";
import { Button, Field, fieldProps, Input, NativeSelect } from "@/components/ui";
import type { SettleInput } from "../data/postings";

/* ══════════════════════════════════════════════════════════════════
   ONE PAYMENT, SEVERAL WAYS (the owner, 2 December): ₹1,000 as Cash ₹500
   and UPI ₹500. The form's own Method and Amount are the first line; this
   draws the lines after it ("Method 2", "Amount 2"), "Another way of
   paying", and what the lines come to. The server takes them in one go,
   each its own payment (api postings.ts, takePayment).
   ══════════════════════════════════════════════════════════════════ */

/** One line as typed: a way of paying and its amount. */
export interface WayLine { method: string; amount: string }

const num = (s: string) => parseAmount(s) ?? 0;
const paise = (s: string) => Math.round(num(s) * 100);

/** What the lines come to, rupees to the paise. */
export const waysTotal = (all: WayLine[]) => all.reduce((n, l) => n + paise(l.amount), 0) / 100;

/** Why the lines cannot be taken as they are; null when they can. */
export function waysProblem(all: WayLine[]): string | null {
  if (all.some((l) => !(num(l.amount) > 0))) return "Each way of paying needs an amount above 0.";
  if (new Set(all.map((l) => l.method)).size !== all.length) return "Each way of paying once: put its amounts on one line.";
  return null;
}

/** "Cash ₹500.00, UPI ₹500.00". */
export const waysWords = (all: { method: string; amount: number | string }[]) =>
  all.map((l) => `${l.method} ${moneyPrecise(typeof l.amount === "number" ? l.amount : num(l.amount))}`).join(", ");

/** What the server is sent: one way as it always was; several as `lines`. */
export function waysPayload(all: WayLine[]): Pick<SettleInput, "method" | "amount" | "lines"> {
  return all.length === 1
    ? { method: all[0]!.method, amount: num(all[0]!.amount) }
    : { amount: waysTotal(all), lines: all.map((l) => ({ method: l.method, amount: num(l.amount) })) };
}

export function MoreWays({ ways, first, more, onChange, target, className, fieldClass }: {
  /** The hotel's ways of paying this form offers. */
  ways: string[];
  /** The form's own line. */
  first: WayLine;
  /** The lines after it. */
  more: WayLine[];
  onChange: (more: WayLine[]) => void;
  /** What the lines should come to; null when it is not known (no default). */
  target: number | null;
  className?: string;
  /** The form's own field size (the booking page's are taller). */
  fieldClass?: string;
}) {
  const all = [first, ...more];
  const total = waysTotal(all);
  const set = (i: number, patch: Partial<WayLine>) =>
    onChange(more.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const add = () => {
    const left = target === null ? 0 : Math.round((target - total) * 100) / 100;
    onChange([...more, {
      method: ways.find((w) => !all.some((l) => l.method === w)) ?? ways[0] ?? "",
      amount: left > 0 ? String(left) : "",
    }]);
  };
  const problem = more.length ? waysProblem(all) : null;

  return (
    <div className={className} data-more-ways>
      {more.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end mb-3">
          <Field label={`Method ${i + 2}`}>
            {(f) => (
              <NativeSelect {...fieldProps(f)} value={l.method} className={fieldClass}
                onChange={(e) => set(i, { method: e.target.value })}>
                {ways.map((w) => <option key={w} value={w}>{w}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field label={`Amount ${i + 2}`}>
            {(f) => (
              <Input {...fieldProps(f)} numeric inputMode="decimal" value={l.amount} placeholder="-" className={fieldClass}
                onChange={(e) => set(i, { amount: e.target.value })} />
            )}
          </Field>
          <Button variant="ghost" size="icon" aria-label={`Remove ${l.method || "this way"}`}
            onClick={() => onChange(more.filter((_, n) => n !== i))}>
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={add} disabled={all.length >= ways.length}>
        <Plus className="size-4" /> Another way of paying
      </Button>
      {more.length > 0 && (
        <p className="text-sm text-grey-700 tabular mt-2" data-ways-total>
          {problem ?? `${moneyPrecise(total)} in all: ${waysWords(all)}`}
        </p>
      )}
    </div>
  );
}
