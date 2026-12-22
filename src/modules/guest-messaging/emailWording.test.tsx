import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import type { DeskRules } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useUi } from "@/lib/ui";
import { startSignedIn } from "@/test/app";
import type { Stay } from "@/data/repositories";
import { StayActions } from "@/modules/front-desk/flows/StayActions";
import { SendEmailFlow } from "@/modules/guest-messaging";
import EmailWording from "@/modules/guest-messaging/pages/EmailWording";

/* The hotel's own email wording and Send email on the booking (D22D-11). With
   the switch off the page is its switch and the booking's menu is as it was;
   the server decides everything else - these say each screen sends exactly
   what was typed, to its own route. */

type Answer = (init?: RequestInit) => unknown;
const serve = (routes: Record<string, Answer>) =>
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const answer = routes[`${init?.method ?? "GET"} ${url}`];
    if (!answer) throw new apiModule.ApiError(500, `called ${init?.method ?? "GET"} ${url}`);
    return answer(init) as never;
  });
const mount = (node: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
};
const sent = (spy: ReturnType<typeof serve>, call: string) =>
  spy.mock.calls.filter((c) => `${c[1]?.method ?? "GET"} ${c[0]}` === call).map((c) => JSON.parse(String(c[1]?.body ?? "null")));

const AT = "/api/hotels/5EL/email-templates";
const page = (over = {}) => ({
  isOn: true, notConnected: null, fields: ["Guest name", "Total"],
  templates: [
    { kind: "booking-confirmation", label: "Booking confirmation", when: "By itself.", subject: "Confirmed", body: "Hello ", isOurs: false, changedBy: null, changedAt: null },
    { kind: "thank-you", label: "Thank you after check-out", when: "Only when sent.", subject: "Thank you", body: "Ours", isOurs: true, changedBy: "Asha", changedAt: null },
  ], ...over,
});

beforeEach(() => { startSignedIn(); useUi.setState({ hotelId: "5EL" }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Settings > Messages > Email wording", () => {
  it("is the switch alone while off, and saves it to its own route", async () => {
    const spy = serve({ [`GET ${AT}`]: () => page({ isOn: false, notConnected: "Not set up." }), [`PUT ${AT}`]: () => ({ ok: true }) });
    vi.spyOn(apiModule, "getSession").mockResolvedValue({ hotels: [] } as never);
    mount(<EmailWording />);
    const turn = await screen.findByRole("switch");
    expect(turn.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByLabelText("Subject")).toBeNull();
    expect(screen.queryByText(/Not set up/)).toBeNull();
    fireEvent.click(turn);
    await waitFor(() => expect(sent(spy, `PUT ${AT}`)).toEqual([{ isOn: true }]));
  });

  it("adds a field from the list, keeps what was typed when another email is opened, and saves only what changed", async () => {
    const spy = serve({ [`GET ${AT}`]: () => page(), [`PUT ${AT}/booking-confirmation`]: () => ({ ok: true }) });
    mount(<EmailWording />);
    const box = await screen.findByLabelText<HTMLTextAreaElement>("Message");
    box.setSelectionRange(6, 6);
    fireEvent.change(screen.getByLabelText("Add a field to the message"), { target: { value: "Guest name" } });
    expect(box.value).toBe("Hello {Guest name}");
    /* The cursor is after the field, so the next words typed follow it. */
    expect([document.activeElement, box.selectionStart]).toEqual([box, 18]);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "thank-you" } });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Ours");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "booking-confirmation" } });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Hello {Guest name}");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent(spy, `PUT ${AT}/booking-confirmation`)).toEqual([{ subject: "Confirmed", body: "Hello {Guest name}" }]));
    expect(sent(spy, `PUT ${AT}/thank-you`)).toEqual([]);
  });

  it("previews the words as typed, and asks before going back to the standard wording", async () => {
    const spy = serve({
      [`GET ${AT}`]: () => page(),
      [`POST ${AT}/thank-you/preview`]: () => ({ ok: true, reference: "FH-1", subject: "Thank you, <b>Ravi</b>", body: "Filled" }),
      [`DELETE ${AT}/thank-you`]: () => ({ ok: true }),
    });
    mount(<EmailWording />);
    expect(screen.queryByRole("button", { name: "Back to the standard wording" })).toBeNull();
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "thank-you" } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Changed" } });
    fireEvent.change(screen.getByLabelText("Preview on booking"), { target: { value: "FH-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    /* Text, never markup. */
    expect(await screen.findByText("Thank you, <b>Ravi</b>")).toBeTruthy();
    expect(sent(spy, `POST ${AT}/thank-you/preview`)).toEqual([{ subject: "Changed", body: "Ours", reference: "FH-1" }]);
    fireEvent.click(screen.getByRole("button", { name: "Back to the standard wording" }));
    expect(sent(spy, `DELETE ${AT}/thank-you`)).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: "Use the standard wording" }));
    await waitFor(() => expect(sent(spy, `DELETE ${AT}/thank-you`)).toHaveLength(1));
  });
});

describe("Send email on the booking", () => {
  const EMAILS = "/api/hotels/5EL/stays/s1/emails";
  const two = { ok: true, email: "ravi@example.com", whyNot: null, emails: [
    { kind: "booking-held", label: "Booking on hold", adds: null, subject: "Held", body: "We hold it" },
    { kind: "hold-reminder", label: "Hold reminder", adds: null, subject: "Until", body: "Remember" }] };

  it("sends the email picked, in the words as changed, and shows whose address it goes to", async () => {
    const spy = serve({ [`GET ${EMAILS}`]: () => two, [`POST ${EMAILS}/hold-reminder`]: () => ({ ok: true, note: null }) });
    const close = vi.fn();
    mount(<SendEmailFlow hotelId="5EL" stay={{ id: "s1", reference: "FH-1" }} open onOpenChange={close} />);
    expect(await screen.findByText("FH-1, to ravi@example.com")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Typed for the first" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hold-reminder" } });
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Until");
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Please call" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(sent(spy, `POST ${EMAILS}/hold-reminder`)).toEqual([{ subject: "Until", body: "Please call" }]);
  });

  it("says why nothing can go, with Send off", async () => {
    serve({ [`GET ${EMAILS}`]: () => ({ ...two, email: null, whyNot: "This booking has no email address." }) });
    mount(<SendEmailFlow hotelId="5EL" stay={{ id: "s1", reference: "FH-1" }} open onOpenChange={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe("This booking has no email address.");
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
  });

  const STAY = { id: "s1", reference: "FH-1", guest: "Ravi", status: "due-in", arrival: "2026-12-24", departure: "2026-12-26" } as unknown as Stay;
  const menu = async (own: boolean | undefined) => {
    useSession.setState((s) => ({ hotels: s.hotels.map((h) => ({ ...h, deskRules: { ...h.deskRules, ownEmailWording: own } as DeskRules })) }));
    vi.spyOn(apiModule, "api").mockResolvedValue({} as never);
    mount(<StayActions hotelId="5EL" stay={STAY} businessDate="2026-12-22" />);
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
});
