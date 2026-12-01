import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import {
  MemoryRouter, Routes, Route, Link, useLocation, useNavigate, createMemoryRouter, RouterProvider,
} from "react-router";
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

/* Wave 2 (D27-400): in the app's data router the Back button and a screen
   opened from Ctrl K (a navigate) ask too. */
function Booking({ when }: { when: boolean }) {
  const navigate = useNavigate();
  return (
    <>
      <LeaveGuard when={when} />
      <Where />
      <button type="button" onClick={() => navigate("/h/5EL/rooms")}>Ctrl K to Rooms</button>
    </>
  );
}

function showInDataRouter(when: boolean) {
  const router = createMemoryRouter(
    [{ path: "*", element: <Booking when={when} /> }],
    { initialEntries: ["/h/5EL/stay", "/h/5EL/book"], initialIndex: 1 },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("leaving a half-typed booking, in the app's data router", () => {
  it("asks before the browser's Back button; Stay keeps the screen", async () => {
    const router = showInDataRouter(true);
    await act(async () => { await router.navigate(-1); });
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    expect(where()).toBe("/h/5EL/book");
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    await pause();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(where()).toBe("/h/5EL/book");
  });

  it("asks before a screen opened from Ctrl K; Leave goes there", async () => {
    showInDataRouter(true);
    fireEvent.click(screen.getByRole("button", { name: "Ctrl K to Rooms" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    expect(where()).toBe("/h/5EL/book");
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await pause();
    expect(where()).toBe("/h/5EL/rooms");
  });

  it("asks nothing when nothing is typed", async () => {
    showInDataRouter(false);
    fireEvent.click(screen.getByRole("button", { name: "Ctrl K to Rooms" }));
    await pause();
    expect(where()).toBe("/h/5EL/rooms");
    expect(screen.queryByText("Leave without saving?")).toBeNull();
  });
});
