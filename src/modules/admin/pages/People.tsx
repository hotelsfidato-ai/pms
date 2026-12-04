import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, X, ShieldCheck, Building2, Info, Clock } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  ASSIGNABLE_ROLES, ROLE_LABELS, type Role,
} from "@/lib/permissions";
import {
  Page, PageHeader, Card, CardBody, Button, Skeleton, EmptyState,
  Dialog, DialogContent, Field, fieldProps, Input, NativeSelect,
  StatusPill, toast, Segmented, Switch,
} from "@/components/ui";
import { listPeople, createStaff, grantAccess, revokeAccess, deactivateStaff, amendStaff, reactivateStaff, setStaffPassword, setHomeScreen, setShift, minPasswordFor, type AdminStaff, type HomeScreen, type RosterPlace } from "@/modules/admin/data/admin";
import { useSession, useRole } from "@/lib/session";
import { useUi } from "@/lib/ui";
import { dateTime } from "@/lib/format";
import type { ApiHotel } from "@/lib/api";
import { hotelLabel, isTestHotel, useTestCodes } from "@/lib/testHotel";
import { TestTag } from "@/components/app/TestHotel";
import { HOME_SCREENS } from "@/lib/homeScreen";
import { ConfirmRemoveAccess } from "@/modules/admin/flows/ConfirmRemoveAccess";
import { TwoStepOffDialog } from "@/modules/admin/components/TwoStep";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* ══════════════════════════════════════════════════════════════════
   THE PEOPLE WHO WORK HERE

   The endpoints behind this screen have existed since the admin work
   and were reachable only from a development-only console — so the
   owner, who has to put their own staff into the system, could not.
   That is the same hole room types had, and the front desk's hours:
   a feature is not built until the people it is for can reach it.

   HOW SOMEBODY ACTUALLY SIGNS IN. Adding a person here does not create
   a password. It records that this email address is a member of staff;
   `auth.ts` links the Firebase account to the row on the first
   sign-in, by matching the address. So the address has to be the one
   they will sign in with, and getting it wrong is the whole failure
   mode — hence it is the first thing the form asks for and the thing
   the hint talks about.

   ACCESS IS PER PROPERTY, NEVER GLOBAL. A clerk at Akkalkot has a row
   for Akkalkot; that is what RLS reads, and it is why they cannot see
   another hotel's guests. A GROUP ADMIN skips all of it and can reach
   everything, which is why minting one takes the provisioning key and
   this screen cannot do it on its own.

   NOBODY IS DELETED. The audit log names people, and a deleted row
   turns every entry it appears in into an orphan. Deactivating stops
   the sign-in and keeps the history readable.
   ══════════════════════════════════════════════════════════════════ */

/* ⚠ THIS WAS A THIRD LIST OF ROLES, WITH ITS OWN LABELS.
   `permissions.ts` had one, `staff_hotels_role_valid` had another, and
   this picker had a third — eight roles, its own words ("Restaurant",
   "Accounts", "Read only"), and no `admin`, `hotel_manager`,
   `kitchen_manager` or `chef` at all. So four of the twelve roles the
   database accepts could not be chosen from the screen that exists to
   choose them.

   Same fault, one level down, and found the same way: by opening the
   picker and reading what was in it.

   ONE LIST NOW. `ASSIGNABLE_ROLES` and `ROLE_LABELS` come from
   permissions.ts, which `api/test/roles.test.ts` holds equal to
   `app.assignable_roles()`. A role added anywhere appears here without
   anybody remembering to add it.

   The sentence under each one stays here, because it describes the job
   to somebody choosing it rather than defining the role — and a role
   with no sentence yet says so plainly instead of showing a blank. */
const ROLE_WHAT: Partial<Record<Role, string>> = {
  owner:           "Every property, and the settings that govern them",
  admin:           "Runs the system day to day, including accounts",
  gm:              "Everything at this property, and the night audit",
  hotel_manager:   "The property day to day, without the money decisions",
  front_desk:      "Bookings, check-in, bills, the cash drawer",
  housekeeping:    "Room status and work orders",
  kitchen_manager: "The pass and the menu",
  chef:            "The pass - moves dishes along, touches no money",
  pos:             "Orders, KOTs, bills and payment; the restaurant's day end",
  bar:             "The waiter's work, on the bar's menu only",
  stores:          "Stock, receiving and issues. Raises purchases",
  finance:         "Invoices, the city ledger and the reports",
  read_only:       "Can look, cannot change anything",
};

const ROLES: { value: Role; label: string; what: string }[] =
  ASSIGNABLE_ROLES.map((value) => ({
    value,
    label: ROLE_LABELS[value],
    what: ROLE_WHAT[value] ?? "No description written for this role yet.",
  }));

const roleLabel = (r: string) =>
  ROLES.find((x) => x.value === r)?.label ?? r;

/** The test hotels a group administrator may put somebody in: the server's
    roster places that are test hotels, and any test hotel the session knows
    that the roster does not list yet, with its real hotel's roles. */
function testPlacesOf(rosterAt: RosterPlace[], hotels: ApiHotel[]): RosterPlace[] {
  const tests = hotels.filter(isTestHotel);
  const out = rosterAt.filter((p) => tests.some((h) => h.code === p.code));
  for (const h of tests) {
    if (out.some((p) => p.code === h.code)) continue;
    const real = rosterAt.find((p) => p.code === h.testOf);
    if (real) out.push({ code: h.code, name: h.name, roles: real.roles });
  }
  return out;
}

