import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";

/* ══════════════════════════════════════════════════════════════════
   SIGN IN WITH GOOGLE (the owner, 8 December; migration 310)

   The button opens Google; a Google account the server joins to nobody is
   signed out of Firebase again and told one sentence. Firebase and the
   server are stood in for; nothing here reaches a real project.
   ══════════════════════════════════════════════════════════════════ */

const fb = vi.hoisted(() => ({ popup: vi.fn(), redirect: vi.fn(), signOut: vi.fn() }));
const server = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ auth: {}, isConfigured: true }));
vi.mock("firebase/auth", async (orig) => ({
  ...(await orig<typeof import("firebase/auth")>()),
  signInWithPopup: fb.popup,
  signInWithRedirect: fb.redirect,
  signOut: fb.signOut,
}));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  getSession: server.getSession,
}));

import { ApiError } from "@/lib/api";
import { useSession, GOOGLE_REFUSED } from "@/lib/session";
import SignInPage from "@/pages/SignIn";

beforeEach(() => {
  fb.popup.mockReset(); fb.redirect.mockReset(); fb.signOut.mockReset();
  server.getSession.mockReset();
  useSession.setState({ status: "signed-out", error: null, busy: false });
});

describe("Sign in with Google", () => {
  it("is a button on the sign-in page that opens Google", async () => {
    fb.popup.mockRejectedValue({ code: "auth/popup-closed-by-user" });
    render(<MemoryRouter><SignInPage /></MemoryRouter>);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));
    });
    expect(fb.popup).toHaveBeenCalledOnce();
    /* Closing Google's window is not an error. */
    expect(useSession.getState().error).toBeNull();
  });

  it("says the one sentence, and signs out of Firebase, when the account is nobody's here", async () => {
    fb.popup.mockResolvedValue({});
    server.getSession.mockRejectedValue(new ApiError(401, "Token rejected."));
    await useSession.getState().signInWithGoogle();
    expect(useSession.getState().error).toBe(GOOGLE_REFUSED);
    expect(useSession.getState().status).toBe("signed-out");
    expect(fb.signOut).toHaveBeenCalledOnce();
  });

  it("goes to Google and back when a popup cannot open", async () => {
    fb.popup.mockRejectedValue({ code: "auth/popup-blocked" });
    await useSession.getState().signInWithGoogle();
    expect(fb.redirect).toHaveBeenCalledOnce();
  });

  /* The live header blocked it from 8 to 22 December, with every test above green (MEMORY 523). */
  it("may load Google's own script on the live site", () => {
    const policy = /"Content-Security-Policy", "value": "([^"]+)"/.exec(readFileSync("firebase.json", "utf8"))![1]!;
    const part = (name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `));
    expect(part("script-src")).toContain("https://apis.google.com");
    expect(part("frame-src")).toContain("https://*.firebaseapp.com");
  });
});
