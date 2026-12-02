import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Order, OrderLine } from "@/modules/pos/data/till";
import { useAddPulse } from "@/modules/pos/lib/addPulse";

/* MOT-05 (2 December): a dish going on flashes the bar and its line once;
   the first read of an order, another order, or a strike flash nothing. */

const line = (id: string, qty: number, voided = false) =>
  ({ id, name: id, qty, unitPrice: 100, taxRate: 5, voided, parentLineId: null }) as unknown as OrderLine;
const order = (id: string, lines: OrderLine[]) => ({ id, lines }) as unknown as Order;

function setup() {
  const animate = vi.fn();
  const bar = document.createElement("button");
  const bill = document.createElement("ul");
  bar.animate = animate;
  const li = (id: string) => {
    const el = document.createElement("li");
    el.dataset.line = id;
    el.animate = animate;
    bill.append(el);
  };
  li("a"); li("b");
  const hook = renderHook(({ o }: { o: Order | null }) => useAddPulse(o, { current: bar }, { current: bill }),
    { initialProps: { o: order("o1", [line("a", 1)]) as Order | null } });
  return { animate, hook };
}

describe("a dish going on", () => {
  it("flashes the bar and the new line, never on the first read", () => {
    const { animate, hook } = setup();
    expect(animate).not.toHaveBeenCalled();
    hook.rerender({ o: order("o1", [line("a", 1), line("b", 1)]) });
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it("flashes when a quantity rises, not when a line is struck or another order opens", () => {
    const { animate, hook } = setup();
    hook.rerender({ o: order("o1", [line("a", 2)]) });
    expect(animate).toHaveBeenCalledTimes(2);
    hook.rerender({ o: order("o1", [line("a", 2, true)]) });
    hook.rerender({ o: order("o2", [line("a", 5)]) });
    expect(animate).toHaveBeenCalledTimes(2);
  });
});
