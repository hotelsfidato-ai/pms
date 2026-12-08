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

const { asked, withToken, session } = vi.hoisted(() => ({
  asked: vi.fn(), withToken: vi.fn(), session: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ auth: {}, isConfigured: true }));
vi.mock("firebase/auth", async (orig) => ({
  ...(await orig<typeof import("firebase/auth")>()),
  signInWithEmailAndPassword: asked,
  signInWithCustomToken: withToken,
}));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiBase: async () => "http://api.test",
  getSession: session,
}));

/* The API's email door (SI-1): what it answers, and what it was sent. */
const door = vi.fn();
vi.stubGlobal("fetch", door);

import { useSession, signInAddress, SIGN_IN_REFUSED } from "@/lib/session";
import SignInPage from "@/pages/SignIn";

beforeEach(() => {
  asked.mockReset();
  withToken.mockReset();
  session.mockReset().mockRejectedValue(new Error("not in these tests"));
  door.mockReset().mockResolvedValue(new Response(JSON.stringify({ error: "no" }), { status: 401 }));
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

  it("an email Firebase refuses is asked of the API, and its token signs in (SI-1)", async () => {
    asked.mockRejectedValue({ code: "auth/invalid-credential" });
    door.mockResolvedValue(new Response(JSON.stringify({ token: "tok-1" }), { status: 200 }));
    await useSession.getState().signIn(" shalini@fidatohotels.com ", "pw");
    expect(door).toHaveBeenCalledTimes(1);
    const [url, init] = door.mock.calls[0]!;
    expect(url).toBe("http://api.test/api/sign-in/email");
    expect(JSON.parse(init.body)).toEqual({ email: "shalini@fidatohotels.com", password: "pw" });
    expect(withToken).toHaveBeenCalledWith({}, "tok-1");
    expect(session).toHaveBeenCalled();
  });

  it("the API's refusal reads as the same one sentence, and a user ID never asks it", async () => {
    asked.mockRejectedValue({ code: "auth/invalid-credential" });
    await useSession.getState().signIn("x@y.in", "pw");
    expect(useSession.getState().error).toBe(SIGN_IN_REFUSED);
    expect(withToken).not.toHaveBeenCalled();
    await useSession.getState().signIn("ravi.amr", "pw");
    expect(door).toHaveBeenCalledTimes(1);
    expect(useSession.getState().error).toBe(SIGN_IN_REFUSED);
  });

  it("an email Firebase takes does not ask the API", async () => {
    asked.mockResolvedValue({});
    await useSession.getState().signIn("sunita@fidatohotels.com", "pw");
    expect(door).not.toHaveBeenCalled();
  });

  it("labels the box for both, and lets a user ID be typed (not an email-only box)", () => {
    render(<MemoryRouter><SignInPage /></MemoryRouter>);
    const box = screen.getByLabelText(/Email or user ID/) as HTMLInputElement;
    expect(box.type).toBe("text");
  });
});
