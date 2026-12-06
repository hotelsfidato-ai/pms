import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { AGRA_HOTEL, signedIn, startSignedIn } from "@/test/app";
import { AddCompanyGstin } from "@/modules/finance/flows/AddCompanyGstin";
import type { Role } from "@/lib/permissions";

/* ══════════════════════════════════════════════════════════════════
   ADD COMPANY GSTIN (the owner, 5 December 2026, release 38): on an issued
   tax invoice, for the GM and the owner only - not an administrator (the
   owner, 6 December 2026); the server refuses the same. Nobody else sees it. Issuing posts
   the company to /reissue and opens the new invoice.
   ══════════════════════════════════════════════════════════════════ */

beforeEach(startSignedIn);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const as = (role: Role) => signedIn({
  scope: {
    staffId: "22222222-2222-2222-2222-222222222222",
    email: "someone@fidato.in", fullName: "Someone", isGroupAdmin: false,
    hotels: [{ hotelId: AGRA_HOTEL, role }],
  },
});

const draw = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/h/AGR/invoices/doc/AGR/2026-27/00042"]}>
      <Routes>
        <Route path="/h/:code/invoices/doc/*" element={<AddCompanyGstin hotelId="AGR" number="AGR/2026-27/00042" />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe("Add company GSTIN - who sees it", () => {
  it.each(["gm", "owner"] as const)("%s sees it", (role) => {
    as(role);
    draw();
    expect(screen.getByRole("button", { name: /Add company GSTIN/ })).toBeDefined();
  });

  it.each(["admin", "front_desk", "hotel_manager", "finance", "read_only"] as const)("%s does not", (role) => {
    as(role);
    draw();
    expect(screen.queryByRole("button", { name: /Add company GSTIN/ })).toBeNull();
  });

  it("issues to the company and opens the new invoice", async () => {
    as("gm");
    const sent: [string, unknown][] = [];
    vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
      sent.push([url, JSON.parse(String(init?.body ?? "null"))]);
      return { ok: true, number: "AGR/2026-27/00044", creditNote: "AGR/2026-27/00043" } as never;
    });
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Add company GSTIN/ }));
    const boxes = await screen.findAllByRole("textbox");
    fireEvent.change(boxes[0]!, { target: { value: "Acme Travels" } });
    fireEvent.change(boxes[1]!, { target: { value: "27aapfu0939f1zv" } });
    fireEvent.change(boxes[2]!, { target: { value: "12 MG Road, Pune" } });
    fireEvent.click(screen.getByRole("button", { name: /Issue to the company/ }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(["/api/hotels/AGR/invoices/AGR%2F2026-27%2F00042/reissue",
      { company: "Acme Travels", gstin: "27AAPFU0939F1ZV", address: "12 MG Road, Pune" }]);
  });
});
