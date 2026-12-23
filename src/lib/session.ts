import { create } from "zustand";
import {
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from "firebase/auth";
import { auth } from "./firebase";
import {
  getSession, setDevSubject, getDevSubject, devAuth, ApiError, currentSubject, apiBase,
  type ApiHotel, type ApiScope,
} from "./api";
import { waiting } from "./outbox";
import { queryPersister } from "./persist";
import { ROLES, type Role } from "./permissions";
import { useUi } from "./ui";
import { registerBusinessDates, selectProperty }
  from "@/data/repositories/businessDate";

/* ══════════════════════════════════════════════════════════════════
   THE SESSION

   Who is signed in, and what they may do. Both answers come from
   Postgres, not from this file and not from a picker.

   Firebase answers *who are you*. Postgres answers *what may you do*,
   from `staff` and `staff_hotels` under RLS. Roles never live in
   Firebase — a custom claim may cache one, but it must never own it,
   because a token is minted once and a permission changes whenever
   someone decides it does.

   This replaces the `role` half of `src/lib/ui.ts`, which was a DEMO
   CONTROL: it let a reviewer preview the product as a clerk or an
   owner. Leaving that beside a real session is how a clerk previews
   themselves as an owner, so it is gone rather than hidden.
   ══════════════════════════════════════════════════════════════════ */

/**
 * `staff_hotels.role` and `src/lib/permissions.ts` grew from different
 * places and do not share a vocabulary. Neither is wrong; they answer
 * different questions — the database says what someone was hired as,
 * the matrix says what a screen may show them.
 *
 * The mapping is explicit and total, so a new database role is a
 * compile error here rather than a silent fall-through to `viewer`.
 */
/* ⚠ THIS WAS A TRANSLATION TABLE, AND IT EXISTED BECAUSE THE TWO
   VOCABULARIES DIFFERED. The database said `gm`, the matrix said
   `manager`; the database said `stores`, the matrix had no such role
   and this mapped it to `viewer`.

   That last one was not a naming detail. A store keeper signed in and
   read as a VIEWER — no create, no edit, nothing — while their row in
   `staff_hotels` said `stores`. The comment above it said "when Stage 7
   brings the POS bridge this stops being a viewer"; Stage 7 shipped and
   this did not change.

   078 gives the database and the matrix the SAME twelve roles, so there
   is nothing to translate. The mapping is gone rather than corrected:
   a translation between two lists that are now identical is a place for
   them to diverge again.

   `api/test/roles.test.ts` asserts the two lists are equal, so a role
   added to one and not the other fails a gate. */
const KNOWN = new Set<string>(ROLES);

export function roleFor(scope: ApiScope, hotelId: string | null): Role {
  /* A group admin holds no `staff_hotels` rows and still reaches
     everything — `auth_hotel_ids()` accounts for that in the database,
     and this has to account for it here or the owner would read as a
     viewer with no properties. */
  if (scope.isGroupAdmin) return "owner";

  const grant = hotelId
    ? scope.hotels.find((h) => h.hotelId === hotelId)
    : scope.hotels[0];

  if (!grant) return "read_only";

  /* An unknown role is READ_ONLY and it is also a fault worth saying
     out loud. Silently granting the least is right — the alternative is
     granting something nobody chose — but a role the database allows
     and this build has never heard of means the two lists have drifted
     again, and the person it happens to would otherwise just find the
     product mysteriously empty. */
  if (!KNOWN.has(grant.role)) {
    console.error(
      `[session] unknown role "${grant.role}" - this build does not know it. ` +
      `Treating as read-only. The role lists have drifted; see 078.`,
    );
    return "read_only";
  }

  return grant.role as Role;
}

/* "two-step": the password was right and this sign-in still owes the code
   from the authenticator app, or setting one up (D27-396). App.tsx shows
   that screen and nothing else; the server refuses everything else anyway. */
type Status = "starting" | "signed-out" | "signed-in" | "two-step";

interface SessionState {
  status: Status;
  /** What a "two-step" sign-in owes: a code, or setting the app up. */
  twoStep: "code" | "setup" | null;
  scope: ApiScope | null;
  /** Every property this person may READ. */
  hotels: ApiHotel[];
  /** The property in view, by database id. Null until one is chosen. */
  hotelId: string | null;
  error: string | null;
  /** Said on the sign-in screen after a sign-out: changes still waiting. */
  notice: string | null;
  busy: boolean;

  /** `name`: an email, or a user ID (anything without "@", 287). */
  signIn: (name: string, password: string) => Promise<void>;
  /** Sign in with Google (the owner, 8 December; migration 310). */
  signInWithGoogle: () => Promise<void>;
  signInAsDev: (subject: string) => Promise<void>;
  /** `said`: a sentence for the sign-in screen, before anything about held work. */
  signOut: (said?: string) => Promise<void>;
  setHotelId: (id: string) => void;
  /**
   * Re-read identity, scope and every property's BUSINESS DATE.
   *
   * Needed because the night audit MOVES a date. Before this existed,
   * closing a day updated the database and left the whole interface
   * reading the old one: the audit's own success card said "now
   * operating in 26 August" while the header two lines above it still
   * said "Closing 25 August". Nothing was broken; the client had
   * simply never been told.
   */
  refresh: () => Promise<void>;
  /**
   * Re-read every property's date, and nothing else. True when one has
   * MOVED - a day closed on another device. Asked each time a screen is
   * opened (the owner, 28 September).
   */
  refreshDates: () => Promise<boolean>;
  /** Called once at start-up to restore a session Firebase already holds. */
  restore: () => void;
}

/* ══════════════════════════════════════════════════════════════════
   A USER ID INSTEAD OF AN EMAIL (the owner, 2 December; migration 287)

   Firebase signs in by email, so a user ID is an address in a domain
   nobody receives mail at, which the person never sees. ⚠ A COPY of
   USER_ID_DOMAIN in api/src/identity.ts - the server makes the account at
   the same address.
   ══════════════════════════════════════════════════════════════════ */
const USER_ID_DOMAIN = "users.fidatohotels.internal";

/** What Firebase is asked for: an email as typed, or a user ID's address. */
export const signInAddress = (typed: string): string => {
  const value = typed.trim();
  return value.includes("@") ? value : `${value.toLowerCase()}@${USER_ID_DOMAIN}`;
};

/** One sentence for every refusal: a wrong user ID, a wrong email and a
    wrong password read the same, so nobody learns which names are staff. */
export const SIGN_IN_REFUSED = "That user ID or email and that password do not match.";

/* ══════════════════════════════════════════════════════════════════
   THE EMAIL OF SOMEBODY WITH A USER ID (SI-1, the owner, 8 December)

   Their one Firebase account is at the user ID's address, so Firebase
   refuses their email. Then the API is asked: it checks the password on
   that account and answers a token for it (api/src/routes/signInByEmail.ts).
   Null for any refusal; a 429 says to wait, in the server's words.
   ══════════════════════════════════════════════════════════════════ */
async function tokenForEmail(email: string, password: string): Promise<string | null> {
  const res = await fetch(`${await apiBase()}/api/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (res.status === 429) {
    const said = await res.json().catch(() => null) as { error?: string } | null;
    throw new ApiError(429, said?.error ?? SIGN_IN_REFUSED);
  }
  if (!res.ok) return null;
  return ((await res.json()) as { token?: string }).token ?? null;
}

/* SIGN IN WITH GOOGLE (310). Said only after Google itself let the person in,
   so it tells them nothing about anybody's email but their own. */
export const GOOGLE_REFUSED = "This Google account is not linked to anybody at this property. "
  + "Ask your manager to put this email on your record in People.";
export const GOOGLE_FAILED = "Google sign-in did not work. Sign in with your user ID or email and password.";

const isGoogle = (user: User | null | undefined) =>
  user?.providerData.some((p) => p.providerId === "google.com") ?? false;

export const useSession = create<SessionState>()((set, get) => ({
  status: "starting",
  twoStep: null,
  scope: null,
  hotels: [],
  hotelId: null,
  error: null,
  notice: null,
  busy: false,

  signIn: async (name, password) => {
    if (!auth) {
      set({ error: "Firebase is not configured. See .env.example." });
      return;
    }
    set({ busy: true, error: null, notice: null });
    try {
      try {
        await signInWithEmailAndPassword(auth, signInAddress(name), password);
      } catch (refused) {
        /* An email, refused: perhaps somebody with a user ID (SI-1). */
        const token = name.includes("@") ? await tokenForEmail(name, password) : null;
        if (!token) throw refused;
        await signInWithCustomToken(auth, token);
      }
      await load(set);
    } catch (error) {
      /* Firebase distinguishes "no such user" from "wrong password".
         Repeating that distinction back is a way to discover which
         email addresses or user IDs are staff, so all of them read the same. */
      set({
        busy: false,
        status: "signed-out",
        error:
          error instanceof ApiError
            ? error.message
            : SIGN_IN_REFUSED,
      });
    }
  },

  /* A popup; where a popup cannot open (blocked, or a phone's browser), the
     page goes to Google and comes back, and restore() finishes it there. */
  signInWithGoogle: async () => {
    if (!auth) {
      set({ error: "Firebase is not configured. See .env.example." });
      return;
    }
    set({ busy: true, error: null, notice: null });
    const provider = new GoogleAuthProvider();
    /* A shared desk machine: always ask which Google account. */
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-environment") {
        await signInWithRedirect(auth, provider);
        return;
      }
      const closed = code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request";
      set({ busy: false, status: "signed-out", error: closed ? null : GOOGLE_FAILED });
      return;
    }
    try {
      await load(set);
    } catch (error) {
      await firebaseSignOut(auth);
      forgetSession();
      set({
        busy: false,
        status: "signed-out",
        error: error instanceof ApiError && error.status !== 401 ? error.message : GOOGLE_REFUSED,
      });
    }
  },

  signInAsDev: async (subject) => {
    if (!devAuth) return;
    set({ busy: true, error: null, notice: null });
    setDevSubject(subject);
    try {
      await load(set);
    } catch (error) {
      setDevSubject(null);
    forgetSession();
      set({
        busy: false,
        status: "signed-out",
        error: error instanceof Error ? error.message : "Could not sign in.",
      });
    }
  },

  /* ⚠ A SHARED DESK MACHINE (28 September, the release review). Signing out
     left the offline copy of the lists and the remembered session behind,
     so the next person opened on the last one's floor and arrivals. Both go
     here; the lists in memory are the account menu's to clear, the one
     place holding the query client. The OUTBOX STAYS (the owner, 28
     September): unsent changes wait under the name of whoever made them
     and go when that person signs in here again, and they are told so. */
  signOut: async (said) => {
    const me = currentSubject();
    const kept = (await waiting().catch(() => []))
      .filter((e) => !e.subject || e.subject === me).length;
    setDevSubject(null);
    if (auth?.currentUser) await firebaseSignOut(auth);
    forgetSession();
    await queryPersister.removeClient();
    set({
      status: "signed-out", twoStep: null, scope: null, hotels: [], hotelId: null, error: null,
      notice: [said, kept > 0 && `${kept === 1 ? "1 change is" : `${kept} changes are`} kept on this computer `
        + "and will be sent when you sign in here again."].filter(Boolean).join(" ") || null,
    });
  },

  refresh: async () => {
    await load(set);
  },

  /* ⚠ NOT `refresh`: that also puts the session back on its first property.
     Only a date this device already knows, and that has changed, counts -
     an unreachable server or a property it has not seen changes nothing. */
  refreshDates: async () => {
    try {
      const { hotels } = await getSession();
      const was = new Map(get().hotels.map((h) => [h.id, h.businessDate]));
      const moved = hotels.some((h) =>
        h.businessDate && was.has(h.id) && was.get(h.id) !== h.businessDate);
      if (!moved) return false;
      registerBusinessDates(hotels);
      const id = get().hotelId;
      if (id) selectProperty(id);
      selectProperty(useUi.getState().hotelId);
      set({ hotels });
      return true;
    } catch {
      return false;
    }
  },

  setHotelId: (id) => {
    /* Before the id changes, not after. Every screen reads
       BUSINESS_DATE synchronously during the render this triggers,
       and a render between the two would show the new property's
       rooms under the old property's date. */
    selectProperty(id);
    set({ hotelId: id });
  },

  restore: () => {
    /* A dev session left in this tab. Checked before Firebase, because
       the dev path is the one in use when there is no service account. */
    const dev = getDevSubject();
    if (dev) {
      loadOrRecall(set, () => {
        setDevSubject(null);
        set({ status: "signed-out" });
      });
      return;
    }

    /* Without Firebase configured there is nothing to restore, and leaving
       status on "starting" would hang the app on a spinner.

       ⚠ IT DOES NOT SIGN ANYBODY OUT, which is what it used to do. The branch
       below - the one that runs when Firebase IS configured - keeps a session
       that is already signed in; this one threw it away, so the two disagreed
       about the same situation. Nobody saw it because this machine has a real
       Firebase config in its .env and always took the other branch. On a
       machine without one - a fresh clone, and the CI runner - the app wiped
       the session the tests had just set and rendered the sign-in page, and
       fifty screen tests timed out looking for screens behind it
       (18 September, the first CI run). */
    if (!auth) {
      if (get().status !== "signed-in") set({ status: "signed-out" });
      return;
    }
    onAuthStateChanged(auth, (user) => {
      if (!user) {
        if (get().status !== "signed-in") set({ status: "signed-out" });
        return;
      }
      loadOrRecall(set, () => {
        /* Back from Google (a phone's redirect) and not anybody's here:
           out of Firebase too, and said why. */
        if (isGoogle(user) && auth) {
          void firebaseSignOut(auth);
          set({ status: "signed-out", busy: false, error: GOOGLE_REFUSED });
          return;
        }
        set({ status: "signed-out" });
      });
    });
  },
}));


/* ══════════════════════════════════════════════════════════════════
   THE SESSION SURVIVES AN OUTAGE

   `load()` reads identity and scope from the server, and every caller
   used to write `.catch(() => set({ status: "signed-out" }))`. That is
   correct for a 401 and wrong for everything else — and offline,
   EVERYTHING ELSE is what happens.

   The effect was that reloading a page with no connection put the
   clerk on the sign-in screen. Which cannot be completed, because
   signing in also needs the server. Every screen cached for offline
   use, every held change in the outbox, all of it unreachable behind a
   form that could not be filled in.

   Found by stopping the API and pressing reload, which is the only way
   it could have been found: nothing about it fails a typecheck, a test
   or a build.

   SO THE LAST GOOD SESSION IS KEPT. On a network failure it is
   restored and the person stays where they were. On a real 401 it is
   discarded and they are signed out, because that is the server saying
   who they are — the one answer worth believing.

   WHAT IS STORED: their own name, email and which properties they may
   see. Nothing about a guest. It is what "stay signed in" already
   means everywhere else, and it is the signed-in person's own
   identity, which they are looking at anyway. */
const SESSION_KEY = "fidato-last-session";

interface Remembered {
  scope: ApiScope;
  hotels: ApiHotel[];
  at: number;
}

function remember(scope: ApiScope, hotels: ApiHotel[]) {
  try {
    localStorage.setItem(SESSION_KEY,
      JSON.stringify({ scope, hotels, at: Date.now() } satisfies Remembered));
  } catch {
    /* Private window, or storage full. The app works; it just will not
       survive a reload offline. */
  }
}

function recall(): Remembered | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Remembered;
    /* A WEEK. Long enough for any outage a hotel actually has, short
       enough that a machine left in a drawer does not open into
       somebody's account months later. */
    if (Date.now() - r.at > 7 * 24 * 60 * 60 * 1000) return null;
    return r;
  } catch {
    return null;
  }
}

export function forgetSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* Nothing depends on this succeeding. */
  }
}

/** True when the request never arrived, as opposed to being refused.
    `ApiError(0)` is what api.ts raises for a dead line. */
function isNetworkFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

/**
 * What every `restore` path does when `load()` fails.
 *
 * A refusal signs out. A dropped line does not — it puts the person
 * back where they were, with what was true when the line was last up.
 */
function loadOrRecall(
  set: (partial: Partial<SessionState>) => void,
  onSignedOut: () => void,
) {
  void load(set).catch((error: unknown) => {
    if (!isNetworkFailure(error)) {
      forgetSession();
      onSignedOut();
      return;
    }

    const last = recall();
    if (!last) {
      /* Nothing to fall back to — a first run with no connection. */
      onSignedOut();
      return;
    }

    registerBusinessDates(last.hotels);
    const first = last.scope.hotels[0]?.hotelId ?? last.hotels[0]?.id ?? null;
    if (first) selectProperty(first);
    selectProperty(useUi.getState().hotelId);

    set({
      status: "signed-in",
      scope: last.scope,
      hotels: last.hotels,
      hotelId: first,
      busy: false,
      error: null,
    });
  });
}

/** Reads identity and scope from Postgres. The one source for both. */
async function load(set: (partial: Partial<SessionState>) => void) {
  let session: Awaited<ReturnType<typeof getSession>>;
  try {
    session = await getSession();
  } catch (error) {
    /* D27-396: refused because this sign-in owes its second step. Not a
       sign-out - the person stays signed in, on the code screen. Read by
       shape: the error's body is what the server said (api.ts). */
    const e = error as { status?: number; body?: { twoStep?: unknown } };
    const owed = e.body?.twoStep;
    if (e.status === 403 && (owed === "code" || owed === "setup")) {
      set({ status: "two-step", twoStep: owed, busy: false, error: null });
      return;
    }
    throw error;
  }
  const { scope, hotels } = session;

  /* Which property to open in. A group admin has no grants, so fall
     back to the first readable one rather than showing an empty shell. */
  const first = scope.hotels[0]?.hotelId ?? hotels[0]?.id ?? null;

  /* The property's operating day, into the seam, BEFORE status becomes
     "signed-in". App.tsx holds every screen behind a loading state until
     then, so no screen can observe the unset value. */
  registerBusinessDates(hotels);
  if (first) selectProperty(first);
  /* And then onto whatever property the interface is actually showing.
     `useUi.hotelId` holds a CODE and persists across reloads, so it can
     already name a different property than the one `first` picked. */
  selectProperty(useUi.getState().hotelId);

  /* Kept so a reload with no connection lands on the application
     rather than on a sign-in form that cannot be completed. */
  remember(scope, hotels);

  set({ status: "signed-in", twoStep: null, scope, hotels, hotelId: first, busy: false, error: null });
}

/* ── Selectors ───────────────────────────────────────────────────── */

export const useRole = (): Role => {
  const scope = useSession((s) => s.scope);
  const hotels = useSession((s) => s.hotels);
  const chosen = useSession((s) => s.hotelId);
  /* The role at the property IN VIEW (the address's code), as the server
     asks it (roleGate.ts), not the one chosen at sign-in (POS-18, D26-13). */
  const code = useUi((s) => s.hotelId);
  const inView = hotels.find((h) => h.code === code)?.id ?? chosen;
  return scope ? roleFor(scope, inView) : "read_only";
};

export const useCurrentHotel = (): ApiHotel | null => {
  const hotels = useSession((s) => s.hotels);
  const hotelId = useSession((s) => s.hotelId);
  return hotels.find((h) => h.id === hotelId) ?? null;
};

/** The properties this person may WORK IN, not merely read. */
export const useWorkableHotels = (): ApiHotel[] => {
  const hotels = useSession((s) => s.hotels);
  const scope = useSession((s) => s.scope);
  if (!scope) return [];
  if (scope.isGroupAdmin) return hotels;
  const allowed = new Set(scope.hotels.map((h) => h.hotelId));
  return hotels.filter((h) => allowed.has(h.id));
};
