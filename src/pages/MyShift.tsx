import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import {
  ArrowRight, BedDouble, Check, ChevronRight, FileText, KeyRound, LogIn, LogOut, Send, Sparkles, type LucideIcon,
} from "lucide-react";
import {
  Page, PageHeader, Card, CardHeader, CardBody, Button, Textarea, StatusPill, Skeleton, IconChip,
  ReadFailed, readError, toast,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { money, dateLong, dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { mayReach } from "@/components/app/navigation";
import {
  getMyShift, addShiftNote, markShiftNoteDone, type ShiftNote, type MyShift, type TodoBooking,
} from "@/data/repositories/myShift";
import type { Stay } from "@/data/repositories";
import { getNightAudit, type AuditBlocker, type CashDrawer } from "@/modules/night-audit";
import { AssignRoomFlow, getHouseNow, getStay } from "@/modules/front-desk";
import { confirmWaiting, viewVoucher, Voucher } from "@/modules/reservations";
import { getDueOut } from "@/modules/reports";

/* ══════════════════════════════════════════════════════════════════
   MY SHIFT (the owner, 4 December 2026)

   "The person comes here, starts their shift, and sees all the cash that
   has been given to them." After Viman Nagar's drawer was left open
   overnight and one float counted twice (docs/incidents/2026-12-04-...).

   A simplified view of what other screens already hold, read through their
   own doors: the desk's drawers are the Night audit's Cash section
   (finance's drawersOfDay), the day its checklist, the house the Rooms
   board's count. Nothing about money is decided here: Start my shift and
   End my shift open Cashiering, whose count opens and closes a drawer. Only
   the handover notes are new (295).
   ══════════════════════════════════════════════════════════════════ */

const NOTE_MAX = 500;

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params["code"] ?? fallback ?? "";
}

/* Where a blocker of tonight's audit is put right. */
function blockerLink(code: string, b: AuditBlocker): string {
  if (b.id === "departures") return `/h/${code}/in-house/due-out`;
  if (b.id === "front-desk-drawer") return `/h/${code}/cashiering`;
  return `/h/${code}/night-audit`;
}

/* The open route's own refusal (finance/cashier.ts POST /open), so the
   sentence here and the one Cashiering would give are the same. */
const stillOpen = (d: CashDrawer) => {
  const who = d.person ?? "Somebody";
  return `${who}'s drawer is still open (since ${d.openedAt}). ${who} counts it and hands the cash `
    + "over to you; or a manager closes it for them.";
};

export default function MyShiftPage() {
  const code = useHotel();
  const role = useRole();
  const qc = useQueryClient();
  /* Closing another person's drawer: the GM and the owner, as the Night audit asks it. */
  const closesForThem = can(role, "approve", "reservation");
  const seesOwed = can(role, "view", "invoice");

  const mine = useQuery({
    queryKey: ["my-shift", code], queryFn: () => getMyShift(code), enabled: Boolean(code), refetchInterval: 60_000,
  });
  const audit = useQuery({
    queryKey: ["night-audit", code], queryFn: () => getNightAudit(code), enabled: Boolean(code), refetchInterval: 60_000,
  });
  const house = useQuery({ queryKey: ["house-now", code], queryFn: () => getHouseNow(code), enabled: Boolean(code) });
  const due = useQuery({
    queryKey: ["my-shift-due-out", code], queryFn: () => getDueOut(code), enabled: Boolean(code) && seesOwed,
  });

  const me = mine.data;
  const cash = audit.data?.cash;
  const own = cash?.find((d) => d.staffId === me?.staffId && !d.closedAt);
  const othersOpen = (cash ?? []).filter((d) => !d.closedAt && d.staffId !== me?.staffId);
  const closed = (cash ?? []).filter((d) => d.closedAt).reverse();
  const check = (id: string) => audit.data?.checks.find((c) => c.id === id);
  const failed = readError(mine) ?? readError(audit);

  return (
    <Page>
      <PageHeader
        eyebrow={me ? `Business date · ${dateLong(me.businessDate)}` : undefined}
        title="My shift"
        description={me?.shift
          ? `Your shift ${me.shift.starts} - ${me.shift.ends}`
          : "Your drawer, what was handed over, the desk and today, in one place."}
      />

      {failed ? (
        <ReadFailed compact className="mb-5" error={failed} what="your shift"
          onRetry={() => { void mine.refetch(); void audit.refetch(); }} />
      ) : null}

      <div className="grid grid-cols-12 gap-3">
        {/* ── 0 · To do (the owner, 5 December) ─────────────────── */}
        <Todo code={code} todo={me?.todo}
          checkIns={check("arrivals")?.count} checkOuts={check("departures")?.count}
          onChange={() => void qc.invalidateQueries({ queryKey: ["my-shift", code] })} />

        {/* ── 1 · My drawer ─────────────────────────────────────── */}
        <Card className="col-span-12 xl:col-span-7">
          <CardHeader title="My drawer"
            description={own ? `Open since ${own.openedAt}` : "Not open"} />
          <CardBody>
            {!me || !cash ? (
              <Skeleton className="h-32" />
            ) : own ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-grey-600">You are holding</p>
                  {own.shiftEnded && (
                    <StatusPill tone="danger">Shift ended {own.shiftEnded}, drawer still open</StatusPill>
                  )}
                </div>
                <p className="-mt-3 text-2xl font-semibold tabular tracking-[-0.022em] text-ink-900">{money(own.expected)}</p>
                <dl className="border-t border-grey-100 pt-1.5">
                  <Row label={own.floatFrom.length ? `Opening float, from ${own.floatFrom.join(", ")}` : "Opening float"}
                       value={money(own.opening)} />
                  <Row label="Cash taken" value={money(own.cashTaken)} />
                  <Row label="Cash refunded" value={money(own.cashRefunded)} />
                  <Row label="Cash in" value={money(own.moneyIn)} />
                  <Row label="Paid out and to the safe" value={money(own.moneyOut)} />
                </dl>
                <div className="flex flex-wrap items-center gap-3">
                  {/* Cash (the owner, 5 December): two doors that exist, no money
                      decided here. End my shift is Cashiering's count and close;
                      Deposit is Cash deposits, for whoever that screen lets in. */}
                  <Button asChild variant="primary">
                    <Link to={`/h/${code}/cashiering`}>End my shift <ArrowRight className="size-4" /></Link>
                  </Button>
                  {mayReach(role, "/h/:code/cash-deposits") && (
                    <Button asChild variant="secondary">
                      <Link to={`/h/${code}/cash-deposits`}>Deposit</Link>
                    </Button>
                  )}
                  <p className="text-sm text-grey-500">End your shift: count and close your drawer in Cashiering, and hand the float over by name.</p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {me.waiting.length > 0 ? (
                  <>
                    <p className="text-sm text-grey-600">Handed to you</p>
                    <p className="-mt-3 text-2xl font-semibold tabular tracking-[-0.022em] text-ink-900">
                      {money(me.waiting.reduce((s, w) => s + w.amount, 0))}
                    </p>
                    <dl className="border-t border-grey-100 pt-1.5">
                      {me.waiting.map((w, i) => (
                        <Row key={i} label={`From ${w.from ?? "-"} · ${w.at}`} value={money(w.amount)} />
                      ))}
                    </dl>
                  </>
                ) : (
                  <p className="text-sm text-grey-600">
                    Nothing was handed to you. Your drawer opens at ₹0 the first time you take cash.
                  </p>
                )}
                {othersOpen[0] && (
                  <p className="rounded-md bg-brand-yellow-50 px-3 py-2 text-sm text-brand-yellow-800">
                    {stillOpen(othersOpen[0])}
                    {othersOpen[0].shiftEnded && ` Shift ended ${othersOpen[0].shiftEnded}, drawer still open.`}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  {othersOpen[0] ? (
                    /* Rule 6: refused, with the reason above, as the open route would. */
                    <Button variant="primary" disabled>Start my shift</Button>
                  ) : (
                    <Button asChild variant="primary">
                      <Link to={`/h/${code}/cashiering`}>Start my shift <ArrowRight className="size-4" /></Link>
                    </Button>
                  )}
                  <p className="text-sm text-grey-500">Count what you were given in Cashiering: your drawer opens on it.</p>
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        {/* ── 2 · Handed over today ─────────────────────────────── */}
        <Card className="col-span-12 xl:col-span-5">
          <CardHeader title="Handed over today" description="Every drawer closed today: what was kept, and for whom." />
          {!cash ? <CardBody><Skeleton className="h-24" /></CardBody> : closed.length === 0 ? (
            <CardBody><p className="text-sm text-grey-500">No drawer closed today yet.</p></CardBody>
          ) : (
            <ul className="divide-y divide-grey-200 px-4">
              {closed.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink-900">
                      {d.person ?? "-"}
                      {d.kept != null && d.kept > 0 && <> → {d.handedTo ?? "-"}</>}
                    </p>
                    <p className="text-xs text-grey-500">
                      Closed {d.closedAt}{d.closedBy ? `, by ${d.closedBy} for them` : ""}
                      {d.kept === 0 ? " · nothing kept, all to deposit" : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-medium tabular text-grey-700">
                    {d.kept == null ? "-" : money(d.kept)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* ── 3 · The desk now ──────────────────────────────────── */}
        <Card className="col-span-12 xl:col-span-5">
          <CardHeader title="The desk now" />
          <CardBody className="space-y-4">
            {!cash ? <Skeleton className="h-16" /> : othersOpen.length === 0 ? (
              <p className="text-sm text-grey-500">No other drawer is open.</p>
            ) : (
              <ul className="divide-y divide-grey-200">
                {othersOpen.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0">
                    <p className="min-w-0 flex-1 text-sm text-ink-900">
                      {d.person ?? "-"}'s drawer
                      <span className="block text-xs text-grey-500">open since {d.openedAt}</span>
                    </p>
                    {d.shiftEnded && <StatusPill tone="danger">Shift ended {d.shiftEnded}</StatusPill>}
                    {closesForThem && (
                      <Link to={`/h/${code}/cashiering?drawer=${d.id}`}
                        className="inline-flex items-center gap-1 text-sm text-brand-orange-700 hover:underline pointer-coarse:min-h-11">
                        Close for them <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {me && me.tills.length > 0 && (
              <div className="border-t border-grey-100 pt-3">
                <p className="text-sm font-medium text-ink-900">Restaurant till</p>
                <ul className="mt-1">
                  {me.tills.map((t) => (
                    <li key={t.outlet} className="flex items-center justify-between gap-3 py-1">
                      <span className="text-sm text-grey-700">
                        {t.outlet}
                        <span className="ml-2 text-xs text-grey-500">{t.orders} orders today</span>
                      </span>
                      <StatusPill tone={t.closed ? "success" : t.orders > 0 ? "warning" : "neutral"}>{t.closed ? "Day closed" : "Day not closed"}</StatusPill>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-grey-500">Counted at its own day end, never added to the desk's cash.</p>
              </div>
            )}
          </CardBody>
        </Card>

        {/* ── 4 · Today, and tonight's audit ───────────────────── */}
        <Card className="col-span-12 xl:col-span-7">
          <CardHeader title="Today" />
          <CardBody className="space-y-4">
            {/* Levelled through subgrid (the Level Rule): a label that wraps
                never pushes its figure below its neighbours'. */}
            <div className="grid grid-cols-2 grid-rows-[repeat(6,auto)] gap-x-2 gap-y-2 xl:grid-cols-4 xl:grid-rows-[auto_auto_auto] xl:gap-y-0">
              <Count icon={LogIn} label="Still to arrive" n={check("arrivals")?.count} to={`/h/${code}/arrivals`} />
              <Count icon={LogOut} label="Still to leave" n={check("departures")?.count} to={`/h/${code}/in-house/due-out`}
                note={due.data && due.data.owing > 0 ? `${due.data.owing} owe ${money(due.data.owed)}` : undefined} />
              <Count icon={BedDouble} label="In house" n={house.data?.inHouse} to={`/h/${code}/in-house`} />
              <Count icon={Sparkles} label="Rooms to clean" n={check("housekeeping")?.count} to={`/h/${code}/housekeeping`} />
            </div>
            <div className="border-t border-grey-100 pt-3">
              <p className="text-sm font-medium text-ink-900">Tonight's audit</p>
              {!audit.data ? <Skeleton className="mt-2 h-10" /> : (audit.data.canRun.blockers ?? []).length === 0 ? (
                <p className="mt-1 flex items-center gap-1.5 text-sm text-success-600">
                  <Check className="size-4" aria-hidden /> Nothing stops tonight's audit.
                </p>
              ) : (
                <ul className="mt-1 divide-y divide-grey-100">
                  {audit.data.canRun.blockers!.map((b) => (
                    <li key={b.id} className="flex items-start gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-grey-700">{b.reason}</p>
                        {b.rooms.length > 0 && <p className="mt-0.5 text-xs text-grey-500">{b.rooms.join(" · ")}</p>}
                      </div>
                      <Link to={blockerLink(code, b)}
                        className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-sm text-brand-orange-700 hover:underline pointer-coarse:min-h-11">
                        Open <ArrowRight className="size-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardBody>
        </Card>

        {/* ── 5 · Handover notes ───────────────────────────────── */}
        <Notes code={code} notes={me?.notes} onChange={() => void qc.invalidateQueries({ queryKey: ["my-shift", code] })} />
      </div>
    </Page>
  );
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm leading-[22px]">
      <dt className="min-w-0 text-grey-500">{label}</dt>
      <dd className="shrink-0 font-medium tabular text-grey-700">{value}</dd>
    </div>
  );
}

/* A count that opens its list (the Dashboard's work tiles, quieter): a link
   to another screen, or (`onClick`) a list opened under it here. A count not
   read yet is a dash. `todo`: a job of the desk's - warm while there is some,
   and a quiet "Nothing to do" at 0 (the Signal rule: no orange zero). */
function Count({ icon: Icon, label, n, to, onClick, pressed, note, todo }: {
  icon: LucideIcon; label: string; n: number | undefined; note?: string; todo?: boolean;
  to?: string; onClick?: () => void; pressed?: boolean;
}) {
  const warm = todo && n != null && n > 0;
  const tile = cn(
    "press-tile relative row-span-3 grid grid-rows-subgrid gap-y-1 rounded-lg px-3.5 py-3 text-left ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange",
    pressed ? "bg-white ring-ink-900" : warm ? "bg-brand-orange-50 ring-brand-orange-100 hover:ring-brand-orange" : "bg-white ring-grey-200 hover:ring-grey-400",
  );
  const body = (
    <>
      <span className="flex items-center gap-2 pr-5 text-sm font-medium text-grey-600">
        <IconChip size={24}><Icon /></IconChip>{label}
        <ChevronRight className={cn("absolute right-3 top-3.5 size-4 text-grey-500", pressed && "rotate-90")} aria-hidden />
      </span>
      <span className={cn("text-xl font-semibold tabular", n == null ? "text-grey-500" : "text-ink-900")}>
        {n ?? "-"}
      </span>
      {todo && n === 0
        ? <span className="text-xs font-medium text-grey-500">Nothing to do</span>
        : <span className="text-xs font-medium text-brand-orange-700">{note}</span>}
    </>
  );
  return to
    ? <Link to={to} className={tile}>{body}</Link>
    : <button type="button" className={tile} onClick={onClick} aria-expanded={pressed}>{body}</button>;
}

/* ══════════════════════════════════════════════════════════════════
   TO DO (the owner, 5 December): reception's daily work, each with its
   count. Three lists open here, each row put right through the door that
   already does it - front desk's Assign room, the booking's Confirm, the one
   voucher's Send (and View, to print) - and the day's check-ins and
   check-outs open Arrivals and Due out. Nothing is decided on this page.
   ══════════════════════════════════════════════════════════════════ */
type ListKey = keyof MyShift["todo"];

const LISTS: Record<ListKey, { empty: string; what: string }> = {
  toAssign: { empty: "Every arrival today and tomorrow has a room.", what: "Arriving today or tomorrow with no room" },
  toConfirm: { empty: "No booking is waiting for the hotel.", what: "Waiting for the hotel to confirm" },
  vouchers: { empty: "Every confirmed booking has had its voucher.", what: "Confirmed, still to arrive, no voucher sent" },
};

function Todo({ code, todo, checkIns, checkOuts, onChange }: {
  code: string; todo: MyShift["todo"] | undefined;
  checkIns: number | undefined; checkOuts: number | undefined; onChange: () => void;
}) {
  const [openList, setOpenList] = useState<ListKey | null>(null);
  const [assigning, setAssigning] = useState<Stay | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = (k: ListKey) => setOpenList((o) => (o === k ? null : k));
  const list = openList && todo ? todo[openList] : null;

  const assign = async (b: TodoBooking) => {
    setBusy(b.id);
    const stay = await getStay(code, b.id).catch(() => null);
    setBusy(null);
    if (!stay) return toast.error("Could not open the booking", `${b.reference} could not be read. Try again.`);
    setAssigning(stay);
  };
  const confirm = async (b: TodoBooking) => {
    setBusy(b.id);
    const r = await confirmWaiting(code, b.id);
    setBusy(null);
    if (!r.ok) return toast.error("Not confirmed", r.reason);
    toast.success("Confirmed", `${b.reference}: the voucher can go now.`);
    onChange();
  };

  return (
    <Card className="col-span-12">
      <CardHeader title="To do" />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 grid-rows-[repeat(9,auto)] gap-x-2 gap-y-2 md:grid-cols-3 md:grid-rows-[repeat(6,auto)] xl:grid-cols-5 xl:grid-rows-[auto_auto_auto] xl:gap-y-0">
          <Count todo icon={KeyRound} label="Rooms to assign" n={todo?.toAssign.count}
            onClick={() => toggle("toAssign")} pressed={openList === "toAssign"} />
          <Count todo icon={Check} label="Bookings to confirm" n={todo?.toConfirm.count}
            onClick={() => toggle("toConfirm")} pressed={openList === "toConfirm"} />
          <Count todo icon={Send} label="Vouchers not sent" n={todo?.vouchers.count}
            onClick={() => toggle("vouchers")} pressed={openList === "vouchers"} />
          <Count todo icon={LogIn} label="Check-ins due" n={checkIns} to={`/h/${code}/arrivals`} />
          <Count todo icon={LogOut} label="Check-outs due" n={checkOuts} to={`/h/${code}/in-house/due-out`} />
        </div>

        {openList && list && (
          <div className="border-t border-grey-100 pt-3">
            <p className="text-sm text-grey-500">
              {LISTS[openList].what}
              {list.count > list.rows.length && ` · the first ${list.rows.length} of ${list.count}`}
            </p>
            {list.rows.length === 0 ? (
              <p className="mt-2 text-sm text-grey-600">{LISTS[openList].empty}</p>
            ) : (
              <ul className="mt-1 divide-y divide-grey-200">
                {list.rows.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink-900">{b.guest ?? "-"}</p>
                      <p className="text-xs text-grey-500 tabular">
                        {b.reference} · {b.roomType ?? "-"} · {dateShort(b.checkIn)} → {dateShort(b.checkOut)}
                      </p>
                    </div>
                    {openList === "toAssign" && (
                      <Button variant="primary" loading={busy === b.id} onClick={() => void assign(b)}>
                        <BedDouble className="size-4" /> Assign room
                      </Button>
                    )}
                    {openList === "toConfirm" && (
                      <Button variant="primary" loading={busy === b.id} onClick={() => void confirm(b)}>
                        <Check className="size-4" /> Confirm
                      </Button>
                    )}
                    {openList === "vouchers" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="ghost"
                          onClick={() => void viewVoucher(code, b.id)
                            .then((r) => { if (!r.ok) toast.error("No voucher", r.reason); })}>
                          <FileText className="size-4" /> View
                        </Button>
                        <Voucher hotelId={code} stayId={b.id} onSent={onChange} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardBody>
      {/* Front desk's own flow, opened on this booking; it refreshes every read on success. */}
      {assigning && (
        <AssignRoomFlow hotelId={code} stay={assigning} open
          onOpenChange={(o) => { if (!o) setAssigning(null); }} />
      )}
    </Card>
  );
}

function Notes({ code, notes, onChange }: { code: string; notes: ShiftNote[] | undefined; onChange: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    const res = await addShiftNote(code, text.trim());
    setBusy(false);
    if (!res.ok) return toast.error("Not added", res.reason);
    setText("");
    onChange();
  };
  const done = async (id: string) => {
    const res = await markShiftNoteDone(code, id);
    if (!res.ok) toast.error("Not marked done", res.reason);
    onChange();
  };

  return (
    <Card className="col-span-12">
      <CardHeader title="Handover notes" description="For the next person, and the one after. A note stays until somebody marks it done." />
      <CardBody className="space-y-4">
        <div className="space-y-2">
          <Textarea aria-label="A note for the desk" rows={2} maxLength={NOTE_MAX} value={text}
            placeholder="What the next person needs to know"
            onChange={(e) => setText(e.currentTarget.value)} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-grey-500 tabular">{text.length}/{NOTE_MAX}</span>
            <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void add()}>
              {busy ? "Adding…" : "Add note"}
            </Button>
          </div>
        </div>
        {!notes ? <Skeleton className="h-16" /> : notes.length === 0 ? (
          <p className="text-sm text-grey-500">No notes.</p>
        ) : (
          <ul className="divide-y divide-grey-200 border-t border-grey-100">
            {notes.map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className={cn("whitespace-pre-wrap break-words text-sm", n.done ? "text-grey-500" : "text-ink-900")}>{n.body}</p>
                  <p className="mt-0.5 text-xs text-grey-500">
                    {n.by ?? "-"} · {n.at}
                    {n.done && ` · done by ${n.doneBy ?? "-"}, ${n.doneAt}`}
                  </p>
                </div>
                {!n.done && (
                  <Button variant="secondary" size="sm" onClick={() => void done(n.id)}>
                    <Check className="size-4" /> Done
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
