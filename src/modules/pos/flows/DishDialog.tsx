import { useState, useMemo } from "react";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { unitPriceOf, typesOf } from "@/modules/pos/lib/pricing";
import {
  Button, Dialog, DialogContent, Input,
} from "@/components/ui";
import type { MenuItem } from "@/modules/pos/data/till";

/* ══════════════════════════════════════════════════════════════════
   THE DISH DIALOG

   Bhaaji Pau is Oil ₹300 or Butter ₹400, with sides at ₹25 each. This
   is where a biller says which, and it opens ONLY for a dish that has
   something to ask — a plain item goes straight onto the bill, because
   a dialog that always appears is a tap a waiter pays for on every
   single item.

   BUILT FOR A THUMB. 64px targets like the rest of the terminal, and
   the price moves as choices are made so nobody has to hold the
   arithmetic in their head while a table waits.

   THE VARIATION IS NOT OPTIONAL when one exists. The database refuses
   a line without it — an item that gained variations has a `price`
   column nobody has looked at since, and charging it puts a number on
   the bill that is on no menu. So Add stays disabled until one is
   chosen, and the reason is written where it is read. Since D27-192 a
   dish may have several types - Size, then a Crust - and Add waits for
   one of EACH; the first carries the price, the others add to it.
   ══════════════════════════════════════════════════════════════════ */

