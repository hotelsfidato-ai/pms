import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactElement } from "react";
import { render, screen, within, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";

/* ══════════════════════════════════════════════════════════════════
   AFTER YOUR OWN PASSWORD, THE SIGN-IN PAGE (D23D-3, ADM-26)

   A password set ends that login's sign-ins at Google. The website used to
   stay, and within a minute every screen read "Signed out". Now it signs
   out itself and the sign-in page says what to do - from every door a
   person sets their OWN by. Somebody else's leaves them where they were,
   and so does their own when they are signed in with Google (the server's
   `signedOut`). Work held on the computer stays.
   Firebase is stood in for; nothing here reaches a real project.
   ══════════════════════════════════════════════════════════════════ */

const fb = vi.hoisted(() => ({
  user: { email: "x@fidato.in", providerData: [{ providerId: "password" }] },
  held: [] as { subject: string }[],
}));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: fb.user }, isConfigured: true }));
vi.mock("firebase/auth", async (orig) => ({
  ...(await orig<typeof import("firebase/auth")>()),
  reauthenticateWithCredential: vi.fn(async () => ({})),
  updatePassword: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
}));
vi.mock("@/lib/outbox", async (orig) => ({
  ...(await orig<typeof import("@/lib/outbox")>()),
  waiting: async () => fb.held,
}));

import * as apiModule from "@/lib/api";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import { useSession } from "@/lib/session";
import SignInPage from "@/pages/SignIn";
import PeoplePage from "@/modules/admin/pages/People";
import PropertyPage from "@/modules/admin/pages/Property";
import { PasswordDue } from "@/modules/admin/components/PasswordDue";
import { ChangePasswordDialog } from "@/modules/admin/components/ChangePassword";

const ME = "22222222-2222-2222-2222-222222222222";
const SAID = "Your password is set. Sign in with it.";
const NEW = "a-new-password";

const person = (id: string, name: string) => ({
  id, name, email: `${name.toLowerCase()}@fidato.in`, phone: null, canSignIn: true, isGroupAdmin: false,
  isActive: true, homeScreen: "dashboard", mayEdit: true, maySwitch: true, maySetPassword: true,
  role: "gm", access: [{ code: "5EL", role: "gm" }],
});
const STAFF = [person(ME, "Myself"), person("p-1", "Asha")];

/** The server: whose password was set, and whether that ended this sign-in. */
function server(signedOut = true) {
  const set: string[] = [];
  let due = true;
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    const whose = /^\/api\/admin\/staff\/([^/]+)\/password$/.exec(path)?.[1];
    if (init?.method === "POST" && whose) {
      set.push(whose);
      due = false;
      return { ok: true, linked: false, temporary: false, signedOut: signedOut && whose === ME } as never;
    }
    if (init?.method === "POST" && path === "/api/admin/staff") {
      return { ok: true, id: "p-new", existed: false, temporary: true } as never;
    }
    if (path === "/api/me/password") return { due, temporary: due, min: 8 } as never;
    if (path === "/api/admin/staff") {
      return { staff: STAFF, rosterAt: [{ code: "5EL", name: "5 Elements", roles: ["gm", "front_desk"] }] } as never;
    }
    if (path === "/api/admin/hotels/AGR") {
      return { property: { id: AGRA_HOTEL, code: "AGR", name: "Fidato Agra", city: "Agra", state: "UP", gstin: null,
        phone: null, email: null, addressLine: null, isActive: true, rooms: 10, roomTypes: [], checkedIn: 0,
        fssaiNumber: null }, staff: STAFF, grantableRoles: ["gm", "front_desk"] } as never;
    }
    throw new apiModule.ApiError(500, "Request failed (500).");
  });
  return set;
}

/* As App.tsx: signed out, the screens are gone. */
const SignedIn = ({ children }: { children: ReactElement }) =>
  useSession((s) => s.status) === "signed-in" ? children : null;

