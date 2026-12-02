import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useNewCount, chimeOn } from "./chime";
import { useTitleCount } from "./documentTitle";
import { ChimeSwitch } from "@/components/app/ChimeSwitch";

/* The chime and the tab's count (PAT-18, UXO-20, PAT-19, D27-400). */

let played = 0;
class FakeAudio {
  currentTime = 0;
  destination = {};
  resume() { return Promise.resolve(); }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d: unknown) => d };
  }
  createOscillator() {
    return {
      type: "", frequency: { setValueAtTime() {} },
      connect: (g: unknown) => g, start: () => { played += 1; }, stop() {},
    };
  }
}

beforeEach(() => {
  played = 0;
  vi.stubGlobal("AudioContext", FakeAudio);
  try { localStorage.clear(); } catch { /* none */ }
  document.title = "Kitchen · 5 Elements";
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the chime", () => {
  it("sounds when the count goes up - not on the first read, nor when it goes down", () => {
    const { rerender } = renderHook(({ n }: { n: number | undefined }) => useNewCount("t", n),
      { initialProps: { n: undefined as number | undefined } });
    rerender({ n: 2 });
    expect(played, "the first read is not news").toBe(0);
    rerender({ n: 3 });
    expect(played).toBe(1);
    rerender({ n: 1 });
    expect(played).toBe(1);
  });

  it("is silent when switched off on this device, and the switch says so", () => {
    render(<ChimeSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "Chime on" }));
    expect(chimeOn()).toBe(false);
    expect(screen.getByRole("button", { name: "Chime off" })).toBeTruthy();
    const { rerender } = renderHook(({ n }: { n: number }) => useNewCount("t", n), { initialProps: { n: 1 } });
    rerender({ n: 5 });
    expect(played).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Chime off" }));
    expect(played, "turning it on plays it once").toBe(1);
  });
});

describe("the count in the tab's title", () => {
  it("adds up what is waiting, and goes when it is gone", () => {
    const a = renderHook(({ n }: { n: number }) => useTitleCount("orders", n), { initialProps: { n: 2 } });
    const b = renderHook(() => useTitleCount("bell", 1));
    expect(document.title).toBe("(3) Kitchen · 5 Elements");
    a.rerender({ n: 0 });
    expect(document.title).toBe("(1) Kitchen · 5 Elements");
    b.unmount();
    expect(document.title).toBe("Kitchen · 5 Elements");
  });
});
