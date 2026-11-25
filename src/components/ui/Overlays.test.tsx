import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { Dialog, DialogContent } from "./Overlays";

/* PAT-03 (D27-400): a click beside a dialog leaves it open; Esc and the
   X still close it. */

afterEach(cleanup);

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
