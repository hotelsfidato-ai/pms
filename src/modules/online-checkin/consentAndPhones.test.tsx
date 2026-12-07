import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import type { ReactNode } from "react";
import * as apiModule from "@/lib/api";
import GuestPage from "@/modules/online-checkin/pages/GuestPage";
import DeskPage from "@/modules/online-checkin/pages/Desk";
import { GuestPhonesAtDesk, MessagesToTheDesk } from "@/modules/online-checkin";
import { DigiLockerButton } from "@/modules/online-checkin/DigiLockerButton";
import { signedIn } from "@/test/app";

/* ══════════════════════════════════════════════════════════════════
   THE OWNER'S D7-2 AND D7-3 ON THE SCREENS (7 December, migration 302)

   The notice and the yes before any ID, the acknowledgement, this phone's
   device secret, the desk's consent line and Reset phones, and a message
   to the room for later. The server's half is api/test/
   guestDoorBehindTheCode.test.ts; these say the page asks it the right way.
   ══════════════════════════════════════════════════════════════════ */

const TOKEN = "a-token-from-the-desk";
const OPEN = `/api/guest/${TOKEN}`;
const UNLOCK = "unlocked-for-these-tests-0123456789abcdef";
const NOTICE = {
  version: "2026-12-07",
  heading: "Before you give your ID",
  points: [{ label: "Why", text: "the guest register the police require." }],
  agree: "I agree to 5 Elements Akkalkot keeping my ID details for these reasons.",
};
const VIEW = {
  kind: "booking" as const,
  hotel: { code: "5EL", name: "5 Elements Akkalkot" },
  room: null, occupied: true,
  booking: { reference: "FH-2609-5001", guestName: "A. Guest", checkIn: "2026-08-25", checkOut: "2026-08-27", status: "confirmed" },
  verified: true, phoneHint: null, emailHint: "a…@example.com", canSendCodes: true, cannotSend: null,
  googleClientId: null, digilocker: false, offers: [] as string[], notice: NOTICE,
};

type Answer = (init?: RequestInit) => unknown;
function server(routes: Record<string, Answer>) {
  return vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const answer = routes[url.split("?")[0]!];
    if (!answer) throw new apiModule.ApiError(500, `the page called ${url}`);
    return answer(init) as never;
  });
}
const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;

function open(page: ReactNode = <GuestPage />, path = `/g/${TOKEN}`, route = "/g/:token") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={page} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the notice and the yes before any ID (D7-2)", () => {
  beforeEach(() => { localStorage.setItem(`guest-unlock:${TOKEN.slice(0, 12)}`, UNLOCK); });

  it("shows the door's notice before the details, and the form only once the guest agrees", async () => {
    let given: string | null = null;
    const spy = server({
      [OPEN]: () => VIEW,
      [`${OPEN}/consent`]: (init) => {
        if (init?.method === "POST") { given = "2026-12-07T09:00:00Z"; return { version: NOTICE.version, given }; }
        return { version: NOTICE.version, given };
      },
      [`${OPEN}/details`]: () => ({ sent: null }),
    });
    open();

    expect(await screen.findByText("Before you give your ID")).toBeTruthy();
    expect(screen.getByText("the guest register the police require.")).toBeTruthy();
    expect(screen.queryByLabelText("Your ID"), "no ID question before the yes").toBeNull();
    const go = screen.getByRole("button", { name: "Continue" });
    expect((go as HTMLButtonElement).disabled, "not until ticked").toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: NOTICE.agree }));
    fireEvent.click(go);
    expect(await screen.findByLabelText("Your ID")).toBeTruthy();
    const posted = spy.mock.calls.find((c) => c[0] === `${OPEN}/consent` && c[1]?.method === "POST")!;
    expect(bodyOf(posted[1])).toEqual({ agreed: true, version: NOTICE.version });
    expect(screen.getByText(/You agreed to the notice on/)).toBeTruthy();
  });

  it("says we have your ID, with its reference, once the details are sent", async () => {
    server({
      [OPEN]: () => VIEW,
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: "2026-12-07T09:00:00Z" }),
      [`${OPEN}/details`]: () => ({
        sent: { status: "waiting", submittedAt: "2026-12-07T09:05:00Z", idType: "voter", idLastFour: "4567",
          receipt: "FH-2609-5001-7A3C" },
      }),
    });
    open();
    expect(await screen.findByText("We have your ID. Reference FH-2609-5001-7A3C")).toBeTruthy();
    expect(screen.getByText(/Sent .* The desk will check them/)).toBeTruthy();
  });

  it("sends nobody to DigiLocker until they tick the notice, and sends the yes with them", async () => {
    const spy = server({ [`${OPEN}/digilocker`]: () => ({ url: "https://digilocker.example/authorize" }) });
    const go = vi.fn();
    open(<DigiLockerButton token={TOKEN} notice={NOTICE} go={go} />);
    const button = await screen.findByRole("button", { name: "Continue with DigiLocker" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: NOTICE.agree }));
    fireEvent.click(button);
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://digilocker.example/authorize"));
    expect(bodyOf(spy.mock.calls[0]![1])).toEqual({ consent: NOTICE.version });
  });
});

