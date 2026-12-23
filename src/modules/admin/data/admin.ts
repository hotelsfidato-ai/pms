import { api, apiBase, authHeaders, ApiError, type HomeScreen, type RoomGrouping } from "@/lib/api";

export type { HomeScreen, RoomGrouping };
import {
  ROLES, ROLE_LABELS, ROLE_DESCRIPTIONS, ASSIGNABLE_ROLES,
  permissionMatrix, type Role,
} from "@/lib/permissions";
import type { AdminResult } from "@/data/repositories/result";
import { write, patch, put, call } from "@/data/repositories/http";

/* ══════════════════════════════════════════════════════════════════
   ADMIN

   Roles and the permission matrix, read through the seam like
   everything else. The matrix is not duplicated here — it is read
   from `src/lib/permissions.ts`, which is the single source (Rule 3).
   ══════════════════════════════════════════════════════════════════ */

export interface RoleSummary {
  role: Role;
  label: string;
  description: string;
  assignable: boolean;
}

export async function listRoles(): Promise<RoleSummary[]> {
  return ROLES.map((role) => ({
    role,
    label: ROLE_LABELS[role],
    description: ROLE_DESCRIPTIONS[role],
    assignable: ASSIGNABLE_ROLES.includes(role),
  }));
}

export async function getMatrix() {
  return permissionMatrix();
}

/* ══════════════════════════════════════════════════════════════════
   THE WRITES

   Everything above reads. Everything below changes something, and all
   of it goes through /api/admin, where two guards run inside Postgres
   before anything happens:

     app.require_group_admin()       WHO is asking
     app.require_provisioning_key()  whether this DEPLOYMENT permits it

   The provisioning key is passed per request and never stored by the
   browser. A key kept in localStorage would make every open tab a
   provisioning session, which is the thing it exists to prevent.
   ══════════════════════════════════════════════════════════════════ */

export interface AdminStaff {
  id: string;
  /** A real address, or null for somebody who signs in with a user ID (287). */
  email: string | null;
  /** What they sign in with instead of an email (287). */
  userId?: string | null;
  name: string;
  /** When they last signed in; null when never, or not for this caller (287). */
  lastSignIn?: string | null;
  /** Null when nobody recorded one. A dash, not an empty string. */
  phone: string | null;
  /** ⚠ FALSE MEANS THEY CANNOT GET IN AT ALL. A staff row with no
      Firebase account appears on every list with a role and a property
      and reaches a sign-in page that will never accept them. Until the
      API created accounts that was every person added through the
      screen, and the only way to find out was to walk to a terminal. */
  canSignIn: boolean;
  isGroupAdmin: boolean;
  isActive: boolean;
  /** Where they start after signing in (087). */
  homeScreen: HomeScreen;
  /** What the signed-in person may do to them - the server's own answers
      (127), so People offers a button only where it will be taken (D22-3). */
  mayEdit: boolean;
  maySwitch: boolean;
  maySetPassword: boolean;
  /** Two-step sign-in on (D27-396) - told only to whoever may switch it off. */
  twoStepOn?: boolean;
  mayTwoStepOff?: boolean;
  /** A Google login joined to them (310). */
  googleToo?: boolean;
  /** `shift`: their shift at that hotel, HH:MM hotel time - an end before
      the start runs past midnight; null when none is set (294). */
  access: { code: string; role: string; shift?: { start: string; end: string } | null }[];
}

/** A property the signed-in person may roster somebody at, and the roles
    they may give there: every property for a group administrator, a GM's
    own for a GM - never Owner or Admin for a GM (D22-2). */
export interface RosterPlace { code: string; name: string; roles: string[] }

export interface PeopleList { staff: AdminStaff[]; rosterAt: RosterPlace[] }

export interface AdminOverview {
  staff: {
    total: number; active: number; admins: number;
    /** Signed in and able to reach nothing. A real state, easily missed. */
    unassigned: number;
  };
  properties: { total: number; rooms: number };
  activity: { day: string; actions: number; people: number }[];
  byTable: { table: string; action: string; count: number }[];
  recent: {
    at: string;
    /** Null when a migration or the loader acted. Shown as a dash. */
    actor: string | null;
    table: string; action: string; hotel: string | null;
  }[];
}



