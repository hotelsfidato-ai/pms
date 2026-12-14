import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import { useUi } from "@/lib/ui";
import GuestPage from "@/modules/online-checkin/pages/GuestPage";
import DataContact from "@/modules/online-checkin/pages/DataContact";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS' DATA PROTECTION CONTACT ON THE SCREENS (the owner's D14-30,
   K-12). The server's half is api/test/guestDataContact.test.ts.
   ══════════════════════════════════════════════════════════════════ */

const TOKEN = "a-token-from-the-desk";
const OPEN = `/api/guest/${TOKEN}`;
const BOOKING = {
  kind: "booking" as const,
  hotel: { code: "5EL", name: "5 Elements Akkalkot" },
  room: null, occupied: true,
  booking: { reference: "FH-2609-5001", guestName: "A. Guest", checkIn: "2026-08-25", checkOut: "2026-08-27", status: "confirmed" },
  verified: false, phoneHint: null, emailHint: "a…@example.com", canSendCodes: true, cannotSend: null,
  googleClientId: null, digilocker: false, offers: [] as string[],
};

function server(routes: Record<string, (init?: RequestInit) => unknown>) {
  return vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const answer = routes[url.split("?")[0]!];
    if (!answer) throw new apiModule.ApiError(500, `the page called ${url}`);
    return answer(init) as never;
  });
}
function open(path: string, route: string, page: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={page} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("on the guest's page", () => {
  it("is shown beside the privacy notice, before the code", async () => {
    server({ [OPEN]: () => ({ ...BOOKING, dataContact: { name: "Privacy Person", email: "privacy@example.com", phone: null } }) });
    open(`/g/${TOKEN}`, "/g/:token", <GuestPage />);
    expect(await screen.findByText("Questions about your personal data: Privacy Person, privacy@example.com"))
      .toBeTruthy();
  });

  it("shows nothing while none is set", async () => {
    server({ [OPEN]: () => ({ ...BOOKING, dataContact: null }) });
    open(`/g/${TOKEN}`, "/g/:token", <GuestPage />);
    await screen.findByRole("button", { name: "Send the code by email" });
    expect(document.querySelector("[data-data-contact]")).toBeNull();
    expect(document.querySelector("[data-privacy-notice]"), "and no empty tile").toBeNull();
  });
});

describe("in Settings", () => {
  const AT = "/api/hotels/5EL/data-protection-contact";

  it("is typed by the owner or an Admin and saved as typed", async () => {
    useUi.setState({ hotelId: "5EL" });
    let saved: unknown = null;
    server({
      [AT]: (init) => {
        if (init?.method === "PUT") { saved = JSON.parse(String(init.body)); return { ok: true }; }
        return { name: null, email: null, phone: null, mayChange: true };
      },
    });
    open("/settings/people/data-protection", "/settings/people/data-protection", <DataContact />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Privacy Person" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "privacy@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(saved).toEqual({ name: "Privacy Person", email: "privacy@example.com", phone: "" }));
  });

  it("is read only, and says who sets it, for anybody else", async () => {
    useUi.setState({ hotelId: "5EL" });
    server({ [AT]: () => ({ name: "Privacy Person", email: null, phone: null, mayChange: false }) });
    open("/settings/people/data-protection", "/settings/people/data-protection", <DataContact />);
    expect(((await screen.findByLabelText("Name")) as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText("The owner or an administrator sets it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