export function DishDialog({
  item, open, onOpenChange, onAdd, busy, guest = false, bar = false,
}: {
  item: MenuItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (
    itemId: string, qty: number, note: string,
    variationId?: string, addonIds?: string[], moreChoiceIds?: string[],
  ) => void;
  busy?: boolean;
  /** The guest's own page (D27-224): no note per dish - the guest's one
      note is for the whole order (the door's rule: the only typing is a note). */
  guest?: boolean;
  /** A drink from the Bar side (D27-267): bar notes, not the kitchen's. */
  bar?: boolean;
}) {
  /* One choice per type: type number → the choice's id. */
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");

  /* Reopened for a different dish, so nothing carries over. A side left
     selected from the last dish is a charge nobody asked for. */
  const key = item?.id ?? "";
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setPicked({});
    setChosen(new Set());
    setQty(1);
    setNote("");
    setSearch("");
  }

  /* The formula lives in `pricing.ts` because the ORDER PAD needs the
     same number, and this dialog having its own copy is how the two
     start disagreeing. Same reason the server's copy is pinned by a
     test. */
  const types = useMemo(() => (item ? typesOf(item) : []), [item]);
  const variationId = types[0] ? picked[types[0].typeNo] ?? null : null;
  const moreChoiceIds = types.slice(1).flatMap((t) => picked[t.typeNo] ?? []);
  const unitPrice = item ? unitPriceOf(item, variationId, chosen, moreChoiceIds) : 0;

  if (!item) return null;

  const needsVariation = types.length > 0;
  /* How many a guest may choose from each group (D21-41). The server
     refuses the same, so this only saves the waiter the round trip. */
  const countIn = (g: MenuItem["addonGroups"][number]) =>
    g.addons.filter((a) => chosen.has(a.id)).length;
  const short = item.addonGroups.find((g) => countIn(g) < g.minSelect);
  const ready = types.every((t) => picked[t.typeNo]) && !short;

  const toggle = (id: string, group: MenuItem["addonGroups"][number]) => {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); return next; }
      /* A group with maxSelect 1 is a choice, not a list — taking a
         second one replaces the first rather than being refused, which
         is what a person expects from a row of buttons. */
      if (group.maxSelect === 1) {
        for (const a of group.addons) next.delete(a.id);
      } else if (group.maxSelect !== null
                 && group.addons.filter((a) => next.has(a.id)).length >= group.maxSelect) {
        return prev;                         // full: the tap does nothing
      }
      next.add(id);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={item.name}
        description={
          needsVariation
            ? (types.length > 1 ? "Choose one of each, and any sides." : "Choose one, and any sides.")
            : "Add sides, or a note for the kitchen."
        }
        footer={
          <div className="flex items-center gap-3 w-full">
            <span className="tabular text-md font-semibold text-ink-900">
              {money(unitPrice * qty)}
            </span>
            <div className="flex-1" />
            <Button variant="secondary" size="lg"
              onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary"
              size="lg"
              loading={busy}
              disabled={!ready}
              onClick={() => onAdd(
                item.id, qty, note,
                variationId ?? undefined,
                chosen.size ? [...chosen] : undefined,
                moreChoiceIds.length ? moreChoiceIds : undefined,
              )}
            >
              Add
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {types.map((t, i) => (
            <section key={t.typeNo}>
              <h4 className="text-2xs font-semibold uppercase tracking-wide text-grey-500 mb-3">
                {t.heading}
              </h4>
              <div className="flex gap-2 flex-wrap">
                {t.choices.map((v) => {
                  const on = picked[t.typeNo] === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPicked((p) => ({ ...p, [t.typeNo]: v.id }))}
                      className={cn(
                        "press-tile min-w-24 min-h-16 px-4 rounded-lg border text-left cursor-pointer",
                        on
                          ? "border-brand-orange bg-brand-orange-50"
                          : "border-grey-300 bg-white hover:border-grey-400 hover:bg-grey-50",
                      )}
                    >
                      <span className={cn(
                        "block text-base font-medium",
                        on ? "text-brand-orange-700" : "text-ink-900",
                      )}>
                        {v.label}
                      </span>
                      {/* The first type is the dish's price; a later one
                          adds to it (D27-192). ₹0 was ticked Free. */}
                      <span className="block tabular text-sm text-grey-600">
                        {v.price === 0 ? "Free" : `${i > 0 ? "+" : ""}${money(v.price)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
              {i === 0 && variationId === null && (
                <p className="text-sm text-grey-600 mt-2">
                  This dish is sold by variation - it has no price of its own.
                </p>
              )}
            </section>
          ))}

          {item.addonGroups.length > 0 && (
            <section>
              {/* One search across every group, as the screenshot has it.
                  A biller looking for onions does not know which group
                  they are filed under. */}
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sides"
                className="mb-3"
              />
              {item.addonGroups.map((g) => {
                const shown = g.addons.filter((a) =>
                  a.label.toLowerCase().includes(search.trim().toLowerCase()));
                if (!shown.length) return null;
                return (
                  <div key={g.id} className="mb-4 last:mb-0">
                    <h4 className="text-2xs font-semibold uppercase tracking-wide text-grey-500 mb-3">
                      {g.label}
                      <span className={cn("ml-1 normal-case tracking-normal",
                        countIn(g) < g.minSelect ? "text-brand-red-700" : "text-grey-500")}>
                        {chooseRule(g.minSelect, g.maxSelect)}
                      </span>
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      {shown.map((a) => {
                        const off = a.offUntil
                          && Date.parse(a.offUntil) > Date.now();
                        /* The group has all it allows: the rest wait
                           until one is taken back. */
                        const full = !chosen.has(a.id) && g.maxSelect !== null
                          && g.maxSelect > 1 && countIn(g) >= g.maxSelect;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            disabled={Boolean(off) || full}
                            onClick={() => toggle(a.id, g)}
                            className={cn(
                              "min-h-16 px-3.5 rounded-lg border text-left",
                              full && "opacity-50",
                              off
                                ? "border-grey-200 bg-grey-50 cursor-not-allowed"
                                : "cursor-pointer press-tile",
                              !off && chosen.has(a.id)
                                ? "border-success bg-success-50"
                                : !off && "border-grey-300 bg-white hover:border-grey-400 hover:bg-grey-50",
                            )}
                          >
                            <span className={cn(
                              "block text-base",
                              off ? "text-grey-500 line-through" : "text-ink-900",
                            )}>
                              {a.label}
                            </span>
                            <span className="block tabular text-sm text-grey-600">
                              {off ? "off today" : a.price === 0 ? "Free" : money(a.price)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {!guest && (<section>
            <h4 className="text-2xs font-semibold uppercase tracking-wide text-grey-500 mb-3">
              {bar ? "Note for the bar" : "Note for the kitchen"}
            </h4>
            {/* The list first, because it is what gets used, and because a
                picked note prints the same way every time. Free text
                stays underneath for the thing nobody anticipated. */}
            <div className="flex gap-2 flex-wrap mb-2">
              {(bar ? BAR_NOTES : PRESET_NOTES).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNote(note === n ? "" : n)}
                  className={cn(
                    "press min-h-11 px-3.5 rounded-full border text-base font-medium cursor-pointer",
                    note === n
                      ? "border-brand-orange bg-brand-orange-50 text-brand-orange-700"
                      : "border-grey-300 bg-white text-grey-700 hover:border-grey-400 hover:bg-grey-50",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything else"
            />
          </section>)}

          <section className="flex items-center gap-3">
            <h4 className="text-2xs font-semibold uppercase tracking-wide text-grey-500">
              Quantity
            </h4>
            <div className="flex items-center gap-2 ml-auto">
              {/* Named for a screen reader (UXO-34): "−" alone is read as
                  "minus" or nothing. */}
              <Button variant="secondary" size="lg" aria-label="One fewer"
                onClick={() => setQty((q) => Math.max(1, q - 1))}>
                −
              </Button>
              <span className="tabular text-md font-semibold text-ink-900 w-10 text-center">
                {qty}
              </span>
              <Button variant="secondary" size="lg" aria-label="One more"
                onClick={() => setQty((q) => q + 1)}>
                +
              </Button>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "choose 1", "choose up to 2", "choose 1 to 3" - the group's rule as a
    waiter reads it. Nothing when any number, including none, will do. */
export function chooseRule(min: number, max: number | null): string {
  if (max === null) return min > 0 ? `choose at least ${min}` : "";
  if (min === max) return `choose ${min}`;
  return min > 0 ? `choose ${min} to ${max}` : `choose up to ${max}`;
}

/* The list from the screenshots. A picked note prints identically every
   time, which is what makes it readable on a docket at the pass — free
   text arrives as "less spicey", "LESS SPICY" and "little less spice". */
const PRESET_NOTES = [
  "Crispy", "Extra Garlic", "Less Butter",
  "Less Garlic", "Less Spicy", "Less Sugar",
];

/* D27-267: a drink gets the bar's words - "Crispy" means nothing on a brandy. */
const BAR_NOTES = ["Neat", "On the rocks", "With soda", "With water"];