let qc: QueryClient;
const show = (element: ReactElement, path = "/", route = "/") => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={<SignedIn>{element}</SignedIn>} /></Routes></MemoryRouter>
    </QueryClientProvider>);
};
const type = (label: RegExp, value: string) =>
  fireEvent.change(within(screen.getByRole("dialog")).getByLabelText(label), { target: { value } });
const press = (name: string) =>
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

const box = async () => {
  show(<PasswordDue />);
  await screen.findByRole("dialog");
  type(/Current password/, "given-to-me");
  type(/A new password/, NEW);
  press("Set it");
};
const people = (name: string) => async () => {
  show(<PeoplePage />, "/people", "/people");
  fireEvent.click(within((await screen.findByText(name)).closest("li")!).getByRole("button", { name: "Password" }));
  type(/^Password/, NEW);
  press("Set it");
};
const property = (name: string) => async () => {
  show(<PropertyPage />, "/properties/AGR", "/properties/:code");
  fireEvent.click(await screen.findByRole("button", { name: `Set a password for ${name}` }));
  type(/^Password/, NEW);
  press("Set it");
};
const menu = async () => {
  show(<ChangePasswordDialog open onOpenChange={() => {}} />);
  await screen.findByRole("dialog");
  type(/Current password/, "the-old-one");
  type(/New password/, NEW);
  press("Change it");
};

beforeEach(() => {
  fb.held = [];
  signedIn({ notice: null, scope: { staffId: ME, email: "x@fidato.in", fullName: "X", isGroupAdmin: false,
    hotels: [{ hotelId: AGRA_HOTEL, role: "gm" }] } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("your own password, once it is set", () => {
  it.each([
    ["the box that must be answered", box],
    ["Change my password", menu],
    ["your own card on People", people("Myself")],
    ["your own row on a property's page", property("Myself")],
  ])("%s takes you to the sign-in page, which says so", async (_door, set) => {
    server();
    await set();
    await waitFor(() => expect(useSession.getState()).toMatchObject({ status: "signed-out", scope: null, notice: SAID }));
    await waitFor(() => expect(qc.getQueryCache().getAll(), "nothing of theirs left for the next person").toHaveLength(0));
    cleanup();
    render(<SignInPage />);
    expect(screen.getByRole("status").textContent).toBe(SAID);
  });

  it("keeps the changes waiting on this computer, and says so too", async () => {
    server();
    fb.held = [{ subject: "stub-staff" }];
    await box();
    await waitFor(() => expect(useSession.getState().notice).toBe(
      `${SAID} 1 change is kept on this computer and will be sent when you sign in here again.`));
  });

  it("leaves you signed in when it did not end this sign-in (Google), and reads the screens again", async () => {
    server(false);
    const again = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    await box();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(again).toHaveBeenCalledWith();
    expect(useSession.getState().status).toBe("signed-in");
  });
});

describe("somebody else's password", () => {
  it.each([["People", people("Asha")], ["a property's page", property("Asha")]])(
    "leaves you signed in, from %s", async (_door, set) => {
      const sent = server();
      await set();
      await waitFor(() => expect(sent).toEqual(["p-1"]));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(useSession.getState()).toMatchObject({ status: "signed-in", notice: null });
    });
});

/* D23D-4: said where the password is typed, only for a user ID. */
describe("the first password", () => {
  it.each([["People", <PeoplePage />, "/people", "/people", "Add somebody"],
    ["a property's page", <PropertyPage />, "/properties/AGR", "/properties/:code", "Add somebody here"],
  ] as const)("says they choose their own, for a user ID only, on %s", async (_where, page, path, route, button) => {
    server();
    show(page, path, route);
    await screen.findByText("Asha");
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(button) }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).not.toContain("They choose their own when they sign in.");
    type(/^User ID/, "ravi.agr");
    expect(dialog.textContent).toContain("They choose their own when they sign in.");
  });
});
