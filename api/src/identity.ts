import { getAuth } from "firebase-admin/auth";
import { firebaseApp } from "./auth.ts";

/* ══════════════════════════════════════════════════════════════════
   MAKING SOMEBODY ABLE TO SIGN IN

   ⚠ THIS IS THE HALF THE SYSTEM NEVER HAD. `POST /admin/staff` wrote a
   Postgres row and stopped. The person then existed in the PMS,
   appeared on the People screen with their role and their property —
   and had no Firebase account, so there was no password anywhere in
   the world that would let them in. The owner found it the ordinary
   way, by adding a demo user and walking to the sign-in page.

   Filling the gap meant `npm run link-staff` in a terminal on the
   Oracle box, after creating the account by hand in the Firebase
   console. That is not a workflow a hotel can run.

   TWO SYSTEMS, ONE PERSON, AND THE JOIN IS `staff.firebase_uid`.
   Firebase answers *who are you*; Postgres answers *what may you do*.
   Neither knows about the other except through that column, so every
   function here ends by handing back a uid for the caller to store —
   and a caller that forgets to store it has created an account nobody
   can reach, which is the same defect one layer along.

   ⚠ AN ACCOUNT MAY ALREADY EXIST. Somebody re-invited, somebody
   created in the console last month, somebody whose staff row was
   deactivated and is coming back. Firebase answers `auth/email-
   already-exists`, and treating that as an error would refuse the most
   ordinary case there is. It is looked up and adopted instead.
   ══════════════════════════════════════════════════════════════════ */

/** The shortest password Firebase itself will accept is six. This asks
    for eight, because the difference costs nothing at the moment
    somebody types it and the alternative is a hotel where every
    terminal password is the property code. */
export const MIN_PASSWORD = 8;

/* D27-243 (5.3): the owner, an Admin and a GM reach the most, so theirs is
   longer. ⚠ A COPY in `src/modules/admin/data/admin.ts` (the forms). */
export const MIN_MANAGER_PASSWORD = 10;
export const MANAGER_ROLES: readonly string[] = ["owner", "admin", "gm"];

/** The shortest password this person may have: 10 for a group
    administrator or anybody holding owner, admin or gm anywhere. */
export const minPasswordFor = (roles: readonly string[], isGroupAdmin = false): number =>
  isGroupAdmin || roles.some((r) => MANAGER_ROLES.includes(r)) ? MIN_MANAGER_PASSWORD : MIN_PASSWORD;

export function passwordProblem(password: string, min = MIN_PASSWORD): string | null {
  if (password.length < min) {
    return `A password is at least ${min} characters. It is typed `
      + "at a terminal in front of guests, so make it something they can "
      + "remember rather than something they will write on the monitor.";
  }
  /* Deliberately not a character-class rule. "Must contain a symbol"
     produces `Akkalkot1!` on every terminal in the group, which is
     worse than a long phrase, and refuses passwords that are fine. */
  if (/^(.)\1+$/.test(password)) {
    return "That is one character repeated. Anything else.";
  }
  return null;
}

export interface AccountResult {
  uid: string;
  /** True when Firebase already knew this address and it was adopted
      rather than created — the ordinary case for a re-invite. */
  existed: boolean;
}

/** D27-296: an address that already has a sign-in account, where adopting it
    is not allowed - a tester is never made by changing somebody's password. */
export class AccountExists extends Error {
  constructor(email: string) {
    super(`${email} already has a sign-in account.`);
    this.name = "AccountExists";
  }
}

/**
 * Creates the Firebase account for an email, or adopts the one that is
 * already there, and sets the password when one is given.
 *
 * `adopt: false` (a person added at a test hotel, D27-296): an account that
 * is already there is refused with AccountExists, untouched.
 *
 * Returns the uid. THE CALLER MUST STORE IT: an account whose uid
 * never reaches `staff.firebase_uid` authenticates fine and resolves
 * to nobody, which looks to the person like an empty application
 * rather than like a fault.
 */
export async function ensureAccount(
  email: string, displayName: string, password?: string,
  options: { adopt?: boolean } = {},
): Promise<AccountResult> {
  const auth = getAuth(firebaseApp());

  try {
    const user = await auth.createUser({
      email,
      displayName,
      ...(password ? { password } : {}),
      /* Not verified. Nobody has clicked anything — this address was
         typed by a manager, and marking it verified would be this
         system asserting something it does not know. */
      emailVerified: false,
    });
    return { uid: user.uid, existed: false };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "auth/email-already-exists") throw e;
    if (options.adopt === false) throw new AccountExists(email);

    /* ⚠ ADOPTED, NOT REFUSED. A person re-invited is the common case;
       so is one whose account was made in the console before this
       endpoint existed. Refusing here would send a manager to a
       terminal on the server, which is the workflow being replaced. */
    const user = await auth.getUserByEmail(email);
    /* Switched back on as well: a person deactivated had their sign-in
       switched off (D27-275), and being added again makes them active. */
    await auth.updateUser(user.uid, { ...(password ? { password } : {}), disabled: false });
    return { uid: user.uid, existed: true };
  }
}

/* ══════════════════════════════════════════════════════════════════
   A USER ID INSTEAD OF AN EMAIL (the owner, 2 December; migration 287)

   Firebase signs in by email, so a user ID `ravi.amr` is the account
   `ravi.amr@users.fidatohotels.internal`. Nobody receives mail there and
   the person never sees it: the sign-in box turns a value without "@" into
   it (`src/lib/session.ts`, ⚠ A COPY of the domain). sending.ts refuses the
   domain, the one door out.
   ══════════════════════════════════════════════════════════════════ */
export const USER_ID_DOMAIN = "users.fidatohotels.internal";

export const addressForUserId = (userId: string): string => `${userId}@${USER_ID_DOMAIN}`;

export const isInternalAddress = (email: string | null | undefined): boolean =>
  (email ?? "").trim().toLowerCase().endsWith(`@${USER_ID_DOMAIN}`);

/** The same shape as 287's check, in a sentence. */
export function userIdProblem(userId: string): string | null {
  return /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/.test(userId) && userId.length >= 3 && userId.length <= 32
    ? null
    : "A user ID is 3 to 32 lowercase letters, digits and dots, starting with a letter "
      + "(a dot never first, last or twice in a row) - like ravi.amr.";
}

/** Moves an account to another sign-in address: a person given a user ID. */
export async function setAccountEmail(uid: string, email: string): Promise<void> {
  await getAuth(firebaseApp()).updateUser(uid, { email });
}

/** Sets the password on an account that already exists. */
export async function setAccountPassword(
  uid: string, password: string,
): Promise<void> {
  await getAuth(firebaseApp()).updateUser(uid, { password });
}

/** Deletes an account this system has just made, when the staff row that was
    to hold its uid was not written (the audit of 2 December): left behind, a
    user ID's account could later be handed to somebody else. Never called on
    an account that was adopted - that one is somebody's. */
export async function deleteAccount(uid: string): Promise<void> {
  await getAuth(firebaseApp()).deleteUser(uid);
}

/** Switches a person's sign-in off or back on (the owner's D27-275 part 4). */
export async function setSignIn(uid: string, on: boolean): Promise<void> {
  await getAuth(firebaseApp()).updateUser(uid, { disabled: !on });
}