export async function getAdminOverview(): Promise<AdminOverview | null> {
  try {
    return await api<AdminOverview>("/api/admin/overview");
  } catch {
    return null;
  }
}

export async function listAdminStaff(): Promise<AdminStaff[]> {
  return (await listPeople()).staff;
}

/** The People screen's list, with where the signed-in person may roster. */
export async function listPeople(): Promise<PeopleList> {
  try {
    const body = await api<Partial<PeopleList>>("/api/admin/staff");
    return { staff: body.staff ?? [], rosterAt: body.rosterAt ?? [] };
  } catch {
    return { staff: [], rosterAt: [] };
  }
}

export function createProperty(
  input: {
    code: string; name: string; city: string;
    state?: string; gstin?: string;
  },
  key: string,
): Promise<AdminResult<{ code: string; roomTypes: number; next: string }>> {
  return write("/api/admin/hotels", input, key);
}

export function createStaff(
  input: {
    /** A user ID, or an email, or both: with a user ID they sign in with it
        and the email is only kept on their record (287). */
    email?: string; userId?: string; name: string; isGroupAdmin?: boolean;
    /** ⚠ REQUIRED BY THE SERVER, and it refuses without one. Optional
        in this type only because the caller may be an older screen;
        the refusal is the same sentence either way. */
    password?: string;
    /** A general manager adds somebody AT their property: the person is
        created and rostered in one act, and the server refuses a hotel
        they do not run. A group administrator may leave both out and
        grant access separately. */
    hotelCode?: string; role?: string;
  },
  key?: string,
): Promise<AdminResult<{
  id: string; existed: boolean; accountExisted?: boolean;
  /** Added with a user ID: they choose their own at their first sign-in (D23D-4). */
  temporary?: boolean;
}>> {
  /* The key is only needed to mint a GROUP ADMIN — somebody who can
     reach every property. An ordinary clerk does not take one. */
  return write("/api/admin/staff", input, key);
}

/** The shortest the server will take. Kept beside the call rather than
    guessed at in a form: a screen that allowed six and a server that
    demanded eight would refuse after the manager had typed it. */
export const MIN_PASSWORD = 8;

/* D27-243 (5.3): the owner, an Admin and a GM, 10. ⚠ A COPY of
   api/src/identity.ts (minPasswordFor); passwordRules.test.ts holds the server. */
export const MIN_MANAGER_PASSWORD = 10;
export const minPasswordFor = (roles: readonly string[], isGroupAdmin = false): number =>
  isGroupAdmin || roles.some((r) => r === "owner" || r === "admin" || r === "gm")
    ? MIN_MANAGER_PASSWORD : MIN_PASSWORD;

/** Must the signed-in person set a longer password before going on (D27-245)? */
export const getPasswordDue = () =>
  api<{ due: boolean; min: number; temporary?: boolean }>("/api/me/password");

/** Sets or resets somebody's password. Yourself always; a group
    administrator anybody; a property manager anybody rostered at a
    hotel they run — never a group administrator, because that is how a
    manager would become one. The server decides, and says so. */
export function setStaffPassword(
  staffId: string, password: string,
  /** The person's own current one, from the box that must be answered (D18-9). */
  current?: string,
): Promise<AdminResult<{
  linked: boolean; temporary?: boolean;
  /** It was your own, and it ended this sign-in: sign in again (D23D-3). */
  signedOut?: boolean;
}>> {
  return write(`/api/admin/staff/${staffId}/password`, { password, ...(current ? { current } : {}) });
}

export function grantAccess(
  staffId: string, code: string, role: string,
): Promise<AdminResult<{ code: string; role: string }>> {
  return write(`/api/admin/staff/${staffId}/access`, { code, role });
}

/** `warning`: deactivated, but their sign-in could not be switched off (D27-275). */
export function deactivateStaff(
  staffId: string,
): Promise<AdminResult<{ warning?: string }>> {
  return write(`/api/admin/staff/${staffId}/deactivate`, {});
}

