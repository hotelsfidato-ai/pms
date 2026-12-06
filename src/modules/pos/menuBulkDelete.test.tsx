import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { HOTEL, startSignedIn } from "@/test/app";
import type { MenuItem } from "@/modules/pos/data/till";
import MenuPage from "@/modules/pos/pages/Menu";
import { toast } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   BULK DELETE ON THE MENU (the owner, 6 December 2026)

   Tick a dish, a section, or all; "Delete N dishes" asks the server for
   the split first (a dry run) and the dialog says it; Delete sends the
   same ids for real. The server's half:
   api/test/modules/pos/menuBulkDelete.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const { ApiError } = apiModule;
const API = `/api/hotels/${HOTEL}`;
type Call = { path: string; method: string; body: unknown };

beforeEach(() => {
  startSignedIn();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const dish = (id: string, name: string) => ({
  id, name, price: 300, taxRate: 5, isActive: true, shortCode: null, isVeg: true, isFavourite: false,
  offUntil: null, offReason: null, prepMinutes: null, ownPrepMinutes: null, course: null, ownCourse: null,
  variations: [], addonGroups: [],
}) as MenuItem;

function setUp() {
  const calls: Call[] = [];
  const routes: Record<string, (body: unknown) => unknown> = {
    [`GET ${API}/till/menu`]: () => ({ categories: [
      { id: "c-1", name: "Starters", prepMinutes: null, course: null,
        items: [dish("i-1", "Paneer Tikka"), dish("i-2", "Hara Kebab")] },
      { id: "c-2", name: "Main course", prepMinutes: null, course: null,
        items: [dish("i-3", "Dal Makhani")] },
    ] }),
    [`GET ${API}/modules`]: () => ({ modules: {} }),
    [`GET ${API}/till/menu/addon-groups`]: () => ({ groups: [] }),
    [`GET ${API}/till/promotions`]: () => ({ freehandCapPercent: 10, promotions: [] }),
    [`POST ${API}/till/menu/items/delete`]: (body) => ({
      ok: true, dryRun: (body as { dryRun: boolean }).dryRun,
      deleted: ["Hara Kebab", "Paneer Tikka"], takenOff: ["Dal Makhani"],
    }),
  };
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const path = url.split("?")[0]!;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    const answer = routes[`${method} ${path}`];
    if (!answer) throw new ApiError(500, "Request failed (500).");
    return answer(body) as never;
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/pos/${HOTEL}/menu`]}>
        <Routes><Route path="/pos/:code/menu" element={<MenuPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe("the Menu: ticking dishes and deleting them", () => {
  it("a dish, a section, select all; the dialog says the split; Delete sends the ids", async () => {
    const calls = setUp();
    const said = vi.spyOn(toast, "success");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Tick Paneer Tikka" }));
    expect(screen.getByRole("button", { name: /Delete 1 dish$/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Tick every dish in Starters" }));
    expect(screen.getByRole("button", { name: /Delete 2 dishes/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Tick every dish in Starters" }));
    expect(screen.getByRole("button", { name: /Delete dishes/ })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: /Delete 3 dishes/ }));

    const dialog = await screen.findByRole("dialog", { name: "Delete 3 dishes?" });
    expect(dialog.textContent).toContain("2 dishes will be deleted for good.");
    expect(dialog.textContent).toContain("1 dish already on a bill, a recipe or a guest's order will only be taken off the menu: Dal Makhani.");
    expect(dialog.textContent).toContain("puts dishes taken off back on the menu at the file's price");
    const sent = calls.filter((c) => c.method === "POST");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({ ids: ["i-1", "i-2", "i-3"], dryRun: true });

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "POST")[1]!.body).toEqual({ ids: ["i-1", "i-2", "i-3"], dryRun: false });
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith("Done", "2 dishes deleted. 1 dish taken off the menu."));
  });
});