/* ⚠ THE GM'S TOO, SINCE 22 SEPTEMBER (D22-3): "People works for the GM, for
   their own hotel only". Every button below asks what the SERVER said this
   person may do to that one (`mayEdit`, `maySwitch`, `maySetPassword`), and
   the property and role pickers offer only `rosterAt` - the hotels the
   signed-in person runs, with the roles they may give there. A GM adds
   somebody AT their hotel, in one act; "Add somebody" used to send no
   property at all and was refused "Only a group administrator may
   provision a property." */
/* The people listed, in a file (D27-383 item 1): each with where they work and as what. */
const PERSON_EXPORT: ExportColumn<AdminStaff>[] = [
  { label: "Name", value: (s) => s.name },
  { label: "User ID", value: (s) => s.userId ?? null },
  { label: "Email", value: (s) => s.email },
  { label: "Phone", value: (s) => s.phone },
  { label: "Every property", value: (s) => (s.isGroupAdmin ? "Yes" : "No") },
  { label: "Works at", value: (s) => s.access.map((a) => `${a.code} ${ROLE_LABELS[a.role as Role] ?? a.role}`).join(", ") },
  { label: "Can sign in", value: (s) => (s.canSignIn ? "Yes" : "No") },
  { label: "Active", value: (s) => (s.isActive ? "Yes" : "Switched off") },
];

export default function PeoplePage() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [granting, setGranting] = useState<AdminStaff | null>(null);
  /* D27-243 (5.2): the people switched off, on their own. */
  const [showing, setShowing] = useState<"all" | "off">("all");
  const groupAdmin = useSession((s) => s.scope?.isGroupAdmin ?? false);
  /* THE PROPERTY IN VIEW (the owner, 2 December): who can sign in HERE, and
     nobody from another property. The owner and an Admin may also see the
     whole group's list, labelled as such. */
  const here = useUi((s) => s.hotelId);
  const role = useRole();
  const mayGroup = role === "owner" || role === "admin";
  const [view, setView] = useState<"here" | "group">("here");
  const group = mayGroup && view === "group";

  const staff = useQuery({
    queryKey: ["people"],
    queryFn: () => listPeople(),
  });

  const refresh = () => { void qc.invalidateQueries({ queryKey: ["people"] }); };

  const rows = staff.data?.staff ?? [];
  /* TEST HOTELS (the owner's D27-296 (6), (10)): only a group administrator
     puts somebody in one, so only theirs are offered, each with TEST; for
     anybody else the places are the real hotels, as before. Which places
     are test hotels is GET /api/hotels's `testOf`. */
  const testCodes = useTestCodes();
  const sessionHotels = useSession((s) => s.hotels);
  const rosterAt = staff.data?.rosterAt ?? [];
  const realPlaces = rosterAt.filter((p) => !testCodes.has(p.code));
  const testPlaces = groupAdmin ? testPlacesOf(rosterAt, sessionHotels) : [];
  const places = [...realPlaces, ...testPlaces];
  const active = rows.filter((s) => s.isActive);
  const switchedOff = rows.length - active.length;
  const listed = showing === "off" ? rows.filter((s) => !s.isActive) : rows;
  /* At this property: rostered here, or a group administrator (who reaches
     every property, this one with them). */
  const atHere = rows.filter((s) => s.isGroupAdmin || s.access.some((a) => a.code === here));
  const canSignInHere = atHere.filter((s) => s.isActive && s.canSignIn);
  const noLoginHere = atHere.filter((s) => s.isActive && !s.canSignIn);
  const offHere = atHere.filter((s) => !s.isActive);
  const card = (s: AdminStaff) => (
    <PersonCard key={s.id} person={s} places={places} testCodes={testCodes}
                onGrant={() => setGranting(s)} onChanged={refresh} />
  );
  /* A group administrator may add somebody with no property yet; anybody
     else adds them AT a property they run, or not at all. */
  const mayAdd = groupAdmin || places.length > 0;

  /* Signed in and able to reach nothing. A real state and an easy one
     to create — add somebody, get called away before granting them a
     property — and it looks to them like the software is broken. */
  const stranded = active.filter(
    (s) => !s.isGroupAdmin && s.access.length === 0);

  return (
    <Page>
      <PageHeader
        title="People"
        description={
          (rows.length === 0
            ? "Nobody yet."
            : `${active.length} active · `
              + `${active.filter((s) => s.isGroupAdmin).length} can reach every property`)
          + (staff.data && !mayAdd
            ? ". Adding somebody is for a group administrator, or a property's general manager or Admin."
            : "")
        }
        actions={<>
          <ExportButtons screen="people" rows={staff.data ? (group ? listed : atHere) : undefined}
            columns={PERSON_EXPORT}
            facts={[["Showing", group ? (showing === "off" ? "switched off" : "every property") : here]]} />
          <Button variant="primary" disabled={!mayAdd}
                  onClick={() => setAdding(true)}>
            <UserPlus className="size-4" /> Add somebody
          </Button>
        </>}
      />

      {stranded.length > 0 && (
        /* The warning wash on the brand's yellow steps (it was stock
           Tailwind amber), 20px above the list. */
        <Card className="mb-5 border-brand-yellow-100 bg-brand-yellow-50">
          <CardBody>
            <p className="text-sm text-ink-900 leading-relaxed">
              <span className="font-medium">
                {stranded.length === 1 ? "One person can" : `${stranded.length} people can`} sign in and see nothing
              </span>
              {" - "}
              {stranded.map((s) => s.name).join(", ")}
              {". "}
              Give them a property below. Until then the app opens empty
              for them, which reads as a fault rather than a setting.
            </p>
          </CardBody>
        </Card>
      )}

      {staff.isLoading ? (
        <Skeleton className="h-64" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Nobody has been added"
          description={
            "Add the people who work here with the email address they will "
            + "sign in with. Access is given per property, so somebody at one "
            + "hotel never sees another's guests."
          }
          action={mayAdd
            ? <Button onClick={() => setAdding(true)}>Add the first</Button>
            : undefined}
        />
      ) : (
        <>
        {mayGroup && (
          <Segmented className="mb-3" value={view} onChange={setView}
                     options={[{ value: "here", label: `At ${here}` },
                               { value: "group", label: "Every property" }]} />
        )}
        {group ? (
          <>
          <h2 className="text-md font-semibold text-ink-900 mb-2">Everybody in the group</h2>
          {switchedOff > 0 && (
            <Segmented className="mb-3" value={showing} onChange={setShowing}
                       options={[{ value: "all", label: "Everybody" },
                                 { value: "off", label: `Switched off (${switchedOff})` }]} />
          )}
          <ul className="space-y-3">{listed.map(card)}</ul>
          </>
        ) : (
          <>
          <h2 className="text-md font-semibold text-ink-900 mb-2">
            Can sign in here <span className="text-grey-500 font-normal tabular">{canSignInHere.length}</span>
          </h2>
          {canSignInHere.length === 0
            ? <p className="text-sm text-grey-500">- nobody can sign in at {here} yet</p>
            : <ul className="space-y-3">{canSignInHere.map(card)}</ul>}
          {/* At no property at all: not from another one, and waiting for
              this one (the warning above names them). */}
          {stranded.length > 0 && (
            <>
            <h2 className="text-md font-semibold text-ink-900 mt-5 mb-2">No property yet</h2>
            <ul className="space-y-3">{stranded.map(card)}</ul>
            </>
          )}
          {noLoginHere.length > 0 && (
            <Fold title={`Without a login (${noLoginHere.length})`}>
              <ul className="space-y-3">{noLoginHere.map(card)}</ul>
            </Fold>
          )}
          {offHere.length > 0 && (
            <Fold title={`Switched off (${offHere.length})`}>
              <ul className="space-y-3">{offHere.map(card)}</ul>
            </Fold>
          )}
          </>
        )}
        </>
      )}

      <p className="flex items-start gap-2 text-sm text-grey-500 mt-3 leading-relaxed">
        <Info className="size-3.5 shrink-0 mt-0.5" />
        <span>
          {/* ⚠ THIS SAID "ADDING SOMEBODY HERE DOES NOT SET A PASSWORD"
              and was true until 9 September. The dialog carried the same
              claim in different words and I corrected that one; this
              copy survived, because I fixed the sentence I was editing
              rather than searching for what else asserted it. Found by
              opening the screen. Two places said one thing, which is
              this project's most expensive shape. */}
          Adding somebody creates their sign-in account and sets the password
          you give. Tell them their user ID and the password - nothing is
          emailed. Somebody added with only an email signs in with that email.
        </span>
      </p>

      {adding && (
        <AddPersonDialog open places={realPlaces} placeRequired={!groupAdmin} here={here}
                         testPlaces={groupAdmin ? testPlaces : null}
                         onOpenChange={(o) => { if (!o) setAdding(false); }}
                         onAdded={() => { setAdding(false); refresh(); }} />
      )}
      {granting && (
        <GrantDialog person={granting} open places={places} testCodes={testCodes}
                     onOpenChange={(o) => { if (!o) setGranting(null); }}
                     onGranted={() => { setGranting(null); refresh(); }} />
      )}
    </Page>
  );
}

