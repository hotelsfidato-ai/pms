import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { EmptyState } from "./States";

/* PAT-08, VIS-08, UXF-18 (D27-400): an empty list whose words name a
   screen gives the button to it. The page passes `to` only to someone the
   screen lets in; without it, the words stand alone as before. */
describe("an empty list's next step", () => {
  it("is a link to the screen the words name", () => {
    render(<MemoryRouter><EmptyState title="No rooms set up yet" description="Add them in Room types."
      to="/settings/rooms/room-types" actionLabel="Room types" /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Room types" }).getAttribute("href")).toBe("/settings/rooms/room-types");
  });

  it("is absent when the page gives no destination", () => {
    render(<MemoryRouter><EmptyState title="No rooms set up yet" actionLabel="Room types" /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("gives way to the page's own action", () => {
    render(<MemoryRouter><EmptyState title="Nobody is waiting" to="/x" actionLabel="Go"
      action={<button type="button">Put a guest on the waitlist</button>} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Put a guest on the waitlist" })).toBeTruthy();
  });
});
