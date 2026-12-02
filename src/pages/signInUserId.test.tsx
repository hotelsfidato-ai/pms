import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";

/* ══════════════════════════════════════════════════════════════════
   THE SIGN-IN BOX TAKES "EMAIL OR USER ID" (the owner, 2 December; 287)

   A value without "@" is a user ID: Firebase is asked for its internal
   address. A wrong user ID, a wrong email and a wrong password all read
   the same, so the box tells nobody which names are staff. Firebase is
   stood in for; nothing here reaches a real project.
   ══════════════════════════════════════════════════════════════════ */

const { asked } = vi.hoisted(() => ({ asked: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ auth: {}, isConfigured: true }));
vi.mock("firebase/auth", async (orig) => ({
  ...(await orig<typeof import("firebase/auth")>()),
  signInWithEmailAndPassword: asked,
}));

import { useSession, signInAddress, SIGN_IN_REFUSED } from "@/lib/session";
import SignInPage from "@/pages/SignIn";

beforeEach(() => {
  asked.mockReset();
  useSession.setState({ status: "signed-out", error: null, busy: false });
});

describe("Email or user ID", () => {
  it("turns a user ID into its sign-in address, and leaves an email as typed", () => {
    expect(signInAddress(" Ravi.AMR ")).toBe("ravi.amr@users.fidatohotels.internal");
    expect(signInAddress("sunita@fidatohotels.com")).toBe("sunita@fidatohotels.com");
  });

  it("asks Firebase for the user ID's address, and for an email as it is", async () => {
    asked.mockRejectedValue({ code: "auth/invalid-credential" });
    await useSession.getState().signIn("ravi.amr", "pw-one");
    await useSession.getState().signIn("sunita@fidatohotels.com", "pw-two");
    expect(asked.mock.calls.map((c) => c[1])).toEqual([
      "ravi.amr@users.fidatohotels.internal", "sunita@fidatohotels.com"]);
  });

  it("says the same sentence for a wrong user ID, a wrong email and a wrong password", async () => {
    const said: (string | null)[] = [];
    for (const code of ["auth/user-not-found", "auth/wrong-password", "auth/invalid-credential"]) {
      asked.mockRejectedValueOnce({ code });
      await useSession.getState().signIn(code === "auth/user-not-found" ? "nobody.here" : "x@y.in", "pw");
      said.push(useSession.getState().error);
    }
    expect(said).toEqual([SIGN_IN_REFUSED, SIGN_IN_REFUSED, SIGN_IN_REFUSED]);
  });

  it("labels the box for both, and lets a user ID be typed (not an email-only box)", () => {
    render(<MemoryRouter><SignInPage /></MemoryRouter>);
    const box = screen.getByLabelText(/Email or user ID/) as HTMLInputElement;
    expect(box.type).toBe("text");
  });
});
