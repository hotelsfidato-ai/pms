import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { useUi } from "@/lib/ui";
import { TooltipProvider } from "@/components/ui";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import { Sidebar } from "./Sidebar";

/* WHAT WAITS ON YOU, ON THE MENU (UXO-31, 2 December): Approvals' entry
   counts the requests this person may decide; nothing when none wait. */

const row = (id: string, mayDecide: boolean) => ({ id, status: "pending", mayDecide });

function menu(rows: unknown[]) {
  signedIn({ scope: {
    staffId: "33333333-3333-3333-3333-333333333333", email: "gm@fidato.in", fullName: "GM",
    isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "owner" }],
  } });
  useUi.setState({ hotelId: "AGR", foldedSections: {}, sidebarCollapsed: false });
  vi.spyOn(apiModule, "api").mockImplementation(((path: string) =>
    path.includes("/approvals?status=pending") ? Promise.resolve({ me: {}, rows })
      : new Promise(() => {})) as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><MemoryRouter initialEntries={["/h/AGR/stay"]}><Sidebar /></MemoryRouter></TooltipProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the Approvals entry", () => {
  it("counts only what this person may decide", async () => {
    menu([row("a", true), row("b", true), row("c", false)]);
    expect(await screen.findByRole("link", { name: "Approvals, 2 waiting" })).toBeTruthy();
  });

  it("has no badge when nothing waits", async () => {
    menu([row("c", false)]);
    expect(await screen.findByRole("link", { name: "Approvals" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50)); /* the answer is in */
    expect(screen.getByRole("link", { name: "Approvals" })).toBeTruthy();
  });
});
