import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, Link } from "react-router";
import { Users, Wallet, Check, Flag, FileText, FileDown, FileUp, LogIn, LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { money, dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { BUSINESS_DATE } from "@/data/repositories";
import {
  Page, PageHeader, Card, CardBody, CardHeader, Button, Skeleton,
  EmptyState, StatusPill, FigureRow, FigureTile, Tooltip, toast, type Tone,
  Input, Checkbox, Menu, MenuItem, Dialog, DialogContent,
} from "@/components/ui";
import type { Stay } from "@/data/repositories";
import {
  getGroup, openMasterFolio, routeRoomToGroup, setGroupLead, type GroupRoom,
} from "@/modules/reservations/data/groups";
import {
  getRoomingList, readRoomingFile, saveRoomingList, downloadRoomingList, type FileRead,
} from "@/modules/reservations/data/roomingList";
import {
  SettleDialog, IssueInvoiceDialog, settleGroupBill, issueGroupInvoice,
} from "@/modules/finance";
import { AssignRoomFlow, CheckInFlow, checkOut, getStay } from "@/modules/front-desk";

/* ══════════════════════════════════════════════════════════════════
   THE GROUP PANEL

   A wedding block: twelve rooms, one host. The host settles the
   accommodation; every guest pays their own bar tab.

   TWO BALANCES, SIDE BY SIDE, NEVER ADDED. What the host owes and
   what the guests owe are different debts collected from different
   people. A single "group balance" reads like one number somebody can
   be asked for, and it is not — presenting it that way is how a front
   desk asks a departing guest for the host's account.

   ROUTING IS PER ROOM. A group is rarely uniform: the couple's own
   room is usually settled by them while the rest go to the host, and
   a group-level switch cannot say that.

   ROOM CHARGES ONLY. A bar tab follows whoever signed for it unless
   somebody says otherwise — the arrangement every hotel operates, and
   the one a guest expects when they sign a chit.

   ONE PAGE DOES EVERYTHING (the owner, 8 December, D8-2): the rooming
   list folded in - each room's guest name and phone typed in its row, or
   read from the group's file, saved through the rooming list's own PUT -
   its room given (AssignRoomFlow), rooms ticked and checked in one after
   the other in check-in's own window (the name first where there is none,
   then the ID, D8-3), Check out all, and the host's bill.
   ══════════════════════════════════════════════════════════════════ */

type Typed = Record<string, { guestName: string; phone: string }>;

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params["code"] ?? fallback;
}

/* The lists' words and colours for a room (StayTable's; the owner,
   27 September): in house blue, due in (a confirmed booking not yet
   arrived) orange, cancelled and no show red. */
const STATUS_TONE: Record<string, Tone> = {
  confirmed: "accent",
  checked_in: "info",
  due_out: "warning",
  checked_out: "neutral",
  cancelled: "danger",
  no_show: "danger",
  tentative: "neutral",
};

const STATUS_WORD: Record<string, string> = {
  confirmed: "Due in",
  checked_in: "In house",
  due_out: "Due out",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No show",
  tentative: "Waiting for the hotel",
};

/** Due out is in house and leaving on the business date, as the lists
    are told it (the server's toStay). */
const stateOf = (r: GroupRoom) =>
  r.status === "checked_in" && r.checkOut === BUSINESS_DATE ? "due_out" : r.status;


/* The server sends no balances to a role that reads bookings but not
   bills (D27-143): null there is "not yours to see" - a dash, never ₹0. */
const owed = (v: number | null | undefined): string => (v == null ? "-" : money(v));

export default function GroupPanelPage() {
  const hotelId = useHotel();
  const { id } = useParams();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const group = useQuery({
    queryKey: ["group", hotelId, id],
    queryFn: () => getGroup(hotelId, id ?? ""),
    enabled: Boolean(id),
  });

  /* The rooming list's read (phones, still to arrive, awaiting a name, the
     organiser): the same rooms, the guests' details withheld as there. */
  const list = useQuery({
    queryKey: ["rooming-list", hotelId, id],
    /* Not a list (every room cancelled answers 404): the page works without it. */
    queryFn: async () => {
      const l = await getRoomingList(hotelId, id ?? "");
      return Array.isArray(l?.rows) ? l : null;
    },
    enabled: Boolean(id),
    retry: false,
  });
  const [typed, setTyped] = useState<Typed>({});
  useEffect(() => {
    /* A room awaiting its name starts empty, its "Guest 3 · …" shown greyed. */
    if (list.data) {
      setTyped(Object.fromEntries(list.data.rows.map((r) => [r.reservationId,
        { guestName: r.awaitingName ? "" : r.guest, phone: r.phone ?? "" }])));
    }
  }, [list.data]);
  const [read, setRead] = useState<FileRead | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  /* Ticked for Check in; the rooms still to check in, one at a time. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [queue, setQueue] = useState<string[]>([]);
  const [queued, setQueued] = useState(0);
  const current = useQuery({
    queryKey: ["stay", hotelId, queue[0]],
    queryFn: () => getStay(hotelId, queue[0] ?? ""),
    enabled: queue.length > 0,
  });
  const [assigning, setAssigning] = useState<Stay | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [notOut, setNotOut] = useState<string[]>([]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["group", hotelId, id] });
    void qc.invalidateQueries({ queryKey: ["rooming-list", hotelId, id] });
  };

  /* SETTLE THE MASTER BILL (the owner's D27-305 (10)): the bill's own Settle
     and Invoices' own "are you sure", on the host's account. Money moved, so
     every read is asked again, as the Bill tab does. */
  const role = useRole();
  /* Names, rooms, check-in and check-out: whoever may change a booking (roleGate). */
  const mayEdit = can(role, "edit", "reservation");
  const mayPay = can(role, "create", "payment");
  const mayInvoice = can(role, "create", "invoice");
  const [confirming, setConfirming] = useState(false);
  const issue = useMutation({
    mutationFn: () => issueGroupInvoice(hotelId, id ?? ""),
    onSuccess: (r) => {
      setConfirming(false);
      toast.success("Tax invoice issued", r.number);
      void qc.invalidateQueries();
    },
  });

  if (group.isLoading) {
    return (
      <Page>
        <PageHeader title="Group" description="Loading…" />
        <Skeleton className="h-80" />
      </Page>
    );
  }
  if (!group.data) {
    return (
      <Page>
        <PageHeader title="Group" />
        <EmptyState title="No such group"
          description="It may belong to another property." />
      </Page>
    );
  }

  const g = group.data;
  const routedCount = g.rooms.filter((r) => r.routed).length;
  /* Who the master bill is addressed to - the server's own order: its
     company, else the organiser (D14-33), else the guest who leads the
     group, else the group. */
  const billTo = g.master?.company ?? list.data?.group.organiser?.name
    ?? g.rooms.find((r) => r.reservationId === g.leadId)?.guest ?? g.name;
  /* Invoiced as a departed stay is (Invoices): every room gone, and nothing
     owed either way. */
  const notYet = !g.master ? ""
    : g.master.lines.length === 0 ? "Nothing has been charged to the host yet."
    : g.rooms.some((r) => ["confirmed", "checked_in", "tentative"].includes(r.status))
      ? "Every room checks out first: a night still to come would land on this bill."
    : g.master.balance > 0.5
      ? "The bill still carries a balance. Settle it, or send it to the city ledger, before invoicing."
    : g.master.balance < -0.5 ? "The bill is overpaid. Refund the difference before invoicing."
    : "";

  const openMaster = async () => {
    setBusy("master");
    const res = await openMasterFolio(hotelId, g.id);
    setBusy(null);
    if (!res.ok) return toast.error("Not opened", res.reason);
    toast.success("Host account open",
      "Room charges can now be routed to it.");
    refresh();
  };

  /* D22-52: the room booked first leads until the desk picks another. */
  const lead = async (room: GroupRoom) => {
    setBusy(`lead:${room.reservationId}`);
    const res = await setGroupLead(hotelId, g.id, room.reservationId);
    setBusy(null);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success(`${room.guest} leads the group`,
      "The group's confirmation and its review request go to them.");
    refresh();
  };

  /* ── The rooming list, in the rows (D8-2) ─────────────────────── */
  const rowOf = new Map((list.data?.rows ?? []).map((r) => [r.reservationId, r]));
  const organiser = list.data?.group.organiser ?? null;
  const changed = (list.data?.rows ?? []).filter((r) => {
    const t = typed[r.reservationId];
    if (!r.editable || !t) return false;
    return r.awaitingName ? t.guestName.trim() !== "" || t.phone.trim() !== (r.phone ?? "")
      : t.guestName.trim() !== r.guest || t.phone.trim() !== (r.phone ?? "");
  });
  const blank = changed.find((r) => !typed[r.reservationId]!.guestName.trim());
  const saveReason = changed.length === 0 ? "Type a guest's name, or read the group's file."
    : blank ? `${blank.reference} has no guest name.` : null;
  const type = (rid: string, k: "guestName" | "phone", v: string) =>
    setTyped((t) => ({ ...t, [rid]: { guestName: "", phone: "", ...t[rid], [k]: v } }));

  const readFile = async (file: File) => {
    setBusy("read");
    setProblems([]);
    const result = await readRoomingFile(hotelId, g.id, file);
    setBusy(null);
    if (!("rows" in result)) { setRead(null); return toast.error("Not read", result.reason); }
    setRead(result);
    /* Filled in only when the whole file is right: nothing half-read. */
    if (!result.ok) return;
    setTyped((t) => {
      const next = { ...t };
      for (const r of result.rows) next[r.reservationId] = { guestName: r.guestName, phone: r.phone };
      return next;
    });
    toast.success(`${result.rows.length} ${result.rows.length === 1 ? "name" : "names"} read`,
      "Check them, then Save names. Nothing is saved yet.");
  };

  const saveNames = async () => {
    setBusy("names");
    const result = await saveRoomingList(hotelId, g.id, changed.map((r) => ({
      reservationId: r.reservationId,
      guestName: typed[r.reservationId]!.guestName.trim(),
      phone: typed[r.reservationId]!.phone.trim(),
    })));
    setBusy(null);
    if (!result.ok) {
      const p = (result as { problems?: string[] }).problems;
      setProblems(p ?? [result.reason]);
      return toast.error("Not saved", "Nothing was saved. Every problem is listed above the rooms.");
    }
    setProblems([]);
    setRead(null);
    toast.success("Names saved",
      result.changed === 1 ? "1 room has its guest's name." : `${result.changed} rooms have their guests' names.`);
    refresh();
  };

  const download = (as: "pdf" | "xlsx" | "csv") => {
    downloadRoomingList(hotelId, g.id, as).catch((e: Error) => toast.error("Not downloaded", e.message));
  };

  /* ── Rooms, check-in and check-out ─────────────────────────────── */
  const assign = async (room: GroupRoom) => {
    setBusy(`room:${room.reservationId}`);
    const stay = await getStay(hotelId, room.reservationId).catch(() => null);
    setBusy(null);
    if (!stay) return toast.error("Not opened", "The booking could not be read. Try again.");
    setAssigning(stay);
  };
  const due = g.rooms.filter((r) => r.status === "confirmed");
  const startCheckIn = () => {
    const ids = due.filter((r) => ticked.has(r.reservationId)).map((r) => r.reservationId);
    setQueue(ids);
    setQueued(ids.length);
  };
  const nextRoom = () => {
    setQueue((q) => q.slice(1));
    setTicked((t) => { const n = new Set(t); n.delete(queue[0] ?? ""); return n; });
    refresh();
  };

  /* CHECK OUT ALL (D8-2): the rooms in house whose own bill is settled - a
     routed room's nights are on the host's bill; the rest are listed with
     what they owe, never checked out. The server decides each one again. */
  const inHouse = g.rooms.filter((r) => r.status === "checked_in");
  const owing = inHouse.filter((r) => r.balance != null && r.balance > 0.5);
  const leavable = inHouse.filter((r) => !owing.includes(r));
  const checkOutAll = async () => {
    setBusy("out");
    const refused: string[] = [];
    for (const r of leavable) {
      const res = await checkOut(hotelId, r.reservationId).catch((e: Error) => ({ ok: false as const, reason: e.message }));
      if (!res.ok) refused.push(`${r.guest}${r.room ? `, room ${r.room}` : ""}: ${res.reason}`);
    }
    setBusy(null);
    setLeaving(false);
    setNotOut(refused);
    const out = leavable.length - refused.length;
    if (out > 0) toast.success(`${out} ${out === 1 ? "room" : "rooms"} checked out`, "Each room is marked dirty for housekeeping.");
    if (refused.length > 0) toast.error("Some rooms are still in house", "Each is listed above the rooms, with why.");
    void qc.invalidateQueries();
  };

  const toggle = async (room: GroupRoom) => {
    setBusy(room.reservationId);
    const res = await routeRoomToGroup(
      hotelId, room.reservationId, !room.routed);
    setBusy(null);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success(
      room.routed ? `${room.guest} pays their own room`
                  : `${room.guest}'s room goes to the host`,
      "Nights already charged stay where they were posted.");
    refresh();
  };

  return (
    <Page>
      <PageHeader
        title={g.name}
        breadcrumbs={[
          { label: "All bookings", to: `/h/${hotelId}/reservations` },
          { label: g.name },
        ]}
        description={[
          g.blockCode,
          g.company,
          `${g.rooms.length} ${g.rooms.length === 1 ? "room" : "rooms"}`,
          /* D8-2: the organiser, the contact of the rooms not named yet (D8-3); their email, D14-34. */
          organiser && `Organiser ${[organiser.name, organiser.phone, organiser.email].filter(Boolean).join(", ")}`,
        ].filter(Boolean).join(" · ")}
        /* The rooming list (D27-383 item 8), on this page since D8-2: printed
           or downloaded, and the names read from the group's file. */
        actions={list.data ? (
          <div className="flex flex-wrap gap-2">
            <Menu label="Print or download">
              <MenuItem icon={FileDown} onSelect={() => download("pdf")}>Rooming list, PDF</MenuItem>
              <MenuItem icon={FileDown} onSelect={() => download("xlsx")}>Rooming list, Excel</MenuItem>
              <MenuItem icon={FileDown} onSelect={() => download("csv")}>Rooming list, CSV</MenuItem>
            </Menu>
            {mayEdit && (
              <Button leadingIcon={<FileUp />} loading={busy === "read"}
                onClick={() => fileInput.current?.click()}>
                Read the group&rsquo;s file
              </Button>
            )}
            <input ref={fileInput} type="file" className="hidden" aria-label="The group's file"
              accept=".xlsx,.csv,.txt"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void readFile(f); }} />
          </div>
        ) : undefined}
      />

      {/* ── The two balances ─────────────────────────────────────── */}
      {/* The Figure Rule: label with its chip, the figure, its note,
          level across the row. Each is warm while that side owes, as
          Folios' Outstanding is (the owner, 27 September). */}
      {g.guestBalance != null && (
      <FigureRow className="sm:grid-cols-2">
        <FigureTile
          icon={<Wallet />}
          tone={g.master && g.master.balance > 0 ? "orange" : "neutral"}
          label="The host"
          /* A dash, not a zero. No master folio is not the same as a
             host who owes nothing. */
          value={g.master ? money(g.master.balance) : "-"}
          missing={!g.master}
          note={g.master ? (
            <>
              {routedCount} of {g.rooms.length}{" "}
              {routedCount === 1 ? "room routed here" : "rooms routed here"}
            </>
          ) : (
            <>
              <span className="block">No host account. Every room settles its own.</span>
              <Button
                variant="secondary" className="mt-2"
                disabled={busy === "master"}
                onClick={() => void openMaster()}
              >
                Open a host account
              </Button>
            </>
          )}
        />
        <FigureTile
          icon={<Users />}
          tone={g.guestBalance > 0 ? "orange" : "neutral"}
          label="The guests"
          value={money(g.guestBalance)}
          note={`Across ${g.rooms.length} ${g.rooms.length === 1 ? "bill" : "bills"}`}
        />
      </FigureRow>
      )}

      {/* Said once, plainly, because a combined figure is what somebody
          will otherwise work out for themselves and then quote. */}
      <p className="mt-3 text-sm text-grey-600">
        Two accounts, not one total. The host is billed for the rooms routed
        to them; each guest is billed for their own folio. Adding them would
        give a number nobody can be asked to pay.
      </p>

      {/* ── The rooms ────────────────────────────────────────────── */}
      {(problems.length > 0 || (read && !read.ok) || notOut.length > 0) && (
        <Card className="mt-5 border-brand-red-200" data-group-problems>
          <CardHeader title={notOut.length > 0 ? "Still in house" : "Nothing was saved"}
            description={read && !read.ok ? "The file was not filled in. Correct it, or the rooms below, and try again." : undefined} />
          <CardBody>
            <ul className="list-disc pl-5 space-y-1 text-sm text-brand-red-700">
              {[...notOut, ...problems, ...(read && !read.ok ? read.problems.map((p) => p.reason) : [])]
                .map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          </CardBody>
        </Card>
      )}
      {read?.ok && read.unknownColumns.length > 0 && (
        <p className="mt-3 text-sm text-grey-600">Columns not read: {read.unknownColumns.join(", ")}.</p>
      )}

      <Card className="mt-5">
        <CardHeader
          title="Rooms"
          description="Type each guest's name in their row, give rooms, tick the rooms arriving and check them in together. Host pays puts a room's nights on the host's account."
          actions={mayEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={ticked.size === 0} onClick={startCheckIn}>
                <LogIn className="size-4" />
                Check in{ticked.size > 0 ? ` ${ticked.size}` : ""}
              </Button>
              <Button variant="secondary" disabled={inHouse.length === 0} onClick={() => setLeaving(true)}>
                <LogOut className="size-4" />
                Check out all
              </Button>
            </div>
          ) : undefined}
        />
        <CardBody className="p-0">
          {/* The table's look (DESIGN.md, Tables): a 40px grey-50 head in
              12px capitals, hairlines between rows. On a phone it scrolls
              inside the card, never the page. */}
          <div className="overflow-x-auto scrollbar-quiet">
            <table className="w-full text-base border-collapse">
              <thead className="bg-grey-50 border-b border-grey-200">
                <tr className="[&>th]:px-4 [&>th]:h-10 [&>th]:whitespace-nowrap [&>th]:text-xs [&>th]:font-semibold [&>th]:text-grey-600">
                  {mayEdit && (
                    <th className="w-12">
                      <Checkbox aria-label="Tick every room arriving"
                        checked={due.length > 0 && due.every((r) => ticked.has(r.reservationId))}
                        disabled={due.length === 0}
                        onCheckedChange={(on) => setTicked(on ? new Set(due.map((r) => r.reservationId)) : new Set())} />
                    </th>
                  )}
                  <th className="text-left">Guest</th>
                  <th className="text-left">Phone</th>
                  <th className="text-left">Room</th>
                  <th className="text-left">Dates</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Own bill</th>
                  <th className="text-center">Host pays</th>
                  <th className="text-center">Lead guest</th>
                </tr>
              </thead>
              <tbody>
                {g.rooms.map((r) => {
                  const lr = rowOf.get(r.reservationId);
                  /* Named in its row while it is still to arrive (the rooming list's rule). */
                  const typing = mayEdit && lr?.editable === true;
                  const t = typed[r.reservationId] ?? { guestName: "", phone: "" };
                  return (
                  <tr key={r.reservationId} className="border-b border-grey-100 last:border-b-0 [&>td]:align-middle">
                    {mayEdit && (
                      <td className="px-4 py-3">
                        <Checkbox aria-label={`Check in ${r.guest}`}
                          checked={ticked.has(r.reservationId)} disabled={r.status !== "confirmed"}
                          onCheckedChange={(on) => setTicked((s) => {
                            const n = new Set(s);
                            if (on) n.add(r.reservationId); else n.delete(r.reservationId);
                            return n;
                          })} />
                      </td>
                    )}
                    <td className="px-4 py-2.5 min-w-60">
                      {typing ? (
                        /* A room with no name yet shows "Guest 3 · …" greyed (D8-3). */
                        <Input aria-label={`Guest name, ${r.reference}`} value={t.guestName} maxLength={120}
                          placeholder={lr?.awaitingName ? r.guest : undefined}
                          onChange={(e) => type(r.reservationId, "guestName", e.target.value)} />
                      ) : (
                        <span className={cn("font-medium", lr?.awaitingName ? "text-grey-500" : "text-ink-900")}>{r.guest}</span>
                      )}
                      {/* It opens the stay: a link, so orange (the Tappable Rule). */}
                      <Link
                        to={`/h/${hotelId}/stay?res=${r.reservationId}`}
                        className="block text-xs tabular text-brand-orange-700 hover:underline underline-offset-4"
                      >
                        {r.reference}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 min-w-40">
                      {typing ? (
                        <Input aria-label={`Phone, ${r.reference}`} value={t.phone} inputMode="tel"
                          placeholder={lr?.awaitingName && organiser?.phone ? organiser.phone : "-"}
                          onChange={(e) => type(r.reservationId, "phone", e.target.value)} />
                      ) : (
                        <span className="tabular text-sm">{lr?.phone ?? "-"}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {/* A dash once they have left. The assignment is
                          released, and printing a room number would put
                          somebody back in a room they have vacated. */}
                      {r.room ? (
                        <span className="tabular">{r.room}</span>
                      ) : mayEdit && r.status === "confirmed" ? (
                        <Button size="sm" variant="secondary" loading={busy === `room:${r.reservationId}`}
                          onClick={() => void assign(r)}>
                          Give a room
                        </Button>
                      ) : (
                        <span className="text-grey-500">-</span>
                      )}
                      <span className="block text-xs text-grey-500">
                        {r.roomType}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="tabular text-sm whitespace-nowrap">
                        {dateShort(r.checkIn)} → {dateShort(r.checkOut)}
                      </span>
                      <span className="block text-xs text-grey-500 whitespace-nowrap">
                        {r.nights} {r.nights === 1 ? "night" : "nights"}{" "}
                        <StatusPill className="ml-1" tone={STATUS_TONE[stateOf(r)] ?? "neutral"}>
                          {STATUS_WORD[stateOf(r)] ?? r.status.replace("_", " ")}
                        </StatusPill>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular">
                      {money(r.agreedRate)}
                    </td>
                    <td className="px-4 py-3 text-right tabular">
                      {owed(r.balance)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => void toggle(r)}
                        disabled={busy === r.reservationId}
                        aria-pressed={r.routed}
                        aria-label={`Host pays for ${r.guest}`}
                        className={cn(
                          "press size-11 rounded-lg border inline-grid place-items-center align-middle",
                          "cursor-pointer",
                          "disabled:opacity-50 disabled:cursor-not-allowed",
                          r.routed
                            ? "bg-ink-900 border-ink-900 text-white"
                            : "bg-white border-grey-300 hover:border-grey-400",
                        )}
                      >
                        {r.routed && <Check className="size-4" />}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {/* Only a room that still stands can lead (D22-52). */}
                      <button
                        type="button"
                        onClick={() => void lead(r)}
                        disabled={busy !== null || r.reservationId === g.leadId
                          || ["cancelled", "void", "no_show"].includes(r.status)}
                        aria-pressed={r.reservationId === g.leadId}
                        aria-label={`${r.guest} leads the group`}
                        className={cn(
                          "press size-11 rounded-lg border inline-grid place-items-center align-middle",
                          "cursor-pointer",
                          "disabled:cursor-not-allowed",
                          r.reservationId === g.leadId
                            ? "bg-ink-900 border-ink-900 text-white"
                            : "bg-white border-grey-300 hover:border-grey-400 disabled:opacity-50",
                        )}
                      >
                        {r.reservationId === g.leadId && <Flag className="size-4" />}
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardBody>
        {mayEdit && list.data && (
          <CardBody className="flex flex-wrap items-center gap-3 border-t border-grey-100">
            <Button variant="secondary" disabled={saveReason !== null} loading={busy === "names"}
              onClick={() => void saveNames()}>
              Save names
            </Button>
            <span className="text-sm text-grey-600">
              {saveReason ?? `${changed.length} ${changed.length === 1 ? "room" : "rooms"} will take the name typed.`}
            </span>
          </CardBody>
        )}
      </Card>

      {/* CHECK IN, one room after the other in check-in's own window: the
          name first where there is none, then the ID (D8-3). */}
      {queue.length > 0 && current.data && (
        <CheckInFlow key={current.data.id} hotelId={hotelId} stay={current.data} businessDate={BUSINESS_DATE}
          open step={`Room ${queued - queue.length + 1} of ${queued}`}
          onOpenChange={(o) => { if (!o) { setQueue([]); refresh(); } }}
          onDone={nextRoom} />
      )}
      {assigning && (
        <AssignRoomFlow hotelId={hotelId} stay={assigning} open
          onOpenChange={(o) => { if (!o) { setAssigning(null); refresh(); } }} />
      )}
      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent title="Check out all"
          description={`${g.name}: the rooms in house whose own bill is settled.`}
          footer={
            <div className="grid w-full grid-cols-2 gap-2">
              <Button variant="secondary" disabled={busy === "out"} onClick={() => setLeaving(false)}>Cancel</Button>
              <Button variant="primary" loading={busy === "out"} disabled={leavable.length === 0}
                onClick={() => void checkOutAll()}>
                <LogOut className="size-4" />
                Check out {leavable.length}
              </Button>
            </div>
          }>
          <div className="space-y-3 text-base" data-check-out-all>
            <p>
              {leavable.length === 0 ? "No room can leave yet: every room in house still owes on its own bill."
                : `${leavable.length} ${leavable.length === 1 ? "room checks" : "rooms check"} out: `
                  + leavable.map((r) => r.room ?? r.guest).join(", ") + "."}
            </p>
            {owing.length > 0 && (
              <div>
                <p className="text-sm font-medium text-ink-900">Still owing, not checked out</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {owing.map((r) => (
                    <li key={r.reservationId} className="flex justify-between gap-4">
                      <span>{r.guest}{r.room ? `, room ${r.room}` : ""}</span>
                      <span className="tabular">{money(r.balance)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-sm text-grey-600">
              The host&rsquo;s bill is settled below, on the host&rsquo;s account. A room leaving late or early is
              refused here with why; check it out from its own stay.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── The host's account ───────────────────────────────────── */}
      {g.master && (
        <Card className="mt-5">
          <CardHeader
            title="The host's account"
            description={`Billed to ${billTo}. Every line says which room it is for.`}
          />
          {g.master.lines.length === 0 ? (
            <CardBody>
              <p className="text-grey-500">
                Nothing has been charged to the host yet. Route a room above,
                and tonight&rsquo;s audit will post it here.
              </p>
            </CardBody>
          ) : (
            /* List rows (the Rhythm Rule): 12px, at least 56px, a hairline
               between, every row's words at the same x. */
            <ul className="divide-y divide-grey-100 px-4">
              {g.master.lines.map((l, i) => (
                <li key={i} className="flex items-center gap-3 py-3 min-h-14">
                  <span className="w-24 shrink-0 tabular text-sm text-grey-500">
                    {dateShort(l.date)}
                  </span>
                  <span className="flex-1 min-w-0">
                    {l.description}
                    {l.room && (
                      <span className="ml-2 text-sm text-grey-500">
                        Room {l.room}
                      </span>
                    )}
                  </span>
                  <span className="tabular font-medium">{money(l.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          {(mayPay || mayInvoice || g.master.invoice) && (
            <CardBody className="flex flex-wrap items-center gap-2 border-t border-grey-100">
              {mayPay && (
                <SettleDialog
                  payer={billTo}
                  primary={g.master.balance > 0}
                  balance={g.master.balance}
                  businessDate={BUSINESS_DATE}
                  credit="host"
                  /* Cash to the rupee, as a room bill (D27-337 (c)). */
                  roundCash
                  pay={(input, key) => settleGroupBill(hotelId, g.id, input, key)}
                  onDone={() => void qc.invalidateQueries()}
                />
              )}
              {g.master.invoice ? (
                <Link
                  to={`/h/${hotelId}/invoices/doc/${g.master.invoice}`}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-orange-700 hover:underline underline-offset-4"
                >
                  <FileText className="size-4" />
                  Tax invoice <span className="tabular">{g.master.invoice}</span>
                </Link>
              ) : mayInvoice && (
                <Tooltip content={notYet}>
                  <span>
                    <Button
                      size="sm"
                      variant={notYet ? "secondary" : "primary"}
                      disabled={notYet !== "" || issue.isPending}
                      onClick={() => { issue.reset(); setConfirming(true); }}
                    >
                      <FileText className="size-4" />
                      Issue tax invoice
                    </Button>
                  </span>
                </Tooltip>
              )}
            </CardBody>
          )}
        </Card>
      )}

      <IssueInvoiceDialog
        hotelId={hotelId}
        about={confirming ? `${g.name} · the host's account` : null}
        billTo={billTo}
        pending={issue.isPending}
        error={issue.isError ? issue.error : null}
        onKeep={() => setConfirming(false)}
        onIssue={() => issue.mutate()}
      />

      <p className="mt-5 text-sm text-grey-600">
        Changing who pays affects nights <b>not yet charged</b>. The audit
        posts one night at a time, so anything already on a folio stays where
        it was posted - moving it is a reversal and a re-post on the folio,
        with a reason beside it.
      </p>
    </Page>
  );
}
