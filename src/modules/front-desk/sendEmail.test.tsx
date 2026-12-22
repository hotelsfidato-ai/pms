import { it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import type { DeskRules } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useUi } from "@/lib/ui";
import { startSignedIn } from "@/test/app";
import type { Stay } from "@/data/repositories";
import { StayActions } from "@/modules/front-desk/flows/StayActions";

/* Send email in the booking's More options (D22D-11): only where the hotel
   switched its own email wording on. Off, the menu is the one it was. */

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const STAY = { id: "s1", reference: "FH-1", guest: "Ravi", status: "due-in", arrival: "2026-12-24", departure: "2026-12-26" } as unknown as Stay;
const menu = async (own: boolean | undefined) => {
  startSignedIn();
  useUi.setState({ hotelId: "5EL" });
  useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...h.deskRules, ownEmailWording: own } as DeskRules })) }));
  vi.spyOn(apiModule, "api").mockResolvedValue({} as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><StayActions hotelId="5EL" stay={STAY} businessDate="2026-12-22" /></MemoryRouter>
    </QueryClientProvider>);
  fireEvent.keyDown(screen.getByRole("button", { name: /More options/ }), { key: "Enter" });
  return within(await screen.findByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent);
};
it("is in the booking's menu only where the hotel switched it on: off, the menu is as it was", async () => {
  const off = await menu(undefined);
  cleanup();
  expect(await menu(false)).toEqual(off);
  cleanup();
  const on = await menu(true);
  expect(off).not.toContain("Send email");
  expect(on.filter((i) => i !== "Send email")).toEqual(off);
  expect(on).toContain("Send email");
});
