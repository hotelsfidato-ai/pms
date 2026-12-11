import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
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
  reauth: vi.fn(), update: vi.fn(), due: vi.fn(),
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
}));

import { ChangePasswordDialog, signsInWithPassword, newPasswordProblem } from "@/modules/admin/components/ChangePassword";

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