/* ══════════════════════════════════════════════════════════════════
   FOUR ENDPOINTS NOTHING COULD REACH

   Found by walking `api/src/routes/admin.ts` (now api/src/modules/admin/admin.ts) against this file on
   9 September. Eleven endpoints exist; seven were called from here.
   The four below were written, tested, and had no path to them:

     PATCH  /admin/hotels/:code          a property's own details
     POST   /admin/hotels/:code/:state   close it, or reopen it
     PATCH  /admin/staff/:id             a person's name or phone
     POST   /admin/staff/:id/reactivate  bring somebody back

   The last one carries this comment in the route file:

       "Deactivating existed; reactivating did not, so a person
        switched off by mistake needed somebody with database access
        to undo it."

   — and the fix for that was itself unreachable. Somebody switched off
   by mistake still needed a database session, for exactly as long as
   the endpoint sat here with no caller.

   This is the sixth instance of the same defect in this project, and
   the reason the reachability gate in `repositories.test.ts` exists.
   That gate watches the FRONTEND seam. It cannot see an API route with
   no caller, which is the gap that let these four sit.
   ══════════════════════════════════════════════════════════════════ */


export interface AdminProperty {
  id: string;
  /** In every URL and every invoice number. It cannot be changed. */
  code: string;
  name: string;
  city: string | null;
  state: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  isActive: boolean;
  rooms: number;
  roomTypes: string[];
  /** Why Close would refuse, said before the button is pressed. */
  checkedIn: number;
  /** A TEST HOTEL's real hotel, by code (D27-296), when this list says so.
      GET /api/hotels says it in any case, and Properties reads both. */
  testOf?: string | null;
}

/* ── Test hotels (the owner's D27-296) ─────────────────────────────
   One per real hotel: a practice copy of its whole setup, inside the live
   system. Made, reset and re-copied by the owner and group administrators
   only - the server refuses anybody else, in a sentence. A reset and a
   re-copy each take the word typed into the dialog, sent as `confirm`, and
   the server checks it too. `call`, not `write`: these answer with their
   own figures and no `ok`. */

/** Makes `realCode`'s test hotel (201 { code, name }; 409 if it has one). */
export function makeTestHotel(realCode: string): Promise<AdminResult<{ code: string; name: string }>> {
  return call(`/api/admin/hotels/${encodeURIComponent(realCode)}/test-hotel`, "POST", {});
}

/** Deletes everything done in a test hotel, keeping its setup and testers. */
export function resetTestHotel(
  testCode: string, confirm: string,
): Promise<AdminResult<{ removed: number }>> {
  return call(`/api/admin/hotels/${encodeURIComponent(testCode)}/test-reset`, "POST", { confirm });
}

/** Deletes the test activity, then copies the real hotel's setup again. */
export function recopyTestHotel(
  testCode: string, confirm: string,
): Promise<AdminResult<{ removed: number; copied: number }>> {
  return call(`/api/admin/hotels/${encodeURIComponent(testCode)}/test-recopy`, "POST", { confirm });
}

/* ── The owner's full reset (D27-342) ──────────────────────────────
   "Clear this hotel and start today", for ONE account: the e-mail in the
   server's settings, never a role. The server asks on every call and
   refuses anybody else in a sentence; `yours` only decides whether the
   button is drawn. The count is the database's own dry run - the one
   reset-property.ts prints - and the clear takes the hotel's code typed. */
export interface OwnerResetCount {
  code: string;
  name: string;
  businessDate: string;
  /** What would go, by table: only the tables with something in them. */
  tables: Record<string, number>;
  /** Guests with no stay at any other hotel, who go too. */
  guests: number;
  /** The guests' ID photos in Google Drive, deleted after the clear (D27-379). */
  idPhotos: number;
  /** Why it would be refused (a test hotel, a guest checked in); null if not. */
  refusal: string | null;
}
export interface OwnerResetDone {
  removed: number;
  rooms: number;
  businessDate: string;
  backup: { file: string; copiedOff: boolean };
  /** What Drive did with the ID photos, after the clear: counts only. */
  idPhotos: { deleted: number; notDeleted: number };
}

/** Whether the signed-in person is the one the server names. False on any doubt. */
export async function ownerResetIsMine(): Promise<boolean> {
  try {
    return (await api<{ yours: boolean }>("/api/admin/owner-reset")).yours;
  } catch {
    return false;
  }
}

export function ownerResetCount(code: string): Promise<AdminResult<OwnerResetCount>> {
  return call(`/api/admin/hotels/${encodeURIComponent(code)}/owner-reset`, "GET");
}

