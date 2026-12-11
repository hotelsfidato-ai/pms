import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { BottomSheet } from "./BottomSheet";

/* The bottom sheet (lane RD): a dialog with its title, its content, and
   three ways out - the X, Esc and nothing when closed. */

afterEach(cleanup);

describe("BottomSheet", () => {
  it("shows its title and content as a dialog, and closes on the X and on Esc", () => {
    const change = vi.fn();
    render(<BottomSheet open onOpenChange={change} title="Superior, Sat 12 Dec"><p>Now ₹4,099</p></BottomSheet>);
    const sheet = screen.getByRole("dialog", { name: "Superior, Sat 12 Dec" });
    expect(sheet.textContent).toContain("Now ₹4,099");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(change).toHaveBeenLastCalledWith(false);
    change.mockClear();
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(change).toHaveBeenLastCalledWith(false);
  });

  it("draws nothing while closed", () => {
    render(<BottomSheet open={false} onOpenChange={() => undefined} title="Hidden"><p>x</p></BottomSheet>);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
