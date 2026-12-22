import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/* ══════════════════════════════════════════════════════════════════
   CHANGE MY PASSWORD (release 42, lane REP)

   Firebase's own change: the current password first (reauthenticate), then
   the new one. Refused in words: too short for this person (8, or the
   server's 10 for the owner, an Admin or a GM), the same as the current one,
   a wrong current password. Not offered to a person signed in with Google.
   Firebase is stood in for; nothing here reaches a real project.
   ══════════════════════════════════════════════════════════════════ */

const fb = vi.hoisted(() => ({
  user: null as null | { email: string; providerData: Array<{ providerId: string }> },
  reauth: vi.fn(), update: vi.fn(), due: vi.fn(), set: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ get auth() { return { currentUser: fb.user }; }, isConfigured: true }));
vi.mock("firebase/auth", async (orig) => ({
  ...(await orig<typeof import("firebase/auth")>()),
  reauthenticateWithCredential: fb.reauth,
  updatePassword: fb.update,
}));
vi.mock("@/modules/admin/data/admin", async (orig) => ({
  ...(await orig<typeof import("@/modules/admin/data/admin")>()),
  getPasswordDue: fb.due,
  setStaffPassword: fb.set,
}));

import { ChangePasswordDialog, signsInWithPassword, newPasswordProblem } from "@/modules/admin/components/ChangePassword";
import { PasswordDue } from "@/modules/admin/components/PasswordDue";
import { useSession } from "@/lib/session";

const typeIn = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function open(min = 8) {
  fb.due.mockResolvedValue({ due: false, min });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ChangePasswordDialog open onOpenChange={() => {}} /></QueryClientProvider>);
  await screen.findByText(`At least ${min} characters.`);
}

beforeEach(() => {
  fb.user = { email: "agra@fidato.in", providerData: [{ providerId: "password" }] };
  fb.reauth.mockReset().mockResolvedValue({});
  fb.update.mockReset().mockResolvedValue(undefined);
  fb.due.mockReset();
});
afterEach(cleanup);

describe("Change my password", () => {
  it("is offered to a password sign-in, never to a Google one", () => {
    expect(signsInWithPassword()).toBe(true);
    fb.user = { email: "x@gmail.com", providerData: [{ providerId: "google.com" }] };
    expect(signsInWithPassword()).toBe(false);
    fb.user = null;
    expect(signsInWithPassword()).toBe(false);
  });

  it("states each refusal in words", () => {
    expect(newPasswordProblem("", "longenough", 8)).toBe("Type your current password first.");
    expect(newPasswordProblem("oldpass1", "short", 8)).toBe("The new password is at least 8 characters.");
    expect(newPasswordProblem("samesame1", "samesame1", 8))
      .toBe("The new password must not be the same as the current one.");
    expect(newPasswordProblem("oldpass1", "newpass12", 8)).toBeNull();
  });

  it("checks the current password with Firebase, then sets the new one", async () => {
    await open();
    typeIn("Current password", "oldpass1");
    typeIn("New password", "newpass12");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Change it" })); });
    expect(fb.reauth).toHaveBeenCalledOnce();
    expect(fb.update).toHaveBeenCalledWith(fb.user, "newpass12");
  });

  it("refuses the same password, and a short one by the server's minimum, before asking Firebase", async () => {
    await open(10);
    typeIn("Current password", "samesame12");
    typeIn("New password", "samesame12");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Change it" })); });
    expect(screen.getByRole("alert").textContent).toBe("The new password must not be the same as the current one.");
    typeIn("New password", "nine9999X");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Change it" })); });
    expect(screen.getByRole("alert").textContent).toBe("The new password is at least 10 characters.");
    expect(fb.reauth).not.toHaveBeenCalled();
    expect(fb.update).not.toHaveBeenCalled();
  });

  it("says a wrong current password in words, and changes nothing", async () => {
    fb.reauth.mockRejectedValue({ code: "auth/invalid-credential" });
    await open();
    typeIn("Current password", "wrongone");
    typeIn("New password", "newpass12");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Change it" })); });
    expect(screen.getByRole("alert").textContent).toBe("That is not your current password.");
    expect(fb.update).not.toHaveBeenCalled();
  });
});

/* D18-9: the box that must be answered asks for the current password too. */
describe("Set your own password", () => {
  const show = async () => {
    fb.due.mockResolvedValue({ due: true, temporary: true, min: 8 });
    fb.set.mockReset().mockResolvedValue({ ok: false, reason: "That is not your current password." });
    useSession.setState({ scope: { staffId: "me-1" } as never });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><PasswordDue /></QueryClientProvider>);
    await screen.findByText("Set your own password");
    return screen.getByRole("button", { name: "Set it" }) as HTMLButtonElement;
  };

  it("needs the current password, and sends it with the new one", async () => {
    const set = await show();
    typeIn("A new password", "newpass12");
    expect(set.disabled).toBe(true);
    typeIn("Current password", "given-to-me");
    expect(set.disabled).toBe(false);
    await act(async () => { fireEvent.click(set); });
    expect(fb.set).toHaveBeenCalledWith("me-1", "newpass12", "given-to-me");
  });

  it("asks nobody signed in with Google for one they do not have, and offers Sign out", async () => {
    fb.user = { email: "x@gmail.com", providerData: [{ providerId: "google.com" }] };
    const set = await show();
    expect(screen.queryByLabelText("Current password")).toBeNull();
    typeIn("A new password", "newpass12");
    await act(async () => { fireEvent.click(set); });
    expect(fb.set).toHaveBeenCalledWith("me-1", "newpass12", undefined);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("opens when the server refuses for it, though nothing was due when the person signed in", async () => {
    fb.due.mockResolvedValue({ due: false, min: 8 });
    useSession.setState({ scope: { staffId: "me-1" } as never });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><PasswordDue /></QueryClientProvider>);
    await waitFor(() => expect(qc.getQueryData(["password-due", "me-1"])).toBeDefined());
    expect(screen.queryByRole("dialog")).toBeNull();
    fb.due.mockResolvedValue({ due: true, temporary: true, min: 8 });
    act(() => { window.dispatchEvent(new Event("fidato:password-due")); });
    expect(await screen.findByText("Set your own password")).toBeTruthy();
  });

  it("reads the screens behind it again once it is set", async () => {
    const set = await show();
    fb.set.mockResolvedValue({ ok: true });
    fb.due.mockResolvedValue({ due: false, min: 8 });
    const again = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    typeIn("Current password", "given-to-me");
    typeIn("A new password", "newpass12");
    await act(async () => { fireEvent.click(set); });
    expect(again).toHaveBeenCalledWith();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    again.mockRestore();
  });
});