/** Backs up, then clears `code` and puts it on today. `confirm` is the code as typed. */
export function ownerReset(code: string, confirm: string): Promise<AdminResult<OwnerResetDone>> {
  return call(`/api/admin/hotels/${encodeURIComponent(code)}/owner-reset`, "POST", { confirm });
}

/** ⚠ EVERY PROPERTY, CLOSED ONES INCLUDED. `listProperties()` reads
    `/api/hotels`, which ends `where is_active` — so a closed property
    is invisible to it and Reopen would have nothing to act on. Group
    admins only: it carries the GSTIN of every property in the group. */
export async function listAdminProperties(): Promise<AdminProperty[]> {
  try {
    const body = await api<{ hotels: AdminProperty[] }>("/api/admin/hotels");
    return body.hotels;
  } catch {
    /* Not an error worth a screen: a clerk who cannot see this list
       sees the ordinary property cards instead. */
    return [];
  }
}

export interface PropertyTeamMember {
  id: string;
  name: string;
  email: string | null;
  userId?: string | null;
  /** Their role AT THIS PROPERTY. Somebody who also works elsewhere
      appears here once, with the role they hold here. */
  role: string;
  isActive: boolean;
  canSignIn: boolean;
  isGroupAdmin: boolean;
  /** Where they start after signing in (087). */
  homeScreen: HomeScreen;
}

/** The hotel's profile (D27-214, migration 168). Null is "nobody has said":
    a dash on the screen. PAN, the reservations phone and the website are
    stored and printed on no document. */
export interface PropertyProfile {
  addressLine2: string | null;
  pin: string | null;
  website: string | null;
  pan: string | null;
  /** The name on the GST certificate (296): the tax invoice's supplier when set. */
  legalName: string | null;
  reservationsPhone: string | null;
  propertyType: string | null;
  starRating: number | null;
  latitude: string | null;
  longitude: string | null;
  /** Printed on the booking voucher as "Contact" (D27-215). */
  reservationsContact: string | null;
}

/** The owner's list (D27-214): the stored word and what people read. */
export const PROPERTY_TYPES: [string, string][] = [
  ["hotel", "Hotel"], ["resort", "Resort"], ["boutique_hotel", "Boutique hotel"],
  ["heritage_hotel", "Heritage hotel"], ["homestay", "Homestay"], ["villa", "Villa"],
  ["serviced_apartment", "Serviced apartment"], ["guest_house", "Guest house"], ["other", "Other"],
];

export interface PropertyDetail {
  /** `fssaiNumber`: the hotel's 14-digit FSSAI licence (A16), null until typed. */
  property: AdminProperty & PropertyProfile & {
    fssaiNumber: string | null;
    /** The hotel's house policies, in the order the voucher prints them (D27-215). */
    housePolicies: string[];
  };
  staff: PropertyTeamMember[];
  /** What THIS caller may hand out HERE. An owner sees every role; a
      general manager sees everything but `owner`. Sent by the server so
      the picker offers exactly what it will accept, rather than
      offering everything and refusing afterwards. */
  grantableRoles: string[];
}

/** A16 (the owner, 26 September): the hotel's FSSAI licence number, typed
    by the owner, an administrator or the GM. Blank clears it. */
export function setFssai(code: string, fssai: string): Promise<AdminResult<{ fssaiNumber: string | null }>> {
  return put(`/api/hotels/${code}/fssai`, { fssai });
}

/** One property, for whoever runs it.

    ⚠ NOT `listAdminProperties()` FILTERED. That endpoint is group-admin
    only, because it carries the GSTIN and contact details of every
    property in the group — which migration 031 exists to stop leaking
    to a clerk at one hotel. A general manager needs the same detail for
    THEIR hotel and must not get it for anybody else's, so the scope is
    the hotel rather than the caller's rank. */
export async function getPropertyDetail(
  code: string,
): Promise<PropertyDetail | null> {
  try {
    return await api<PropertyDetail>(`/api/admin/hotels/${code}`);
  } catch {
    /* Not an error worth a screen: somebody who does not run this
       property simply does not get its detail. */
    return null;
  }
}

