import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ScreenError } from "./ScreenError";

/* PAT-02: a screen that throws while drawing shows what went wrong and a
   way back; the next screen opened draws normally. */

afterEach(cleanup);

function Boom(): never { throw new Error("bill row had no amount"); }

describe("a screen that crashes", () => {
  it("says what went wrong and offers a reload, instead of a white page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ScreenError path="/a"><Boom /></ScreenError>);
    expect(screen.getByText("Something went wrong on this screen")).toBeTruthy();
    expect(screen.getByText(/bill row had no amount/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
  });

  it("clears when another screen is opened", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<ScreenError path="/a"><Boom /></ScreenError>);
    rerender(<ScreenError path="/b"><p>the next screen</p></ScreenError>);
    expect(screen.getByText("the next screen")).toBeTruthy();
  });
});
