import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { useUi } from "@/lib/ui";
import { TooltipProvider } from "@/components/ui";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import { Sidebar } from "./Sidebar";

/* ══════════════════════════════════════════════════════════════════
   THE MENU FOLDED TO ICONS, OPENING WHEN THE MOUSE COMES TO IT
   (the owner, 2 December: "make the sidebar menu compressed, so when I
   move my mouse to the side it opens")

   Unpinned on a desktop with a mouse: the rail opens over the page after
   the mouse rests 120ms, shuts 250ms after it leaves, at once on Esc or
   on choosing; Tab opens it. Pin open is remembered. A touch screen keeps
   the icon rail as it was. jsdom draws nothing, so "the page does not
   move" is read from the classes: the rail's 68px holder never changes
   and the open menu is laid over it.
   ══════════════════════════════════════════════════════════════════ */

function rail({ mouse = true, pinned = false } = {}) {
  signedIn({
    scope: {
      staffId: "33333333-3333-3333-3333-333333333333", email: "o@fidato.in", fullName: "O",
      isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "owner" }],
    },
  });
  useUi.setState({ hotelId: "AGR", foldedSections: {}, sidebarPinned: pinned });
  vi.spyOn(apiModule, "api").mockImplementation(() => new Promise(() => {}) as never);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: mouse, media: query, addEventListener() {}, removeEventListener() {},
  }));
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><MemoryRouter initialEntries={["/h/AGR/stay"]}><Sidebar desktop /></MemoryRouter></TooltipProvider>
    </QueryClientProvider>,
  );
  return { ...view, aside: view.container.querySelector("aside")! };
}
const shut = (aside: Element) => aside.hasAttribute("data-shut");
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); try { localStorage.clear(); } catch { /* none */ } });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the rail under the mouse", () => {
  it("starts folded, unpinned, for everyone", () => {
    const { aside } = rail();
    expect(useUi.getState().sidebarPinned).toBe(false);
    expect(shut(aside)).toBe(true);
    /* Folded, every entry still has its name. */
    expect(screen.getByRole("link", { name: "Arrivals" })).toBeTruthy();
  });

  it("opens after the mouse rests 120ms and shuts 250ms after it leaves", () => {
    const { aside } = rail();
    fireEvent.pointerEnter(aside);
    wait(100);
    expect(shut(aside)).toBe(true);
    wait(30);
    expect(shut(aside)).toBe(false);
    fireEvent.pointerLeave(aside);
    wait(200);
    expect(shut(aside)).toBe(false);
    wait(60);
    expect(shut(aside)).toBe(true);
  });

  it("does not flicker open when the mouse only passes over it", () => {
    const { aside } = rail();
    fireEvent.pointerEnter(aside);
    wait(80);
    fireEvent.pointerLeave(aside);
    wait(500);
    expect(shut(aside)).toBe(true);
  });

  it("lies over the page when open: the page's 68px never change", () => {
    const { aside } = rail();
    const holder = aside.parentElement!;
    expect(holder.className).toContain("w-[68px]");
    fireEvent.pointerEnter(aside);
    wait(150);
    expect(shut(aside)).toBe(false);
    expect(aside.parentElement).toBe(holder);
    expect(holder.className).toContain("w-[68px]");
    expect(aside.className).toMatch(/\babsolute\b/);
  });

  it("opens when Tab brings focus into it and shuts when focus leaves", () => {
    const { aside } = rail();
    const link = screen.getByRole("link", { name: "Arrivals" });
    act(() => link.focus());
    expect(shut(aside)).toBe(false);
    act(() => link.blur());
    expect(shut(aside)).toBe(true);
  });

  it("shuts at once on Esc", () => {
    const { aside } = rail();
    fireEvent.pointerEnter(aside);
    wait(150);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(shut(aside)).toBe(true);
  });

  it("shuts at once on choosing an item", () => {
    const { aside } = rail();
    fireEvent.pointerEnter(aside);
    wait(150);
    fireEvent.click(screen.getByRole("link", { name: "Arrivals" }));
    expect(shut(aside)).toBe(true);
  });
});

describe("Pin open", () => {
  it("pins the full menu beside the page, remembered in this browser, and unpins", () => {
    const { container } = rail();
    fireEvent.click(screen.getByRole("button", { name: "Pin the menu open" }));
    const aside = container.querySelector("aside")!;
    expect(shut(aside)).toBe(false);
    expect(aside.className).toContain("w-[248px]");
    expect(aside.className).not.toMatch(/\babsolute\b/);
    expect(JSON.parse(localStorage.getItem("fidato.ui")!).state.sidebarPinned).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Unpin the menu" }));
    expect(shut(container.querySelector("aside")!)).toBe(true);
    expect(JSON.parse(localStorage.getItem("fidato.ui")!).state.sidebarPinned).toBe(false);
  });
});

describe("a touch screen", () => {
  it("keeps the icon rail as it was: no hover, nothing laid over the page", () => {
    const { aside } = rail({ mouse: false });
    expect(aside.className).toContain("w-[68px]");
    expect(aside.className).not.toMatch(/\babsolute\b/);
    fireEvent.pointerEnter(aside);
    wait(500);
    expect(aside.className).toContain("w-[68px]");
    expect(shut(aside)).toBe(false);
    expect(screen.getByRole("link", { name: "Arrivals" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pin the menu open" })).toBeTruthy();
  });
});
