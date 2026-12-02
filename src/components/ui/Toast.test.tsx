import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { Toaster, toast, useToastStore, MAX_TOASTS } from "./Toast";

/* Pop-up messages (UXF-21, UXO-08, D27-400): an action such as Undo, an
   error that stays until it is closed, and at most three on screen. */

beforeEach(() => { useToastStore.setState({ toasts: [] }); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("pop-up messages", () => {
  it("carry one action that runs and closes the message", () => {
    const undo = vi.fn();
    render(<Toaster />);
    act(() => { toast.success("Roti is ready.", undefined, { action: { label: "Undo", onClick: undo } }); });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    act(() => { vi.advanceTimersByTime(200); });   /* it slides out first (lane M) */
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Roti is ready.")).toBeNull();
  });

  it("a repeat of the same message takes the newer action", () => {
    const first = vi.fn();
    const second = vi.fn();
    render(<Toaster />);
    act(() => { toast.success("Roti is ready.", undefined, { action: { label: "Undo", onClick: first } }); });
    act(() => { toast.success("Roti is ready.", undefined, { action: { label: "Undo", onClick: second } }); });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("an error stays until closed; a success goes by itself", () => {
    render(<Toaster />);
    act(() => { toast.error("Not moved", "The kitchen says why."); toast.success("Saved"); });
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText("Not moved")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    act(() => { vi.advanceTimersByTime(200); });   /* it slides out first (lane M) */
    expect(screen.queryByText("Not moved")).toBeNull();
  });

  it("keeps at most three on screen, letting the oldest go", () => {
    render(<Toaster />);
    act(() => { for (const n of [1, 2, 3, 4, 5]) toast.error(`Refused ${n}`); });
    expect(useToastStore.getState().toasts.map((t) => t.title))
      .toEqual(["Refused 3", "Refused 4", "Refused 5"]);
    expect(MAX_TOASTS).toBe(3);
  });
});
