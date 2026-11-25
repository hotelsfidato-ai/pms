import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, Link, useLocation } from "react-router";
import { LeaveGuard } from "./LeaveGuard";

/* PAT-15 (D27-400): a half-typed booking asks before a link takes the
   desk to another screen, and before the tab closes. */

afterEach(cleanup);

function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }

function show(when: boolean) {
  render(
    <MemoryRouter initialEntries={["/h/5EL/book"]}>
      <Link to="/h/5EL/rooms">Rooms</Link>
      <Routes><Route path="*" element={<><LeaveGuard when={when} /><Where /></>} /></Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const pause = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe("leaving a half-typed booking", () => {
  it("asks first; Stay keeps the screen, Leave goes where the link said", async () => {
    show(true);
    fireEvent.click(screen.getByText("Rooms"));
    expect(where()).toBe("/h/5EL/book");
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    await pause();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(where()).toBe("/h/5EL/book");

    fireEvent.click(screen.getByText("Rooms"));
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    await pause();
    expect(where()).toBe("/h/5EL/rooms");
  });

  it("asks the browser's own question before the tab closes", () => {
    show(true);
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it("asks nothing when nothing is typed", () => {
    show(false);
    fireEvent.click(screen.getByText("Rooms"));
    expect(where()).toBe("/h/5EL/rooms");
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });
});
