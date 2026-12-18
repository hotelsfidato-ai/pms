import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import { AadhaarQrSection } from "@/modules/online-checkin/AadhaarQrSection";
import GuestPage from "@/modules/online-checkin/pages/GuestPage";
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
    expect(await screen.findByText("Verify your Aadhaar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Scan with the camera" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose a photo of the QR" })).toBeTruthy();
    expect(screen.getByLabelText(STATE.keepWords)).toBeTruthy();
    /* DigiLocker switched off: only the QR (D15-2). */
    expect(screen.queryByRole("button", { name: /DigiLocker/ })).toBeNull();
  });

  it("shows nothing where the server cannot check a QR", async () => {
    const spy = server({ [QR]: () => ({ ...STATE, ready: false }) });
    open(<AadhaarQrSection token={TOKEN} onUnlockGone={() => {}} />);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.queryByText("Verify your Aadhaar")).toBeNull();
  });

  it("offers DigiLocker alone while the QR cannot be checked (D15-2)", async () => {
    server({ [QR]: () => ({ ...STATE, ready: false }) });
    open(<AadhaarQrSection token={TOKEN} onUnlockGone={() => {}} digilocker notice={NOTICE} />);
    expect(await screen.findByText("Verify your Aadhaar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verify with DigiLocker" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scan with the camera" })).toBeNull();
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

/* D15-2: the two choices side by side on the page itself, after the yes. */
const NOTICE = { version: "2026-12-07", heading: "Before you give your ID", points: [], agree: "I agree." };

describe("verify your Aadhaar: the QR or DigiLocker (D15-2)", () => {
  const OPEN = `/api/guest/${TOKEN}`;
  const VIEW = {
    kind: "booking", hotel: { code: "5EL", name: "5 Elements Akkalkot" }, room: null, occupied: true,
    booking: { reference: "FH-1", guestName: "Asha Patil", checkIn: "2026-12-20", checkOut: "2026-12-21", status: "confirmed" },
    verified: true, phoneHint: null, emailHint: "a…@example.com", canSendCodes: true, cannotSend: null,
    googleClientId: null, digilocker: true, offers: [], notice: NOTICE,
    /* The hotel's new guest ID rules on (D18-2); the test after next, off. */
    newIdRules: true,
  };

  it("offers both in one block, and DigiLocker carries the stay's yes without asking it again", async () => {
    localStorage.setItem(`guest-unlock:${TOKEN.slice(0, 12)}`, "an-unlock");
    const NOT_NOW = "DigiLocker is not answering just now.";
    const spy = server({
      [OPEN]: () => VIEW,
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: "2026-12-15T09:00:00Z" }),
      [QR]: () => STATE,
      [`${OPEN}/details`]: () => ({ sent: null }),
      [`${OPEN}/digilocker`]: () => { throw new apiModule.ApiError(409, NOT_NOW); },
    });
    open(<GuestPage />);
    const block = (await screen.findByText("Verify your Aadhaar")).closest("[data-aadhaar-qr]")!;
    const dl = screen.getByRole("button", { name: "Verify with DigiLocker" });
    expect(block.contains(dl)).toBe(true);
    expect(block.contains(screen.getByRole("button", { name: "Scan with the camera" }))).toBe(true);
    expect(screen.queryByRole("checkbox", { name: "I agree." }), "the yes is not asked twice").toBeNull();
    expect((dl as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(dl);
    expect(await screen.findByText(NOT_NOW)).toBeTruthy();
    const posted = spy.mock.calls.find(([url]) => url === `${OPEN}/digilocker`)!;
    expect(JSON.parse(String(posted[1]?.body))).toEqual({ consent: NOTICE.version });
  });

  it("offers no DigiLocker while it is switched off", async () => {
    localStorage.setItem(`guest-unlock:${TOKEN.slice(0, 12)}`, "an-unlock");
    server({
      [OPEN]: () => ({ ...VIEW, digilocker: false }),
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: "2026-12-15T09:00:00Z" }),
      [QR]: () => STATE,
      [`${OPEN}/details`]: () => ({ sent: null }),
    });
    open(<GuestPage />);
    expect(await screen.findByRole("button", { name: "Scan with the camera" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /DigiLocker/ })).toBeNull();
  });

  /* D18-2: with the hotel's new guest ID rules off the server says the QR is
     not ready (guestAadhaarQr.ts), and DigiLocker is the code screen's only. */
  it("offers neither the QR nor DigiLocker with the hotel's new guest ID rules off (D18-2)", async () => {
    localStorage.setItem(`guest-unlock:${TOKEN.slice(0, 12)}`, "an-unlock");
    const spy = server({
      [OPEN]: () => ({ ...VIEW, newIdRules: false }),
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: "2026-12-15T09:00:00Z" }),
      [QR]: () => ({ ...STATE, ready: false, canKeep: false }),
      [`${OPEN}/details`]: () => ({ sent: null }),
    });
    open(<GuestPage />);
    expect(await screen.findByText(/The desk checks these against your ID/)).toBeTruthy();
    /* The QR's state has been asked and answered before looking. */
    await waitFor(() => expect(spy.mock.calls.some(([url]) => url === QR)).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Verify your Aadhaar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Scan with the camera" })).toBeNull();
    expect(screen.queryByRole("button", { name: /DigiLocker/ })).toBeNull();
  });

  /* D15-5: the details say where the verified ID came from. */
  it.each([
    ["digilocker", "Verified by DigiLocker. Nothing more is needed."],
    ["aadhaar_qr", "Verified by your Aadhaar QR. Nothing more is needed."],
  ])("says a %s ID is verified by where it came from (D15-5)", async (source, words) => {
    localStorage.setItem(`guest-unlock:${TOKEN.slice(0, 12)}`, "an-unlock");
    server({
      [OPEN]: () => VIEW,
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: "2026-12-15T09:00:00Z" }),
      [QR]: () => STATE,
      [`${OPEN}/details`]: () => ({ sent: {
        status: "verified", source, submittedAt: "2026-12-15T09:00:00Z", idType: "aadhaar", idLastFour: "4321",
      } }),
    });
    open(<GuestPage />);
    expect(await screen.findByText(words)).toBeTruthy();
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
