import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import { AadhaarQrSection } from "@/modules/online-checkin/AadhaarQrSection";
import { QrLines } from "@/modules/online-checkin/AadhaarQrAtDesk";
import type { WaitingDetails } from "@/modules/online-checkin/data/desk";

/* ══════════════════════════════════════════════════════════════════
   VERIFY WITH AADHAAR QR ON THE SCREENS (D14-2, D14-6, D14-18)

   The server's half - UIDAI's signature, the last four, the kept copy and
   its deletion - is api/test/guestAadhaarQr.test.ts. These say what the
   guest and the desk are shown.
   ══════════════════════════════════════════════════════════════════ */

const TOKEN = "a-token-from-the-desk";
const QR = `/api/guest/${TOKEN}/aadhaar-qr`;

function server(routes: Record<string, (init?: RequestInit) => unknown>) {
  return vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const answer = routes[url];
    if (!answer) throw new apiModule.ApiError(500, `the page called ${url}`);
    return answer(init) as never;
  });
}

function open(page: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/g/${TOKEN}`]}><Routes><Route path="/g/:token" element={page} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const STATE = { ready: true, canKeep: true, keepWords: "Keep a copy of my Aadhaar QR ...", kept: null };

describe("the guest's page", () => {
  it("offers the scan, the photo and the tick with the server's own words", async () => {
    server({ [QR]: () => STATE });
    open(<AadhaarQrSection token={TOKEN} onUnlockGone={() => {}} />);
    expect(await screen.findByText("Verify with Aadhaar QR")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Scan with the camera" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose a photo of the QR" })).toBeTruthy();
    expect(screen.getByLabelText(STATE.keepWords)).toBeTruthy();
  });

  it("shows nothing where the server cannot check a QR", async () => {
    const spy = server({ [QR]: () => ({ ...STATE, ready: false }) });
    open(<AadhaarQrSection token={TOKEN} onUnlockGone={() => {}} />);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.queryByText("Verify with Aadhaar QR")).toBeNull();
  });

  it("withdraws the kept copy and says when it was deleted", async () => {
    let kept: unknown = { consentedAt: "2026-12-14T05:00:00Z", withdrawnAt: null, deletedAt: null };
    const spy = server({
      [QR]: () => ({ ...STATE, kept }),
      [`${QR}/withdraw`]: () => {
        kept = { consentedAt: "2026-12-14T05:00:00Z", withdrawnAt: "2026-12-14T06:00:00Z", deletedAt: "2026-12-14T06:00:01Z" };
        return { kept };
      },
    });
    open(<AadhaarQrSection token={TOKEN} onUnlockGone={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw my consent and delete the copy" }));
    expect(await screen.findByText(/^You withdrew your consent on/)).toBeTruthy();
    expect(screen.getByText(/^The copy was deleted on/)).toBeTruthy();
    expect(spy.mock.calls.some(([url, init]) => url === `${QR}/withdraw` && init?.method === "POST")).toBe(true);
  });
});

describe("the desk's card", () => {
  const card = (more: Partial<WaitingDetails>) => ({
    id: "s1", guest: "Asha Patil", reference: "FH-1", idType: "aadhaar", idNumber: "…0123",
    fromDigilocker: false, passportExpiry: null, visaNumber: null, visaExpiry: null, addressLine: null,
    city: null, country: null, submittedAt: "2026-12-14T05:00:00Z", more: {}, photo: null, ...more,
  }) as WaitingDetails;

  it("marks a verified one, says the photo is not shown, and shows the withdrawal", () => {
    render(<QrLines d={card({
      fromAadhaarQr: true, verified: true, verifiedAt: "2026-12-14T05:00:00Z",
      kept: { consentedAt: "2026-12-14T05:00:00Z", withdrawnAt: "2026-12-14T06:00:00Z", deletedAt: null },
    })} />);
    expect(screen.getByText(/^Verified by Aadhaar QR/)).toBeTruthy();
    expect(screen.getByText(/photo cannot be shown here/)).toBeTruthy();
    expect(screen.getByText(/withdrew consent .* the copy is not yet deleted/)).toBeTruthy();
  });

  it("shows the QR's name where it is not the booking's", () => {
    render(<QrLines d={card({ fromAadhaarQr: true, verified: false, verifiedAt: "2026-12-14T05:00:00Z", idName: "Someone Else" })} />);
    expect(screen.getByText(/The name on the QR: Someone Else/)).toBeTruthy();
  });

  it("marks a DigiLocker ID verified by the booking's name (D14-24)", () => {
    render(<QrLines d={card({ fromDigilocker: true, verified: true })} />);
    expect(screen.getByText("Verified by DigiLocker")).toBeTruthy();
    expect(screen.getByText(/Kept without the desk. Look at the guest's Aadhaar/)).toBeTruthy();
    expect(screen.queryByText(/QR/)).toBeNull();
  });

  it("draws nothing for a DigiLocker ID waiting for the desk", () => {
    const { container } = render(<QrLines d={card({ fromDigilocker: true, verified: false })} />);
    expect(container.innerHTML).toBe("");
  });

  it("draws nothing for a typed ID", () => {
    const { container } = render(<QrLines d={card({})} />);
    expect(container.innerHTML).toBe("");
  });
});
