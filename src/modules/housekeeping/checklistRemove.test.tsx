import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import * as apiModule from "@/lib/api";
import ChecklistsPage from "./pages/Checklists";

/* PAT-20 and PAT-08 (wave 3, D27-400): removing a checklist is asked once,
   and an empty page offers "Add a checklist" where the words say to add one. */

const LIST = { id: "c1", job: "checkout", roomTypeId: null, roomType: null, items: ["Linen"] };
let deletes: string[] = [];

function serve(checklists: unknown[]) {
  deletes = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === "DELETE") { deletes.push(path); return { ok: true } as never; }
    if (path.endsWith("/checklists")) {
      return { required: false, checklists, roomTypes: [], mayKeep: true } as never;
    }
    return { runs: [] } as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/h/AGR/checklists"]}>
        <Routes><Route path="/h/:code/checklists" element={<ChecklistsPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("housekeeping checklists", () => {
  it("asks before removing a checklist", async () => {
    serve([LIST]);
    await screen.findByText("Linen");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(deletes, "nothing removed on the first press").toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, remove" }));
    await waitFor(() => expect(deletes).toEqual(["/api/hotels/AGR/checklists/c1"]));
  });

  it("offers Add a checklist under an empty list", async () => {
    serve([]);
    await screen.findByText("No checklists yet");
    const buttons = screen.getAllByRole("button", { name: /Add a checklist/ });
    expect(buttons.length, "the header's and the empty list's").toBe(2);
    fireEvent.click(buttons[1]!);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});