describe("this phone (D7-3)", () => {
  const DEVICE = "this-phones-own-secret-000000000000000000000";

  it("sends the phone's secret with the code and keeps the one the door hands back", async () => {
    localStorage.setItem("guest-device", DEVICE);
    const spy = server({
      [OPEN]: (init) => ({ ...VIEW, verified: !!(init?.headers as Record<string, string> | undefined)?.["authorization"] }),
      [`${OPEN}/verify`]: () => ({ verified: true, unlock: UNLOCK, device: DEVICE }),
      [`${OPEN}/consent`]: () => ({ version: NOTICE.version, given: null }),
    });
    open();
    fireEvent.change(await screen.findByLabelText("The six digits"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Open my booking" }));
    expect(await screen.findByText("Verified on this phone")).toBeTruthy();
    expect(bodyOf(spy.mock.calls.find((c) => c[0] === `${OPEN}/verify`)![1])).toEqual({ code: "123456", device: DEVICE });
    expect(localStorage.getItem("guest-device")).toBe(DEVICE);
  });

  it("prints the door's words for a third phone", async () => {
    const FULL = "This page is already open on two phones. Ask the desk to reset it.";
    server({
      [OPEN]: () => ({ ...VIEW, verified: false }),
      [`${OPEN}/verify`]: () => { throw new apiModule.ApiError(409, FULL); },
    });
    open();
    fireEvent.change(await screen.findByLabelText("The six digits"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Open my booking" }));
    expect(await screen.findByText(FULL)).toBeTruthy();
  });
});

describe("the desk (D7-2, D7-3)", () => {
  it("shows the guest's consent on the details waiting to be checked", async () => {
    signedIn();
    const row = {
      id: "s-1", guest: "A. Guest", reference: "FH-2609-5001", idType: "voter", idNumber: "ABC1234567",
      fromDigilocker: false, passportExpiry: null, visaNumber: null, visaExpiry: null, addressLine: null,
      city: null, country: null, submittedAt: "2026-12-07T09:05:00Z", more: {}, photo: null, photos: [],
    };
    server({
      "/api/hotels/5EL/online-checkin": () => ({
        waiting: [{ ...row, consentAt: "2026-12-07T09:00:00Z" }, { ...row, id: "s-2", guest: "B. Guest", consentAt: null }],
        requests: [], rooms: [], idPhotos: { on: false, off: null, keeper: false },
      }),
    });
    open(<DeskPage />, "/h/5EL/online-checkin", "/h/:code/online-checkin");
    const lines = await screen.findAllByText(/Consent given|No consent recorded/);
    expect(lines.map((l) => l.textContent)).toEqual([expect.stringMatching(/^Consent given /), "No consent recorded"]);
  });

  it("shows the stay's consent and phones, and Reset phones signs both out", async () => {
    signedIn();
    let phones = 2;
    const RESET = "/api/hotels/5EL/stays/r-1/guest-phones/reset";
    const spy = server({
      "/api/hotels/5EL/stays/r-1/guest-page": () => ({ consent: { at: "2026-12-07T09:00:00Z", way: "code" }, phones }),
      [RESET]: () => { phones = 0; return { reset: 2 }; },
    });
    open(<GuestPhonesAtDesk stayId="r-1" />, "/h/5EL/stays", "/h/:code/stays");
    expect(await screen.findByText(/Consent given .*, by a code by email\./)).toBeTruthy();
    expect(screen.getByText("Open on 2 of 2 phones.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset phones" }));
    expect(await screen.findByText("Not open on any phone.")).toBeTruthy();
    expect(spy.mock.calls.some((c) => c[0] === RESET && c[1]?.method === "POST")).toBe(true);
  });

  it("sends a message to the room for later, and lists when it shows", async () => {
    signedIn();
    const REPLY = "/api/hotels/5EL/online-checkin/messages/r-1/reply";
    const spy = server({
      "/api/hotels/5EL/online-checkin/messages": () => ({
        messages: [],
        replies: [{ id: "d-1", what: "Pool closes at 9 pm", sentAt: "2026-12-07T08:00:00Z", sentBy: "R. Clerk",
          showAt: "2026-12-07T15:30:00Z" }],
        canReply: true,
      }),
      [REPLY]: () => ({ reply: { id: "d-2", what: "Check-out is at 11:00", sentAt: "2026-12-07T08:00:00Z", sentBy: "R. Clerk" } }),
    });
    open(<MessagesToTheDesk code="5EL" reservation="r-1" />, "/", "/");

    expect(await screen.findByText(/Shows on their page/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reply to the guest"), { target: { value: "Check-out is at 11:00" } });
    fireEvent.change(screen.getByLabelText("Show it on their page at"), { target: { value: "2026-12-08T08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(spy.mock.calls.find((c) => c[0] === REPLY)).toBeTruthy());
    expect(bodyOf(spy.mock.calls.find((c) => c[0] === REPLY)![1]))
      .toEqual({ what: "Check-out is at 11:00", at: new Date("2026-12-08T08:00").toISOString() });
  });
});