/** A property's own details. NOT its code — that appears in every URL
    and every invoice number this property has ever issued, and the
    route refuses to change it for the same reason.

    The profile's fields (D27-214): sent blank, a field is CLEARED; not
    sent, it is left alone. The seven older ones keep what they had. */
export function amendProperty(
  code: string,
  input: {
    name?: string; city?: string; state?: string; gstin?: string;
    phone?: string; email?: string; addressLine?: string;
  } & { [K in keyof PropertyProfile]?: string } & {
    /** One policy a line; blank lines are dropped by the server. */
    housePolicies?: string[];
  },
): Promise<AdminResult> {
  return patch(`/api/admin/hotels/${code}`, input);
}

/** A hotel's bank details (D27-215): printed on its booking voucher when set.
    Seen and changed by whoever manages that hotel; anybody else is refused. */
export interface BankDetails {
  accountName: string;
  accountNumber: string;
  bankName: string;
  branch: string | null;
  ifsc: string;
  upi: string | null;
  changedAt: string;
  changedBy: string | null;
}

export async function getBankDetails(code: string): Promise<BankDetails | null> {
  return (await api<{ bank: BankDetails | null }>(`/api/hotels/${code}/bank-details`)).bank;
}

export function setBankDetails(code: string, input: {
  accountName: string; accountNumber: string; bankName: string; branch: string; ifsc: string; upi: string;
}): Promise<AdminResult> {
  return put(`/api/hotels/${code}/bank-details`, input);
}

export function removeBankDetails(code: string): Promise<AdminResult> {
  return call(`/api/hotels/${code}/bank-details`, "DELETE");
}

/** Closing refuses while anybody is still checked in — a closed
    property leaves a folio nobody can reach. The refusal names how
    many, and the server is what decides. */
export function setPropertyOpen(
  code: string, open: boolean,
): Promise<AdminResult> {
  return write(`/api/admin/hotels/${code}/${open ? "reopen" : "close"}`, {});
}

/** A person's name or phone, or a user ID to sign in with (287). Not their
    email: the route does not accept a change to it. */
export function amendStaff(
  staffId: string, input: { fullName?: string; phone?: string; userId?: string },
): Promise<AdminResult> {
  return patch(`/api/admin/staff/${staffId}`, input);
}

/** Switched off by mistake, or back from leave. May answer with a
    WARNING rather than a refusal: active with no sign-in account
    linked reaches a page that accepts nothing, and that is worth
    saying at the moment it becomes true. */
export function reactivateStaff(
  staffId: string,
): Promise<AdminResult<{ warning?: string }>> {
  return write(`/api/admin/staff/${staffId}/reactivate`, {});
}

export async function revokeAccess(
  staffId: string, code: string,
): Promise<AdminResult> {
  try {
    await api(`/api/admin/staff/${staffId}/access/${code}`,
      { method: "DELETE" });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const payload = error.body as { reason?: string } | undefined;
      return { ok: false, reason: payload?.reason ?? error.message };
    }
    throw error;
  }
}

/* ══════════════════════════════════════════════════════════════════
   THE FIRST SCREEN AFTER SIGN-IN (087)

   The owner's decision of 14 September: the GM sets it for each of
   their staff, and each person can change their own. Dashboard, Rooms
   or Calendar. The Room type / Floor grouping travels with it, per
   person, so it is the same answer on the desk terminal and a phone.
   ══════════════════════════════════════════════════════════════════ */


/** The GM (or an admin) setting where somebody starts. */
/** Sets their shift at a hotel, or clears it with nulls (the owner, 4
    December): whoever may edit that roster line. */
export function setShift(
  staffId: string, code: string, start: string | null, end: string | null,
): Promise<AdminResult<{ start: string | null; end: string | null }>> {
  return put(`/api/admin/staff/${staffId}/access/${code}/shift`, { start, end });
}

export function setHomeScreen(
  staffId: string, homeScreen: HomeScreen,
): Promise<AdminResult<{ homeScreen: HomeScreen }>> {
  return put(`/api/admin/staff/${staffId}/home-screen`, { homeScreen });
}

/** Somebody's sign-ins, 90 days: when and on what device (D27-243 5.4). The
    owner reads anybody's; an Admin the people at their hotel. */