/* ── One person, and what they can reach ──────────────────────────── */

function PersonCard({ person, places, testCodes, onGrant, onChanged }: {
  person: AdminStaff; places: RosterPlace[];
  /** Test hotels' codes: their chips carry TEST (D27-296). */
  testCodes: Set<string>;
  onGrant: () => void; onChanged: () => void;
}) {
  /* A property of theirs the signed-in person runs, in a role they could
     give there - the only chips they may take away (the owner, 24
     September: nobody removes somebody above them). */
  const me = useSession((s) => s.scope?.staffId);
  const mayTake = (a: { code: string; role: string }) =>
    person.id !== me   // never your own (D24-19); the server refuses it
    && places.some((p) => p.code === a.code && p.roles.includes(a.role));
  const mayGrant = !person.isGroupAdmin
    && places.some((p) => !person.access.some((a) => a.code === p.code));
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState(false);
  /* D27-396: two-step switched off for them (a lost phone), with a reason. */
  const [twoStepOff, setTwoStepOff] = useState(false);
  /* D27-117: the ✕ asks first. */
  const [taking, setTaking] = useState<string | null>(null);
  /* Their shift at one hotel (the owner, 4 December). */
  const [shiftAt, setShiftAt] = useState<AdminStaff["access"][number] | null>(null);

  const bringBack = async () => {
    if (busy) return;
    setBusy(true);
    const res = await reactivateStaff(person.id);
    setBusy(false);
    if (!res.ok) return toast.error("Not reactivated", res.reason);
    /* ⚠ THE WARNING IS SHOWN, NOT SWALLOWED. Active with no sign-in
       account linked reaches a page that accepts nothing, and the
       server says so at the moment it becomes true. A toast that only
       said "done" would send somebody to a broken morning. */
    if (res.warning) toast.error(`${person.name} is active again`, res.warning);
    else toast.success(`${person.name} can sign in again`);
    onChanged();
  };

  const revoke = async (code: string) => {
    const res = await revokeAccess(person.id, code);
    setTaking(null);
    if (!res.ok) return toast.error("Not removed", res.reason);
    toast.success(`${person.name} no longer works at ${code}`);
    onChanged();
  };

  const deactivate = async () => {
    if (busy) return;
    setBusy(true);
    const res = await deactivateStaff(person.id);
    setBusy(false);
    if (!res.ok) return toast.error("Not deactivated", res.reason);
    /* Shown, not swallowed: their sign-in may still be on (D27-275). */
    if (res.warning) toast.error(`${person.name} is deactivated`, res.warning);
    else toast.success(
      `${person.name} can no longer sign in`,
      "Their name stays on everything they did - the audit log would be "
      + "unreadable without it.");
    onChanged();
  };

  return (
    <li>
      {taking && (
        <ConfirmRemoveAccess name={person.name} code={taking}
                             onCancel={() => setTaking(null)}
                             onRemove={() => revoke(taking)} />
      )}
      <Card className={cn(!person.isActive && "opacity-60")}>
        <CardBody className="space-y-3">
          <div className="flex items-start gap-x-3 gap-y-2 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <p className="text-base font-medium text-ink-900">
                  {person.name}
                </p>
                {person.isGroupAdmin && (
                  <StatusPill tone="warning">
                    <ShieldCheck className="size-3" /> Every property
                  </StatusPill>
                )}
                {!person.isActive && (
                  <StatusPill tone="neutral">Switched off</StatusPill>
                )}
                {/* ⚠ TWO DIFFERENT THINGS WORE ONE LABEL. "Cannot sign
                    in" meant `is_active = false` — somebody deliberately
                    switched off. It said nothing about the person who is
                    active, rostered, and has no Firebase account at all,
                    which until today was EVERY person added through this
                    screen. They are the ones who walk to a terminal and
                    find out. */}
                {person.isActive && !person.canSignIn && (
                  <StatusPill tone="danger">No password yet</StatusPill>
                )}
                {person.twoStepOn && <StatusPill tone="success">Two-step on</StatusPill>}
              </div>
              <p className="text-sm text-grey-500 truncate">
                {person.userId
                  ? <><span className="text-ink-900">{person.userId}</span>{person.email ? ` · ${person.email}` : ""}</>
                  : person.email}
              </p>
              {person.isActive && person.canSignIn && person.lastSignIn !== undefined && (
                <p className="text-sm text-grey-500">
                  {person.lastSignIn ? `Last signed in ${dateTime(person.lastSignIn)}` : "Not signed in yet"}
                </p>
              )}
            </div>

            {person.isActive ? (
              <div className="flex gap-2 flex-wrap">
                {mayGrant && (
                  <Button variant="secondary" onClick={onGrant}>
                    <Building2 className="size-4" /> Give a property
                  </Button>
                )}
                {person.maySetPassword && (
                  <Button variant="ghost"
                          onClick={() => setPassword(true)}>
                    {person.canSignIn ? "Password" : "Set a password"}
                  </Button>
                )}
                {person.mayEdit && (
                  <Button variant="ghost"
                          onClick={() => setEditing(true)}>
                    Edit
                  </Button>
                )}
                {person.mayTwoStepOff && (
                  <Button variant="ghost" onClick={() => setTwoStepOff(true)}>
                    Two-step off
                  </Button>
                )}
                {person.maySwitch && (
                  <Button variant="secondary" disabled={busy}
                          onClick={() => void deactivate()}>
                    {busy ? "…" : "Deactivate"}
                  </Button>
                )}
              </div>
            ) : !person.maySwitch ? null : (
              /* ⚠ THE ENDPOINT FOR THIS HAS EXISTED SINCE THE ADMIN
                 WORK AND HAD NO BUTTON. Its own comment in the route
                 file says reactivating was added because "a person
                 switched off by mistake needed somebody with database
                 access to undo it" — and then the fix was itself
                 unreachable, so they still did. */
              <Button variant="secondary" disabled={busy}
                      onClick={() => void bringBack()}>
                {busy ? "…" : "Bring them back"}
              </Button>
            )}
          </div>

          {person.isGroupAdmin ? (
            <p className="text-sm text-grey-600 leading-relaxed">
              A group administrator reaches every property, including ones
              added later. Property grants do not apply to them.
            </p>
          ) : person.isActive && !person.canSignIn ? (
            /* Said here rather than left to be discovered. The pill
               above is the flag; this is what to do about it. */
            <p className="text-sm text-brand-red-700 leading-relaxed">
              No sign-in account yet - they cannot get in at all. Set a
              password and they can.
            </p>
          ) : person.access.length === 0 ? (
            /* A DASH, in the sense this project means it: no access is a
               fact worth stating, not an empty list to skip past. */
            <p className="text-sm text-grey-500">
              - no property yet, so this account opens empty
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {person.access.map((a) => (
                /* Flat, as a pill is: only the ✕ can be pressed (the
                   Tappable Rule), so only the ✕ looks like a control. */
                <li key={a.code}
                    className={cn("flex items-center gap-1 rounded-full bg-grey-100 pl-2.5 min-h-7",
                                  mayTake(a) ? "pr-0.5" : "pr-2.5")}>
                  <span className="text-sm text-ink-900">
                    <span className="tabular font-medium">{a.code}</span>
                    <span className="text-grey-500"> · {roleLabel(a.role)}</span>
                    {a.shift && <span className="text-grey-500 tabular"> · {a.shift.start}–{a.shift.end}</span>}
                  </span>
                  {testCodes.has(a.code) && <TestTag />}
                  {/* Their shift here, set by whoever may edit this line (4 December). */}
                  {mayTake(a) && <button
                    type="button"
                    aria-label={`Shift at ${a.code} for ${person.name}`}
                    title="Shift"
                    onClick={() => setShiftAt(a)}
                    className="press size-6 pointer-coarse:size-11 grid place-items-center rounded-full
                               text-grey-500 hover:text-ink-900 hover:bg-grey-200 cursor-pointer"
                  >
                    <Clock className="size-3.5" />
                  </button>}
                  {mayTake(a) && <button
                    type="button"
                    aria-label={`Remove ${a.code} from ${person.name}`}
                    onClick={() => setTaking(a.code)}
                    className="press size-6 pointer-coarse:size-11 grid place-items-center rounded-full
                               text-grey-500 hover:text-brand-red-700
                               hover:bg-brand-red-50 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {editing && (
        <EditPersonDialog person={person} onClose={() => setEditing(false)}
                          onSaved={onChanged} />
      )}
      {password && (
        <PasswordDialog person={person} onClose={() => setPassword(false)}
                        onSaved={onChanged} />
      )}
      {shiftAt && (
        <ShiftDialog person={person} line={shiftAt} onClose={() => setShiftAt(null)}
                     onSaved={onChanged} />
      )}
      {twoStepOff && (
        <TwoStepOffDialog staffId={person.id} name={person.name}
                          onClose={() => setTwoStepOff(false)} onDone={onChanged} />
      )}
    </li>
  );
}

/* ── Their shift at a hotel (the owner, 4 December 2026) ─────────────
   Viman Nagar's drawer was left open overnight because the PMS knew nobody's
   shift. With one set, the bell reminds them in its last 30 minutes to count
   and close their drawer, and tells the GM and the owner if it outlives the
   shift. Optional: no shift, no reminder. */
function ShiftDialog({ person, line, onClose, onSaved }: {
  person: AdminStaff; line: AdminStaff["access"][number];
  onClose: () => void; onSaved: () => void;
}) {
  const [start, setStart] = useState(line.shift?.start ?? "");
  const [end, setEnd] = useState(line.shift?.end ?? "");
  const [busy, setBusy] = useState(false);
  const save = async (s: string | null, e: string | null) => {
    setBusy(true);
    const res = await setShift(person.id, line.code, s, e);
    setBusy(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    toast.success(s ? `${person.name}: ${s}–${e} at ${line.code}` : `${person.name}: no shift at ${line.code}`);
    onSaved();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${person.name}'s shift at ${line.code}`}
        description="Hotel time. An end before the start runs past midnight - Night, 21:00 to 09:00. In its last 30 minutes they are reminded to count and close their drawer; if it is still open after, the GM and the owner are told."
        size="sm"
        footer={
          <>
            {line.shift && (
              <Button variant="ghost" size="lg" disabled={busy} onClick={() => void save(null, null)}>
                No shift
              </Button>
            )}
            <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
            <Button variant="primary" size="lg" loading={busy}
                    disabled={!start || !end || start === end}
                    onClick={() => void save(start, end)}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <Field label="Starts" required>
            {(f) => <Input {...fieldProps(f)} type="time" value={start} autoFocus
                           onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="Ends" required>
            {(f) => <Input {...fieldProps(f)} type="time" value={end}
                           onChange={(e) => setEnd(e.target.value)} />}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Giving somebody a password ────────────────────────────────────
   ⚠ THIS IS THE HALF THE SYSTEM NEVER HAD. Adding somebody wrote a
   Postgres row and stopped, so they appeared on this screen with a role
   and a property and no Firebase account — no password existed anywhere
   that would let them in. The owner found it by adding a demo user and
   walking to the sign-in page.

   It is typed rather than emailed because half of a hotel's staff have
   no address they read. A system that can only invite by email cannot
   roster a housekeeper.
   ═══════════════════════════════════════════════════════════════════ */
function PasswordDialog({ person, onClose, onSaved }: {
  person: AdminStaff; onClose: () => void; onSaved: () => void;
}) {
  const me = useSession((s) => s.scope?.staffId);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  /* D27-243 (5.3): 10 for the owner, an Admin or a GM; 8 for anybody else. */
  const min = minPasswordFor(person.access.map((a) => a.role), person.isGroupAdmin);
  const short = value.length > 0 && value.length < min;

  const submit = async () => {
    setBusy(true);
    const res = await setStaffPassword(person.id, value);
    setBusy(false);
    /* The server's sentence. It is the one that knows whether this
       caller may touch this person — a manager may not aim at a group
       administrator, and the reason says so. */
    if (!res.ok) return toast.error("Not set", res.reason);
    toast.success(
      `${person.name} can sign in`,
      res.temporary
        ? `Tell them the password and their user ID ${person.userId}. They choose their own when they sign in.`
        : `Tell them the password and ${signsInWith(person)}.`);
    onSaved();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={person.canSignIn
          ? `New password for ${person.name}`
          : `Give ${person.name} a password`}
        description={person.canSignIn
          ? "Their old one stops working immediately."
          : "They have no way to sign in until this is set."}
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="lg" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" loading={busy}
                    disabled={value.length < min}
                    onClick={() => void submit()}>
              Set it
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field
            label="Password"
            required
            hint={`At least ${min} characters. They type it at a terminal in front of guests, so something they can remember.`}
            error={short ? `At least ${min} characters.` : undefined}
          >
            {(f) => (
              <PasswordBox {...fieldProps(f)} value={value} autoFocus
                           placeholder="something they will remember"
                           onChange={(e) => setValue(e.target.value)} />
            )}
          </Field>
          <p className="text-sm text-grey-600">
            They sign in with{" "}
            <span className="text-ink-900">{person.userId ?? person.email}</span> and this
            password. Nothing is emailed - tell them yourself.
            {/* 287: a reset for somebody else's user ID is temporary. */}
            {person.userId && person.id !== me
              && " They are asked to choose their own the next time they sign in."}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Correcting a name ────────────────────────────────────────────
   ⚠ THE EMAIL IS NOT HERE, and that is the route's decision as much as
   this screen's: it is how they sign in, and `PATCH /admin/staff/:id`
   accepts only the name and the phone. Offering a box that silently
   did nothing would be worse than not offering one.

   A misspelled name is not cosmetic. It is on every folio they opened,
   every discount they applied and every line of the audit trail, and
   until this dialog existed it needed a database session to fix.
   ═══════════════════════════════════════════════════════════════════ */
function EditPersonDialog({ person, onClose, onSaved }: {
  person: AdminStaff; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(person.name);
  const [phone, setPhone] = useState(person.phone ?? "");
  /* Where they start after sign-in (087). A group administrator's own is
     theirs to set from their account menu; the server refuses anyone
     else setting it, so the field is not offered for one. */
  const [home, setHome] = useState<HomeScreen>(person.homeScreen);
  /* A user ID (287), given later: whoever may set their password may. */
  const [userId, setUserId] = useState(person.userId ?? "");
  const newId = userId.trim().toLowerCase();
  const givingId = person.maySetPassword && newId !== "" && newId !== (person.userId ?? "");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const res = await amendStaff(person.id,
      { fullName: name.trim(), phone: phone.trim(), ...(givingId ? { userId: newId } : {}) });
    if (!res.ok) { setBusy(false); return toast.error("Not saved", res.reason); }
    if (!person.isGroupAdmin && home !== person.homeScreen) {
      const screen = await setHomeScreen(person.id, home);
      if (!screen.ok) { setBusy(false); return toast.error("Not saved", screen.reason); }
    }
    setBusy(false);
    toast.success(`${name.trim()} saved`);
    onSaved();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Edit ${person.name}`}
        description="Their name is on everything they have done."
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="lg" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" loading={busy}
                    disabled={!name.trim() || (givingId && userIdProblem(newId) !== null)}
                    onClick={() => void submit()}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name" required>
            {(f) => (
              <Input {...fieldProps(f)} value={name} autoFocus
                     onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Field label="Phone">
            {(f) => (
              <Input {...fieldProps(f)} value={phone} type="tel"
                     onChange={(e) => setPhone(e.target.value)} />
            )}
          </Field>
          {!person.isGroupAdmin && (
            <Field label="Starts on" hint="The first screen after they sign in. They can change it themselves.">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={home}
                              onChange={(e) => setHome(e.currentTarget.value as HomeScreen)}>
                  {HOME_SCREENS.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          )}
          {person.maySetPassword ? (
            <Field label="User ID"
                   hint={givingId && !person.userId && person.email
                     ? `From now on they sign in with this, not with ${person.email}.`
                     : "What they sign in with: lowercase letters, digits and dots."}
                   error={newId && userIdProblem(newId) ? userIdProblem(newId)! : undefined}>
              {(f) => (
                <UserIdBox {...fieldProps(f)} value={userId} onChange={setUserId}
                           onSuggest={() => setUserId(suggestUserId(name, person.access[0]?.code))} />
              )}
            </Field>
          ) : (
            <p className="text-sm text-grey-500">
              Signs in as <span className="text-ink-900">{person.userId ?? person.email}</span>.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Adding somebody ──────────────────────────────────────────────── */

function AddPersonDialog({ open, places: realPlaces, placeRequired, here, testPlaces, onOpenChange, onAdded }: {
  open: boolean;
  /** The property in view: the place offered first. */
  here: string;
  /** Where the signed-in person may roster, and as what: real hotels. */
  places: RosterPlace[];
  /** A GM adds somebody AT their property, in one act (D22-3). A group
      administrator may add somebody and give them a property afterwards. */
  placeRequired: boolean;
  /** THE TEST SWITCH (the owner's D27-296 (6)): a group administrator's
      test hotels, which draws the switch; null for anybody else, who has
      none. On, the person is added AT a test hotel and works only there. */
  testPlaces: RosterPlace[] | null;
  onOpenChange: (o: boolean) => void; onAdded: () => void;
}) {
  const [name, setName] = useState("");
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [test, setTest] = useState(false);
  const places = test ? testPlaces ?? [] : realPlaces;
  /* With Test on, the place is asked whoever adds: a test-only person is
     made AT their test hotel, in one act. */
  const needsPlace = placeRequired || test;
  const [code, setCode] = useState(places.length === 1 ? places[0]!.code
    : places.some((p) => p.code === here) ? here : "");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);

  /* Switching starts the place again, from the list now shown. */
  const switchTest = (on: boolean) => {
    const list = on ? testPlaces ?? [] : realPlaces;
    setTest(on);
    setCode(list.length === 1 ? list[0]!.code : "");
    setRole("");
  };

  const place = places.find((p) => p.code === code);
  const roles = place?.roles ?? [];
  const chosenRole = roles.includes(role) ? role
    : roles.includes("front_desk") ? "front_desk" : roles[0] ?? "";
  const min = minPasswordFor(needsPlace ? [chosenRole] : []);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    const res = await createStaff({
      ...signInName(userId, email), name: name.trim(), password,
      ...(needsPlace ? { hotelCode: code, role: chosenRole } : {}),
    });
    setBusy(false);
    if (!res.ok) return toast.error("Not added", res.reason);
    toast.success(
      res.existed ? `${name.trim()} was already here` : `${name.trim()} added`,
      test
        ? `They can sign in now, and they work at ${code} as ${roleLabel(chosenRole).toLowerCase()}, in the test hotel only.`
        : placeRequired
        ? `They can sign in now, and they work at ${code} as ${roleLabel(chosenRole).toLowerCase()}.`
        : "They can sign in now. Give them a property next - until then the "
          + "app opens empty for them.");
    setName(""); setUserId(""); setEmail(""); setPassword("");
    onAdded();
  };

  const ready = name.trim() && signInNameReady(userId, email)
    && password.length >= min
    && (!needsPlace || (place && chosenRole));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add somebody"
        /* ⚠ THIS SENTENCE USED TO BE A LIE, and it is the lie the owner
           walked into. "They can sign in as soon as this is saved" —
           and saving wrote a Postgres row and nothing else, so there
           was no account and no password anywhere in the world. It is
           true now because the password below is required. */
        /* D27-308: a GM (or a hotel's Admin) places the person here, in
           this one act, so nothing "comes next" for them. */
        description={placeRequired
          ? "Set them a password, where they work and what they do, and they can sign in straight away."
          : "Set them a password and they can sign in straight away. What they can SEE comes next."}
        footer={
          <>
            <Button variant="secondary" size="lg"
                    onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="primary" size="lg" disabled={!ready || busy}
                    onClick={() => void submit()}>
              {busy ? "Adding…" : "Add"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Their name" required>
            {(f) => (
              <Input {...fieldProps(f)} value={name} placeholder="Sunita Kulkarni"
                     onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <SignInNameFields name={name} code={needsPlace ? code : undefined}
                            userId={userId} onUserId={setUserId}
                            email={email} onEmail={setEmail} />
          <Field
            label="A password for them" required
            hint={`At least ${min} characters. Tell it to them - nothing is emailed.`}
            error={password.length > 0 && password.length < min
              ? `At least ${min} characters.` : undefined}
          >
            {(f) => (
              <PasswordBox {...fieldProps(f)} value={password}
                           placeholder="something they will remember"
                           onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          {testPlaces && (
            <Switch checked={test} onCheckedChange={switchTest} label="Test"
                    description="For practising in a test hotel, never a real one." />
          )}
          {needsPlace && (
            <>
              <Field label="Where they work" required
                     {...(test && places.length === 0
                       ? { hint: "There is no test hotel yet. Make one on Properties first." }
                       : {})}>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={code}
                                onChange={(e) => setCode(e.target.value)}>
                    {places.length > 1 && <option value="">Choose…</option>}
                    {places.map((p) => (
                      <option key={p.code} value={p.code}>
                        {test ? `${p.code} · ${hotelLabel({ name: p.name, testOf: p.code })}` : `${p.code} · ${p.name}`}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Doing what" required>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={chosenRole}
                                disabled={!place}
                                onChange={(e) => setRole(e.target.value)}>
                    {roles.map((r) => (
                      <option key={r} value={r}>{roleLabel(r)}</option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            </>
          )}
          <p className="text-sm text-grey-600 rounded-lg bg-grey-50 px-3.5 py-3 leading-relaxed">
            {test
              /* D27-296 (6): a test-only person, in the owner's terms. */
              ? "Works only in the test hotel, never the real one."
              : placeRequired
              /* D22-2, D27-140: the picker holds no Admin for a GM or a
                 hotel's Admin, and the server refuses one in the same words. */
              ? "They see this property only."
                + (place && !roles.includes("admin")
                  ? " Only the owner can make somebody an Admin."
                  : "")
              : <>
                  This adds an ordinary member of staff. Somebody who should reach
                  <em> every</em> property is a group administrator, and making one
                  takes the provisioning key - a deliberate step, because it is the
                  only role that steps outside per-property access.
                </>}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Giving somebody a property ───────────────────────────────────── */

function GrantDialog({ person, open, places, testCodes, onOpenChange, onGranted }: {
  person: AdminStaff; open: boolean;
  /** Where the signed-in person may roster, with the roles they may give
      there - the server's list, so a GM is offered their own hotels and no
      Owner or Admin (D22-2, D22-3). A group administrator's test hotels
      are among them (D27-296 (10)). */
  places: RosterPlace[];
  /** Test hotels' codes: listed with TEST. */
  testCodes: Set<string>;
  onOpenChange: (o: boolean) => void; onGranted: () => void;
}) {
  const [code, setCode] = useState("");
  const [picked, setPicked] = useState("front_desk");
  const [busy, setBusy] = useState(false);

  /* SOMEBODY WHO WORKS ONLY IN TEST HOTELS (D27-296 (6): added with Test
     on) is never given a real one, so only test hotels are offered them. A
     real member of staff may be given a test hotel as a second place. */
  const testOnly = person.access.length > 0 && person.access.every((a) => testCodes.has(a.code));
  /* Only properties they do not already hold. Offering one they have
     invites a grant that silently replaces their role. */
  const available = places
    .filter((p) => !person.access.some((a) => a.code === p.code))
    .filter((p) => !testOnly || testCodes.has(p.code));
  const roles = ROLES.filter((r) =>
    (available.find((p) => p.code === code)?.roles ?? []).includes(r.value));
  const role = roles.some((r) => r.value === picked) ? picked : roles[0]?.value ?? "";

  const submit = async () => {
    if (busy || !code || !role) return;
    setBusy(true);
    const res = await grantAccess(person.id, code, role);
    setBusy(false);
    if (!res.ok) return toast.error("Not given", res.reason);
    toast.success(`${person.name} can now work at ${code}`,
                  `As ${roleLabel(role).toLowerCase()}.`);
    setCode("");
    onGranted();
  };

  const chosen = ROLES.find((r) => r.value === role);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Give ${person.name} a property`}
        description="Access is per property. This is what stops one hotel seeing another's guests."
        footer={
          <>
            <Button variant="secondary" size="lg"
                    onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="primary" size="lg" disabled={!code || !role || busy}
                    onClick={() => void submit()}>
              {busy ? "Saving…" : "Give access"}
            </Button>
          </>
        }
      >
        {available.length === 0 ? (
          <EmptyState
            title="Nothing left to give"
            description={
              places.length > 0
                ? `${person.name} already works at every property you can give.`
                : "There is no property you can give anybody."
            }
          />
        ) : (
          <div className="space-y-3">
            <Field label="Which property" required>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={code}
                              onChange={(e) => setCode(e.target.value)}>
                  <option value="">Choose…</option>
                  {available.map((p) => (
                    <option key={p.code} value={p.code}>
                      {testCodes.has(p.code)
                        ? `${p.code} · ${hotelLabel({ name: p.name, testOf: p.code })}`
                        : <>{p.code} · {p.name}</>}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            {testOnly && (
              <p className="text-sm text-grey-600">
                {person.name} works only in test hotels, so only test hotels are offered.
              </p>
            )}
            <Field label="Doing what" required>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={role} disabled={!code}
                              onChange={(e) => setPicked(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            {chosen && (
              <p className="text-sm text-grey-600 rounded-lg bg-grey-50 px-3.5 py-3 leading-relaxed">
                {chosen.what}.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ── A user ID (the owner, 2 December; migration 287) ─────────────────
   Both Add dialogs (here and a property's page) ask the same two things:
   a User ID, with Suggest, and an Email that is optional. With a user ID
   they sign in with it; with only an email, with the email, as before. ⚠
   The shape is a COPY of api/src/identity.ts userIdProblem (287's check). */
export function userIdProblem(id: string): string | null {
  return /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/.test(id) && id.length >= 3 && id.length <= 32 ? null
    : "3 to 32 lowercase letters, digits and dots, starting with a letter - like ravi.amr.";
}

/** Their first name and the hotel's code, e.g. "Ravi Kumar" at AMR is
    ravi.amr; the surname instead when there is no hotel. The server says
    when it is taken. */
export function suggestUserId(name: string, code?: string): string {
  const words = name.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  const first = (words[0] ?? "").replace(/^[0-9]+/, "");
  const second = code ? code.toLowerCase() : words[1] ?? "";
  return [first, second].filter(Boolean).join(".").slice(0, 32);
}

/** What createStaff is sent: the user ID when there is one, the email too when typed. */
export function signInName(userId: string, email: string): { userId?: string; email?: string } {
  const id = userId.trim().toLowerCase();
  const mail = email.trim().toLowerCase();
  return { ...(id ? { userId: id } : {}), ...(mail ? { email: mail } : {}) };
}

export const signInNameReady = (userId: string, email: string): boolean => {
  const id = userId.trim().toLowerCase();
  const mail = email.trim();
  return id ? userIdProblem(id) === null && (!mail || mail.includes("@")) : mail.includes("@");
};

const signsInWith = (p: { userId?: string | null; email: string | null }) =>
  p.userId ? `their user ID ${p.userId}` : `the address ${p.email}`;

function UserIdBox({ value, onChange, onSuggest, ...props }: Omit<React.ComponentProps<typeof Input>, "onChange"> & {
  value: string; onChange: (v: string) => void; onSuggest: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Input {...props} value={value} autoCapitalize="none" spellCheck={false}
             placeholder="ravi.amr" onChange={(e) => onChange(e.target.value)} />
      <Button type="button" variant="secondary" className="shrink-0" onClick={onSuggest}>
        Suggest
      </Button>
    </div>
  );
}

export function SignInNameFields({ name, code, userId, onUserId, email, onEmail }: {
  name: string; code?: string | undefined;
  userId: string; onUserId: (v: string) => void;
  email: string; onEmail: (v: string) => void;
}) {
  const id = userId.trim().toLowerCase();
  return (
    <>
      <Field label="User ID"
             hint="What they type to sign in. Unique across the group."
             error={id && userIdProblem(id) ? userIdProblem(id)! : undefined}>
        {(f) => (
          <UserIdBox {...fieldProps(f)} value={userId} onChange={onUserId}
                     onSuggest={() => onUserId(suggestUserId(name, code))} />
        )}
      </Field>
      <Field label="Email (optional)"
             hint={id ? "Kept on their record. They sign in with the user ID."
               : "With no user ID, they sign in with this email instead."}>
        {(f) => (
          <Input {...fieldProps(f)} type="email" value={email}
                 placeholder="sunita@fidatohotels.com"
                 onChange={(e) => onEmail(e.target.value)} />
        )}
      </Field>
    </>
  );
}

/* The browser's own <details>, closed: what is not the point of the list. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="mt-4 bg-white border border-grey-200 rounded-lg">
      <summary className="px-4 py-3.5 min-h-12 cursor-pointer text-md font-semibold text-ink-900">
        {title}
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

/* A password typed FOR somebody else (QA AD-6): masked, with Show, so the
   manager can read it back to them without it sitting in plain view of
   whoever is at the desk. It was a plain text box. A property's page uses
   it too (D27-308). */
export function PasswordBox(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex gap-2">
      <Input {...props} type={show ? "text" : "password"} autoComplete="new-password" />
      <Button type="button" variant="secondary" className="shrink-0" onClick={() => setShow((v) => !v)}>
        {show ? "Hide" : "Show"}
      </Button>
    </div>
  );
}
