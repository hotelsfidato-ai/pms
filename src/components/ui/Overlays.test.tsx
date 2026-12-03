import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { Dialog, DialogContent, Tooltip, TooltipProvider } from "./Overlays";

/* PAT-03 (D27-400): a click beside a dialog leaves it open; Esc and the
   X still close it. */

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <p>the page behind</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Check in">typed ID</DialogContent>
      </Dialog>
    </>
  );
}

const pause = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("the shared dialog", () => {
  it("stays open when the page beside it is clicked", async () => {
    render(<Harness />);
    await pause();
    /* Radix dismisses on the click that follows the press. */
    const behind = screen.getByText("the page behind");
    fireEvent.pointerDown(behind);
    fireEvent.click(behind);
    await pause();
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("closes with Esc", async () => {
    render(<Harness />);
    await pause();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await pause();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes with the X", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await pause();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

/* MOT-01: the dialog's -translate-x-1/2 is Tailwind 4's `translate`
   property, which ADDS to `transform`. The pop animation scales only, or
   every dialog opens half its size off centre and jumps. */
describe("the dialog's pop animation", () => {
  it("does not move the dialog, only scales it", () => {
    const theme = readFileSync("src/styles/theme.css", "utf8");
    for (const name of ["fidato-pop-in", "fidato-pop-out"]) {
      const at = theme.indexOf(`@keyframes ${name}`);
      expect(at).toBeGreaterThan(-1);
      const block = theme.slice(at, theme.indexOf("@keyframes", at + 1));
      expect(block).not.toContain("translate");
    }
  });
});

/* UXF-20: a finger opens a tooltip; the press's own click does not shut it. */
describe("a tooltip under a finger", () => {
  it("opens on a tap and stays open through the tap's click", () => {
    /* Radix's popper measures itself; jsdom has no ResizeObserver. */
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    render(
      <TooltipProvider>
        <Tooltip content="Room 204 is dirty."><button type="button" aria-disabled>204</button></Tooltip>
      </TooltipProvider>,
    );
    const room = screen.getByRole("button", { name: "204" });
    fireEvent.pointerDown(room, { pointerType: "touch" });
    fireEvent.pointerUp(room, { pointerType: "touch" });
    fireEvent.click(room);
    expect(screen.getAllByText("Room 204 is dirty.").length).toBeGreaterThan(0);
  });

  it("does not open on a mouse press", () => {
    render(
      <TooltipProvider>
        <Tooltip content="Room 204 is dirty."><button type="button">204</button></Tooltip>
      </TooltipProvider>,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "204" }), { pointerType: "mouse" });
    expect(screen.queryByText("Room 204 is dirty.")).toBeNull();
  });
});

/* MOT-02: a menu grows from the button that opened it, not from mid-air. */
describe("the menu animation", () => {
  it("grows from the trigger Radix names", () => {
    const theme = readFileSync("src/styles/theme.css", "utf8");
    expect(theme).toMatch(/\.motion-menu\s*\{\s*transform-origin:\s*var\(--radix-popper-transform-origin\)/);
  });
});

/* VIS-02: "tnum" in font-feature-settings replaced body's character
   variants, so a 4 in a money cell was not the 4 in the sentence. */
describe("tabular figures", () => {
  it("keep body's character variants", () => {
    const theme = readFileSync("src/styles/theme.css", "utf8");
    const at = theme.indexOf(".tabular,");
    const block = theme.slice(at, theme.indexOf("}", at));
    expect(block).toContain("tabular-nums");
    expect(block).not.toContain("font-feature-settings");
  });
});

/* R32, phone fit (the owner, 2 December: "the mobile version is not
   translating"). The kit does it once, so every screen inherits it. */
describe("on a phone", () => {
  it("a dialog is a sheet from the foot below 768px", async () => {
    render(<Harness />);
    await pause();
    const cls = screen.getByRole("dialog").className;
    for (const c of ["max-md:bottom-0", "max-md:top-auto", "max-md:w-full", "max-md:translate-y-0", "max-md:rounded-b-none"]) {
      expect(cls).toContain(c);
    }
  });

  it("the sheet rises from the foot, only there", () => {
    const theme = readFileSync("src/styles/theme.css", "utf8");
    expect(theme).toMatch(/@media \(width < 48rem\)\s*\{\s*\.motion-pop\[data-state="open"\]\s*\{\s*animation: fidato-sheet-in/);
    expect(theme).toContain("@keyframes fidato-sheet-in");
  });

  it("a message sits above the bar at the foot", () => {
    const toast = readFileSync("src/components/ui/Toast.tsx", "utf8");
    expect(toast).toContain("max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]");
  });

  it("a tick box and a switch take a 44px tap", () => {
    const misc = readFileSync("src/components/ui/Misc.tsx", "utf8");
    expect(misc).toContain("pointer-coarse:before:-inset-3.5");
    expect(misc).toContain("pointer-coarse:before:-inset-y-3");
  });

  it("a card's actions go under its heading instead of off the card", async () => {
    const { CardHeader } = await import("./Card");
    const { container } = render(<CardHeader title="Treatments" actions={<button type="button">Add</button>} />);
    const header = container.firstElementChild!;
    expect(header.className).toContain("max-md:flex-wrap");
    expect(header.lastElementChild!.className).toContain("max-md:flex-wrap");
  });
});