export interface SignIn {
  id: string; at: string; device: string | null;
  /** Null while that device is still signed in (D27-255). */
  signedOutAt: string | null; signedOutBy: string | null;
}
export const listSignIns = (staffId: string) =>
  api<{ signIns: SignIn[] }>(`/api/admin/staff/${staffId}/sign-ins`);

/** Sign out the device of one sign-in (D27-255). The password still works. */
export const signOutDevice = (signInId: string): Promise<AdminResult<{ ok: true }>> =>
  write(`/api/admin/sign-ins/${signInId}/sign-out`, {});

/* ── Two-step sign-in (D27-396) ─────────────────────────────────── */

/** Where the signed-in person stands: off, passed for this sign-in, a code
    owed, or setting it up owed (their role needs it). */
export interface TwoStep {
  state: "off" | "passed" | "code" | "setup";
  on: boolean;
  recoveryLeft: number | null;
  /** The group's setting: required for the owner, Admins, GMs and Accountants. */
  required: boolean;
}
export const getTwoStep = () => api<TwoStep>("/api/me/two-step");
/** A new key for the authenticator app, as text and as a QR code's link. */
export const startTwoStep = (): Promise<AdminResult<{ key: string; uri: string }>> =>
  write("/api/me/two-step/setup", {});
/** A code from the app, or a recovery code. The first right one turns it on
    and hands back ten recovery codes, once. */
export const sendTwoStepCode = (
  code: string,
): Promise<AdminResult<{ recoveryLeft: number; recoveryCodes?: string[] }>> =>
  write("/api/me/two-step", { code });
export const switchTwoStepOff = (staffId: string, reason: string): Promise<AdminResult<{ ok: true }>> =>
  write(`/api/admin/staff/${staffId}/two-step/off`, { reason });
export const setTwoStepRequired = (required: boolean): Promise<AdminResult<{ required: boolean }>> =>
  put("/api/admin/two-step-required", { required });

/* ── A person's own record (304, the owner's answers of 6 December) ── */

export interface StaffRecordFields {
  dateOfBirth: string | null; address: string | null; designation: string | null;
  joiningDate: string | null; emergencyName: string | null; emergencyRelation: string | null;
  emergencyPhone: string | null;
  /** aadhaar, pan, passport, driving_licence, voter or other. */
  idType: string | null;
  /** For Aadhaar, its last four digits: the server keeps no more. */
  idNumber: string | null;
}
export interface StaffRecord {
  id: string; name: string;
  /** The server's answer: their manager or the owner. Never the person themselves. */
  mayEdit: boolean;
  /** One of the properties they work at keeps ID photos (idPhotos.ts). */
  photosOffered: boolean;
  record: StaffRecordFields & { hasPhoto: boolean; idPhotoSides: string[] | null };
}

export const getStaffRecord = (staffId: string) =>
  api<StaffRecord>(`/api/admin/staff/${staffId}/record`);

export const saveStaffRecord = (staffId: string, fields: StaffRecordFields): Promise<AdminResult> =>
  put(`/api/admin/staff/${staffId}/record`, fields);

export type StaffPhotoKind = "photo" | "id-photo";

/** The photos back, decrypted on the server for this one request. */
export const getStaffPhotos = (staffId: string, kind: StaffPhotoKind) =>
  api<{ photos: { side: string; image: string }[] }>(`/api/admin/staff/${staffId}/record/${kind}`);

/** A photo of them, or of their ID (front, and back if it has one). A form
    upload: `api()` sends JSON only. `masked`: an Aadhaar's first 8 digits
    are covered - the server keeps no other. */
export async function addStaffPhoto(
  staffId: string, kind: StaffPhotoKind, front: Blob, back: Blob | null, masked = false,
): Promise<AdminResult> {
  const form = new FormData();
  form.append("front", front, "front");
  if (back) form.append("back", back, "back");
  if (masked) form.append("masked", "yes");
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(`${await apiBase()}/api/admin/staff/${staffId}/record/${kind}`,
      { method: "POST", headers, body: form });
    const body = (await res.json().catch(() => null)) as { reason?: string } | null;
    return res.ok ? { ok: true } : { ok: false, reason: body?.reason ?? `Not kept (${res.status}).` };
  } catch {
    return { ok: false, reason: "Could not reach the server. Try again when you are connected." };
  }
}
