import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams, Link } from "react-router";
import { Check, AlertTriangle, ArrowRight, MoonStar } from "lucide-react";
import { cn } from "@/lib/cn";
import { dateLong, dateShort, dateTime, money } from "@/lib/format";
import { ApiError } from "@/lib/api";
import { useUi } from "@/lib/ui";
import { useSession, useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import {
  Page, PageHeader, Card, CardHeader, CardBody, Button, StatusPill, Skeleton, Tooltip,
  ErrorState, EmptyState, DataTable, Term, IconChip, type Column,
  Dialog, DialogContent, DialogClose, Checkbox, Field, fieldProps, Textarea, Spinner,
} from "@/components/ui";
import { describeError } from "@/components/ui/States";
import {
  getNightAudit, runNightAudit, listClosedDays, listUndos,
  type NightAuditResult, type ClosedDay, type CashDrawer,
} from "@/modules/night-audit/data/nightAudit";
import { CorrectDay } from "@/modules/night-audit/components/CorrectDay";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* The closed days in a file (D27-383 item 1), newest first. Nothing
   recorded is a dash, never 0. */
const DAY_EXPORT: ExportColumn<ClosedDay>[] = [
  { label: "Day", value: (d) => d.businessDate, kind: "date" },
  { label: "Run by", value: (d) => d.ranBy },
  { label: "Started", value: (d) => d.startedAt, kind: "datetime" },
  { label: "Finished", value: (d) => d.completedAt, kind: "datetime" },
  { label: "Rooms charged", value: (d) => d.roomsPosted, kind: "count" },
  { label: "Room revenue posted", value: (d) => d.revenuePosted, kind: "money" },
  { label: "No shows", value: (d) => d.noShows, kind: "count" },
  { label: "Corrections", value: (d) => d.corrections, kind: "count" },
  { label: "Room revenue corrected", value: (d) => d.correctedRevenue, kind: "money" },
  { label: "Closed early because", value: (d) => d.earlyReason },
  { label: "Closed early by", value: (d) => d.earlyBy },
];

/* ══════════════════════════════════════════════════════════════════
   NIGHT AUDIT

   The checklist is the part a manager reads; the roll-over is the
   part the machine does.

   Run was disabled for six checkpoints, with the reason written on it:
   "the business date is a constant in this stage — posting room
   charges without advancing the date would double-charge every
   occupied room the next time anyone pressed the button." CP11 met
   that condition. The date comes from night_audit_runs now, and this
   button is what writes to it.

   `canRun` is not computed here. It comes from the same function the
   server uses to refuse the request, so a button that looks pressable
   and a request that gets refused cannot disagree — which is what
   Rule 6 is actually for.
   ══════════════════════════════════════════════════════════════════ */

export default function NightAuditPage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params.code ?? fallback;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["night-audit", hotelId],
    queryFn: () => getNightAudit(hotelId),
  });

  /* The days this property has closed (D17-13). Invalidated with
     everything else when a run succeeds. */
  const closedDays = useQuery({
    queryKey: ["night-audit-closed-days", hotelId],
    queryFn: () => listClosedDays(hotelId),
  });

  /* Audits cancelled from the Admin section (D27-390). */
  const undos = useQuery({
    queryKey: ["night-audit-undos", hotelId],
    queryFn: () => listUndos(hotelId),
  });

  const queryClient = useQueryClient();
  const [result, setResult] = useState<NightAuditResult | null>(null);
  /* D27-117 (QA NA-1): the audit asks first. It closed the day on one click,
     and a closed day cannot be edited. */
  const [confirming, setConfirming] = useState(false);
  /* D27-389: the window's tick box, and the reason the 16 hours ask for. */
  const [checked, setChecked] = useState(false);
  const [earlyReason, setEarlyReason] = useState("");

  /* Correcting a closed day (D22-18): the owner, an administrator and the GM
     (D24-3), this month and last (D24-5). Anybody else sees a day's
     corrections, not the form. */
  const role = useRole();
  const canCorrect = can(role, "approve", "reservation");
  const [correcting, setCorrecting] = useState<string | null>(null);
  /* Closing the day is the right the server's gate asks (roleGate CLOSE_DAY:
     `invoice` create). A role without it - the Revenue Manager, the Viewer -
     is not shown Run at all (the owner's D27-305). */
  const mayClose = can(role, "create", "invoice");
  /* Closing another person's drawer for them (the owner, 4 December): the GM
     and the owner - the same three as correcting a day, which is exactly the
     server's app.manages_hotel. */
  const closesForThem = canCorrect;

  const run = useMutation({
    /* A day already closed comes back refused WITH its record (D17-12).
       Somebody else closed it, so the history here is out of date too. */
    onError: (e) => {
      if (e instanceof ApiError && (e.body as NightAuditResult | undefined)?.alreadyClosed) {
        void queryClient.invalidateQueries({ queryKey: ["night-audit-closed-days", hotelId] });
      }
    },
    /* The day the heading names, not whatever day the server is on. A
       screen that did not see the day close elsewhere would otherwise
       close tomorrow (NA-2); sent, the server refuses it instead. */
    mutationFn: (v: { day: string; reason?: string }) => runNightAudit(hotelId, v.day, v.reason),
    onSuccess: async (r) => {
      setResult(r);
      /* The business date has MOVED. Two things are now stale, and
         only invalidating the first is how this shipped broken once:

           · every cached query, computed against the old date
           · BUSINESS_DATE itself, which the session learned at sign-in
             and nothing else updates

         Refresh first. Invalidating queries that then refetch against
         a stale date just caches the wrong answer again. */
      await useSession.getState().refresh();
      await queryClient.invalidateQueries();
    },
  });

  const attention = data?.checks.filter((c) => c.state === "attention") ?? [];

  const refusal = run.error instanceof ApiError
    ? (run.error.body as NightAuditResult | undefined)
    : undefined;
  const alreadyMade = refusal?.alreadyClosed ? refusal.record : undefined;

  return (
    <Page>
      <PageHeader
        title="Night audit"
        description={
          data
            ? <>The <Term name="nightAudit">night audit</Term> is closing {dateLong(data.businessDate)} and opening {dateLong(data.nextBusinessDate)}.</>
            : <>The <Term name="nightAudit">night audit</Term> closes the business date.</>
        }
        badge={
          data ? (
            <StatusPill tone={attention.length ? "warning" : "success"}>
              {attention.length
                ? `${attention.length} to look at`
                : "Nothing outstanding"}
            </StatusPill>
          ) : undefined
        }
      />

      {error ? (
        <Card>
          <ErrorState
            title="The pre-flight checks did not run"
            description="Do not close the date on an unread checklist. Try again."
            error={error}
            onRetry={() => refetch()}
          />
        </Card>
      ) : isLoading || !data ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <>
          {/* One card of rows (the Rhythm Rule's list row: 12px top and
              bottom, a hairline between, every row's words at the same x). */}
          <Card className="mb-5">
          <ul className="divide-y divide-grey-100 px-4">
            {data.checks.map((c) => (
              <li key={c.id}>
                <div className="flex items-start gap-3.5 py-3 min-h-14">
                  <IconChip tone={c.state === "ok" ? "green" : "yellow"} className="mt-0.5">
                    {c.state === "ok" ? <Check /> : <AlertTriangle />}
                  </IconChip>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className="text-sm font-medium text-ink-900">{c.label}</p>
                      <span
                        className={cn(
                          "text-sm tabular font-semibold",
                          c.state === "ok" ? "text-grey-500" : "text-brand-yellow-800",
                        )}
                      >
                        {c.count}
                      </span>
                    </div>
                    <p className="text-sm text-grey-600 mt-0.5 leading-relaxed">{c.detail}</p>
                  </div>

                  {c.link && c.count > 0 && (
                    <Link
                      to={c.link}
                      className={cn(
                        "inline-flex items-center gap-1.5 text-sm text-brand-orange-700 hover:underline shrink-0 mt-0.5",
                        /* The action on the card, not a word in a
                           sentence — 53x20px is a link, and this is
                           a button wearing a link's clothes. */
                        "pointer-coarse:min-h-11",
                      )}
                    >
                      Open
                      <ArrowRight className="size-3.5" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          </Card>

          {/* The desk's cash, drawer by drawer (the owner, 4 December). */}
          {/* Only for a role that reads payments (Q3); the server sends
              nothing to anyone else. */}
          {data.cash && can(role, "view", "payment") && <CashSection drawers={data.cash} />}

          <Card>
            <CardBody className="flex flex-col sm:flex-row sm:items-center gap-4">
              <IconChip><MoonStar /></IconChip>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink-900">
                  Run the audit and roll to {dateLong(data.nextBusinessDate)}
                </p>
                <p className="text-sm text-grey-600 mt-0.5 leading-relaxed">
                  {data.canRun.reason}
                </p>
                {/* A drawer left open: the GM or the owner closes it for its
                    holder, counted, with the reason (the owner, 4 December). */}
                {closesForThem && (data.canRun.blockers ?? [])
                  .flatMap((b) => b.drawers ?? []).map((d) => (
                  <p key={d.id} className="mt-1.5 flex items-center gap-3 text-sm text-grey-700">
                    {d.who}'s drawer, open since {d.opened}
                    {d.shiftEnded && (
                      <span className="text-brand-red-700">shift ended {d.shiftEnded}, drawer still open</span>
                    )}
                    <Link to={`/h/${hotelId}/cashiering?drawer=${d.id}`}
                      className="inline-flex items-center gap-1 text-brand-orange-700 hover:underline pointer-coarse:min-h-11">
                      Close for them <ArrowRight className="size-3.5" />
                    </Link>
                  </p>
                ))}
                <p className="text-2xs text-grey-500 mt-1.5">
                  Last run: {data.lastRun ?? "never - this property has not closed a date in this system"}
                </p>
              </div>
              {mayClose && (
              <Tooltip content={data.canRun.reason ?? ""}>
                {/* Rule 6: refused, visible, and explained — not removed.
                    Removed only for a role that may never run it (D27-305). */}
                <span className="shrink-0">
                  <Button variant="primary"
                    disabled={!data.canRun.allowed || run.isPending}
                    onClick={() => { setChecked(false); setEarlyReason(""); setConfirming(true); }}
                  >
                    {run.isPending ? "Closing the day…" : "Run night audit"}
                  </Button>
                </span>
              </Tooltip>
              )}
              <Dialog open={confirming} onOpenChange={setConfirming}>
                <DialogContent title={`Close ${dateLong(data.businessDate)}?`} size="sm">
                  <div className="space-y-4">
                    {/* The second look (D27-389): the three facts that would
                        have stopped 1 November's second audit, read before
                        the box can be ticked. */}
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-grey-600">Closing</dt>
                      <dd className="font-medium text-ink-900">{dateLong(data.businessDate)}</dd>
                      <dt className="text-grey-600">Today at the hotel</dt>
                      <dd className="font-medium text-ink-900">
                        {data.calendarDate ? dateLong(data.calendarDate) : "-"}
                      </dd>
                      <dt className="text-grey-600">Last audit</dt>
                      <dd className="font-medium text-ink-900">
                        {data.lastCompletedAt ? dateTime(data.lastCompletedAt) : "never"}
                      </dd>
                    </dl>
                    {data.early && (
                      <p className={cn("text-sm leading-relaxed rounded-md px-3 py-2",
                        data.early.may === "warning"
                          ? "bg-brand-red-50 text-brand-red-700 font-medium"
                          : "bg-brand-yellow-50 text-brand-yellow-800")}>
                        {data.early.may === "warning" ? "Warning: the" : "The"} last audit finished
                        at {data.early.lastClock}, {data.early.hours} hours ago - less than 16.
                        Say why this day closes so soon. The reason is kept with the audit.
                      </p>
                    )}
                    {data.early && (
                      <Field label="Why now" required>
                        {(p) => (
                          <Textarea {...fieldProps(p)} rows={2} maxLength={500}
                            value={earlyReason} onChange={(e) => setEarlyReason(e.target.value)} />
                        )}
                      </Field>
                    )}
                    <p className="text-base text-grey-700 leading-relaxed">
                      The property moves to {dateLong(data.nextBusinessDate)}. Tonight's
                      room charges are posted to every guest in house and arrivals who
                      did not come {data.automatic?.unarrived === "cancel" ? "are cancelled" : "become no-shows"}. A closed day cannot be edited, only
                      corrected afterwards.
                    </p>
                    <Checkbox checked={checked} onCheckedChange={setChecked}
                      label="I have checked the day being closed, today's date and the last audit." />
                    <div className="flex gap-2">
                      <DialogClose asChild>
                        <Button variant="secondary" className="flex-1">Cancel</Button>
                      </DialogClose>
                      <Button variant="primary" className="flex-1"
                        disabled={!checked || (Boolean(data.early) && !earlyReason.trim())}
                        onClick={() => {
                          setConfirming(false);
                          run.mutate({ day: data.businessDate, reason: data.early ? earlyReason.trim() : undefined });
                        }}>
                        Close {dateShort(data.businessDate)}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
              {/* WHAT IT IS DOING (UXF-30): the close's steps while it runs,
                  not only "Closing the day…"; the card below says what each did. */}
              {run.isPending && (
                <ul className="mt-4 space-y-1.5 text-sm text-grey-700" aria-live="polite" data-audit-stages>
                  {["Tonight's room charges", "Arrivals who did not come", "Allotment rooms back on sale",
                    "The restaurant's day"].map((s) => (
                    <li key={s} className="flex items-center gap-2"><Spinner />{s}</li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {alreadyMade ? (
            /* Not a failure: the day IS closed. Said, and shown. */
            <Card className="mt-4">
              <CardBody className="space-y-1.5">
                <p className="text-sm font-medium text-ink-900">
                  {describeError(run.error).message}
                </p>
                <p className="text-sm text-grey-600">
                  Nothing was run again. The record that was made:
                </p>
                <p className="text-sm text-grey-600 tabular">
                  Ran by {alreadyMade.ranBy ?? "-"}
                  {" · "}closed {dateTime(alreadyMade.completedAt)}
                  {" · "}rooms posted {orDash(alreadyMade.roomsPosted)}
                  {" · "}room revenue {moneyOrDash(alreadyMade.revenuePosted)}
                  {" · "}no-shows {orDash(alreadyMade.noShows)}
                </p>
              </CardBody>
            </Card>
          ) : run.isError && (
            <Card className="mt-4 border-brand-red-100 bg-brand-red-50">
              <CardBody>
                <p className="text-sm text-brand-red-700">
                  {describeError(run.error).message ??
                    "The day was not closed. Nothing was changed."}
                </p>
                {/* The rooms a refusal names, each with why: the automatic
                    steps' guests left for the desk (D22D-8). */}
                {(data?.automatic?.extend || data?.automatic?.checkOut)
                  && (refusal?.blockers ?? []).flatMap((b) => b.rooms).length > 0 && (
                  <ul className="mt-1.5 text-sm text-brand-red-700 space-y-0.5" data-refused-rooms>
                    {(refusal?.blockers ?? []).flatMap((b) => b.rooms).map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
              </CardBody>
            </Card>
          )}

          {/* THE LAST AUDIT RAN BY ITSELF: nobody saw its green card, so the page
              shows what it did, until a person runs the next. */}
          {!result?.ok && data.lastAutomatic && (
            <Card className="mt-4 border-success-100 bg-success-50" data-last-automatic>
              <CardBody className="space-y-1.5">
                <p className="text-sm font-medium text-success-600">
                  {dateLong(data.lastAutomatic.businessDate)} was closed by the automatic night audit, {dateTime(data.lastAutomatic.completedAt)}.
                </p>
                <p className="text-base text-success-600">
                  {orDash(data.lastAutomatic.roomsPosted)} room{data.lastAutomatic.roomsPosted === 1 ? "" : "s"} posted
                  {" · "}{moneyOrDash(data.lastAutomatic.revenuePosted)}
                  {data.lastAutomatic.noShows
                    ? ` · ${data.lastAutomatic.noShows} no-show${data.lastAutomatic.noShows === 1 ? "" : "s"}` : ""}
                </p>
                <ByItself automatic={data.lastAutomatic.automatic} leftForTheDesk={data.lastAutomatic.leftForTheDesk} />
              </CardBody>
            </Card>
          )}

          {result?.ok && (
            <Card className="mt-4 border-success-100 bg-success-50">
              <CardBody className="space-y-1.5">
                <p className="text-sm font-medium text-success-600">
                  {dateLong(result.businessDate)} is closed.
                  {result.nextBusinessDate
                    ? ` The property is now operating in ${dateLong(result.nextBusinessDate)}.`
                    : ""}
                </p>
                {/* The shift's end, readable (UXF-30): body size, and a
                    missing count is a dash, never "0 rooms posted". */}
                <p className="text-base text-success-600">
                  {orDash(result.roomsPosted ?? null)} room
                  {result.roomsPosted === 1 ? "" : "s"} posted
                  {typeof result.revenuePosted === "number"
                    ? ` · ${money(result.revenuePosted)}`
                    : ""}
                  {result.complimentary
                    ? ` · ${result.complimentary} complimentary, not charged`
                    : ""}
                  {result.noShows
                    ? ` · ${result.noShows} no-show${result.noShows === 1 ? "" : "s"}`
                    : ""}
                  {/* Allotments past their release (267, D27-383 item 8). */}
                  {result.allotmentRoomsReleased
                    ? ` · ${result.allotmentRoomsReleased} allotment room${result.allotmentRoomsReleased === 1 ? "" : "s"} back on sale`
                    : ""}
                </p>

                {/* What the hotel's switches did by themselves (D22D-8):
                    nothing drawn with them off. */}
                <ByItself automatic={result.automatic} leftForTheDesk={result.leftForTheDesk} />

                {/* ── The restaurant's day ───────────────────────
                    READ, not posted. Every rupee here is already on the
                    ledger from when the till settled the order; the
                    audit states the day rather than adding to it. A
                    second copy would double the takings. */}
                {result.restaurant
                  && (result.restaurant.orders > 0 || (result.restaurant.voided ?? []).length > 0
                      || (result.restaurant.noCharge ?? []).length > 0) && (
                  <div className="pt-2 mt-2 border-t border-success-100">
                    <p className="text-2xs text-success-600">
                      Restaurant · {result.restaurant.orders} order
                      {result.restaurant.orders === 1 ? "" : "s"}
                      {result.restaurant.covers > 0
                        ? `, ${result.restaurant.covers} covers` : ""}
                      {" · "}{money(result.restaurant.gross)}
                      <span className="text-success-600">
                        {" "}({money(result.restaurant.net)} + {money(result.restaurant.tax)} tax)
                      </span>
                    </p>
                    {result.restaurant.byTender.length > 0 && (
                      <p className="text-2xs text-success-600 mt-0.5">
                        {result.restaurant.byTender
                          .map((t) => `${t.method} ${money(t.amount)}`)
                          .join(" · ")}
                      </p>
                    )}
                    {/* pos 264: the voluntary service charge (in the takings) and tips (in no sale). */}
                    {((result.restaurant.serviceCharge?.bills ?? 0) > 0 || (result.restaurant.tips?.total ?? 0) > 0) && (
                      <p className="text-2xs text-success-600 mt-0.5">
                        Service charge (voluntary) {money(result.restaurant.serviceCharge?.amount ?? 0)} on{" "}
                        {result.restaurant.serviceCharge?.bills ?? 0} bill{result.restaurant.serviceCharge?.bills === 1 ? "" : "s"}
                        {" · "}tips for the staff {money(result.restaurant.tips?.total ?? 0)}, not in sales
                      </p>
                    )}
                    {/* D27-119: food struck after the kitchen had it, and why. */}
                    {(result.restaurant.struck ?? []).map((x, i) => (
                      <p key={i} className="text-2xs text-success-600 mt-0.5">
                        Struck after the kitchen: {x.qty} × {x.name} ({money(x.value)})
                        {" · "}{x.orderNo} · {x.by ?? "-"} · {x.reason ?? "-"}
                      </p>
                    ))}
                    {/* D27-324: paid bills voided, not in the figures above. */}
                    {(result.restaurant.voided ?? []).map((v) => (
                      <p key={v.orderNo} className="text-2xs text-success-600 mt-0.5">
                        Voided: {v.orderNo} ({money(v.amount)}, {v.method ?? "-"})
                        {" · "}{v.by ?? "-"} at {v.at} · {v.reason}
                      </p>
                    ))}
                    {/* D27-351: bills given free, not in the figures above;
                        their value at menu prices (D27-394). */}
                    {(result.restaurant.noCharge ?? []).map((v) => (
                      <p key={v.orderNo} className="text-2xs text-success-600 mt-0.5">
                        NC: {v.orderNo}{v.table ? ` · ${v.table}` : ""} ({money(v.value)}, not in sales)
                        {" · "}approved by {v.by ?? "-"} at {v.at} · {v.reason}
                      </p>
                    ))}
                  </div>
                )}

                {/* ── Two drawers, side by side ───────────────────
                    Never one figure. The desk and the till are counted
                    by different people at different times, and adding
                    them would hide which one is short. */}
                {result.drawers && (
                  <div className="pt-2 mt-2 border-t border-success-100
                                  grid gap-2 @sm:grid-cols-2">
                    <Drawer label="Front desk"
                            unit="shift" d={result.drawers.frontDesk}
                            count={result.drawers.frontDesk.shifts} />
                    <Drawer label="Till"
                            unit="outlet" d={result.drawers.till}
                            count={result.drawers.till.outlets} />
                  </div>
                )}
              </CardBody>
            </Card>
          )}
        </>
      )}

      {/* ── The closed days (D17-13) ───────────────────────────────
          Outside the checklist's branches on purpose: a history that
          loaded is worth reading even when the checklist did not. */}
      <Card className="mt-6">
        <CardHeader
          title="Closed days"
          description={canCorrect && firstCorrectable(data?.businessDate)
            ? `Every night audit run at this property, newest first. Days from ${dateLong(firstCorrectable(data?.businessDate))} on can be corrected; older ones stay as they are.`
            : "Every night audit run at this property, newest first."}
          actions={<ExportButtons screen="night-audit-runs" rows={closedDays.data} columns={DAY_EXPORT} />}
        />
        <DataTable<ClosedDay>
          className="border-0 rounded-t-none"
          columns={closedDayColumns(canCorrect, firstCorrectable(data?.businessDate), setCorrecting)}
          rows={closedDays.data ?? []}
          rowKey={(d) => d.businessDate}
          loading={closedDays.isLoading}
          error={closedDays.error}
          onRetry={() => closedDays.refetch()}
          empty={
            <EmptyState
              compact
              title="No day closed yet"
              description="Each night audit adds its day here: who ran it, the rooms and revenue it posted, and the no-shows."
            />
          }
        />
      </Card>

      {/* ── Cancelled audits (D27-390) ─────────────────────────────
          Kept for good, with the reason given as a mistake. Done from
          the Admin section, by the owner or an administrator. */}
      {(undos.data ?? []).length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Cancelled audits"
            description="Night audits the owner or an administrator cancelled, newest first, with the reason given." />
          <ul className="divide-y divide-grey-100 px-4">
            {undos.data!.map((u) => (
              <li key={u.id} className="py-3 text-sm">
                <p className="font-medium text-ink-900">
                  Back to {dateLong(u.backTo)}
                  {" · "}{u.audits} {u.audits === 1 ? "audit" : "audits"} undone, to {dateShort(u.lastDay)}
                </p>
                <p className="text-grey-600 mt-0.5">
                  {u.reason} · {u.undoneBy ?? "-"} · {dateTime(u.undoneAt)}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {correcting && (
        <CorrectDay hotelId={hotelId} day={correcting} canCorrect={canCorrect}
          onClose={() => setCorrecting(null)} />
      )}
    </Page>
  );
}

/* What an audit did by itself and what it left for a person (D22D-8): the
   same words after a person's run and after the timer's. */
function ByItself({ automatic = [], leftForTheDesk = [] }: Pick<NightAuditResult, "automatic" | "leftForTheDesk">) {
  return (
    <>
      {leftForTheDesk.length > 0 && (
        <div className="pt-2 mt-2 border-t border-success-100" data-left-for-the-desk>
          <p className="text-sm font-medium text-ink-900">Left for the desk</p>
          <ul className="text-sm text-ink-900 mt-0.5 space-y-0.5">
            {leftForTheDesk.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      )}
      {automatic.length > 0 && (
        <div className="pt-2 mt-2 border-t border-success-100" data-automatic-acts>
          <p className="text-sm font-medium text-success-600">Done automatically</p>
          <ul className="text-sm text-success-600 mt-0.5 space-y-0.5">
            {automatic.map((a) => (
              <li key={`${a.act}-${a.reservationId}`}>Room {a.room} · {a.guest} · {a.detail}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/* A figure the record does not hold is a dash, never a zero. */
const orDash = (n: number | null) => (n === null ? "-" : String(n));
const moneyOrDash = (n: number | null) => (n === null ? "-" : money(n));

/** The first day that may still be corrected: the 1st of last month (D24-5). */
function firstCorrectable(businessDate: string | undefined): string | null {
  if (!businessDate) return null;
  const [y, m] = businessDate.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

function closedDayColumns(
  canCorrect: boolean, from: string | null, open: (day: string) => void,
): Column<ClosedDay>[] {
  return [
    {
      key: "day", header: "Day",
      cell: (d) => (
        <span className="inline-flex items-center gap-2">
          {dateShort(d.businessDate)}
          {(d.corrections ?? 0) > 0 && <StatusPill tone="info">Corrected</StatusPill>}
          {d.earlyReason && <StatusPill tone="warning">Under 16 hours</StatusPill>}
        </span>
      ),
    },
    /* Nobody was recorded before 17 September: a dash, not a guess. */
    { key: "ranBy", header: "Ran by", cell: (d) => d.ranBy ?? "-" },
    { key: "closed", header: "Closed", cell: (d) => dateTime(d.completedAt), hideBelow: "md" },
    { key: "rooms", header: "Rooms posted", numeric: true, cell: (d) => orDash(d.roomsPosted) },
    /* The room charges the audit posted, before tax - and, once a room charge
       of the day is corrected, what they came to after (D24-6). */
    {
      key: "revenue", header: "Room revenue", numeric: true,
      cell: (d) => d.correctedRevenue == null
        ? moneyOrDash(d.revenuePosted)
        : `${moneyOrDash(d.revenuePosted)} → ${money(d.correctedRevenue)}`,
    },
    { key: "noShows", header: "No-shows", numeric: true, cell: (d) => orDash(d.noShows) },
    /* D27-389: why it closed under 16 hours after the last, and who said so. */
    {
      key: "early", header: "Why early", hideBelow: "md",
      cell: (d) => (d.earlyReason ? `${d.earlyReason} · ${d.earlyBy ?? "-"}` : ""),
    },
    {
      key: "correct", header: "",
      cell: (d) => {
        if (!canCorrect) {
          return (d.corrections ?? 0) > 0
            ? <Button size="sm" variant="ghost" onClick={() => open(d.businessDate)}>Corrections</Button>
            : null;
        }
        /* Older than last month (D24-5): off, and the card says why. */
        return (
          <Button size="sm" variant="secondary" disabled={from !== null && d.businessDate < from}
            onClick={() => open(d.businessDate)}>
            Correct
          </Button>
        );
      },
    },
  ];
}

/* ── Cash at the front desk (the owner, 4 December) ─────────────────
   Every front-desk drawer of the day closing - and any still open from
   before it - from opening float to what was kept and for whom. Read only;
   Expected is the server's one definition. The till is counted at its own
   day end and is never added to these. A figure nobody counted is a dash. */
type CashRow = CashDrawer & { total?: true };

function CashSection({ drawers }: { drawers: CashDrawer[] }) {
  const sum = (f: (d: CashDrawer) => number) => drawers.reduce((s, d) => s + f(d), 0);
  /* A total of figures some of which nobody counted is no figure: a dash. */
  const sumAll = (f: (d: CashDrawer) => number | null) =>
    drawers.some((d) => f(d) === null) ? null : sum((d) => f(d) ?? 0);
  const total: CashRow = {
    total: true, id: "total", person: "Total", openedAt: "", closedAt: null,
    opening: sum((d) => d.opening), floatFrom: [], cashTaken: sum((d) => d.cashTaken),
    cashRefunded: sum((d) => d.cashRefunded), moneyIn: sum((d) => d.moneyIn), moneyOut: sum((d) => d.moneyOut),
    expected: sum((d) => d.expected), counted: sumAll((d) => d.counted), difference: sumAll((d) => d.difference),
    varianceReason: null, kept: sumAll((d) => d.kept), handedTo: null, closedBy: null, closedForReason: null,
    shiftEnded: null,
  };
  const columns: Column<CashRow>[] = [
    {
      key: "person", header: "Drawer",
      cell: (d) => d.total ? <b>Total</b> : (
        <div className="min-w-0">
          <p className="font-medium text-ink-900">{d.person ?? "-"}</p>
          <p className="text-2xs text-grey-500">{d.openedAt} to {d.closedAt ?? "still open"}</p>
          {d.shiftEnded && (
            <p className="text-2xs text-brand-red-700">Shift ended {d.shiftEnded}, drawer still open</p>
          )}
          {d.closedBy && (
            <p className="text-2xs text-grey-600">Closed for them by {d.closedBy}: {d.closedForReason ?? "-"}</p>
          )}
          {d.varianceReason && <p className="text-2xs text-grey-600">Difference: {d.varianceReason}</p>}
        </div>
      ),
    },
    {
      key: "opening", header: "Opening float", numeric: true,
      cell: (d) => (
        <span>
          {money(d.opening)}
          {d.floatFrom.length > 0 && <span className="block text-2xs text-grey-500">from {d.floatFrom.join(", ")}</span>}
        </span>
      ),
    },
    { key: "taken", header: "Cash taken", numeric: true, cell: (d) => money(d.cashTaken) },
    { key: "refunded", header: "Refunded", numeric: true, hideBelow: "lg", cell: (d) => money(d.cashRefunded) },
    { key: "in", header: "In", numeric: true, hideBelow: "lg", cell: (d) => money(d.moneyIn) },
    { key: "out", header: "Out", numeric: true, hideBelow: "lg", cell: (d) => money(d.moneyOut) },
    { key: "expected", header: "Expected", numeric: true, cell: (d) => money(d.expected) },
    { key: "counted", header: "Counted", numeric: true, cell: (d) => moneyOrDash(d.counted) },
    {
      key: "difference", header: "Difference", numeric: true,
      cell: (d) => d.difference === null ? "-" : (
        <span className={cn(Math.abs(d.difference) >= 0.01 && "text-brand-red-700 font-medium")}>
          {d.difference > 0 ? "+" : d.difference < 0 ? "−" : ""}{money(Math.abs(d.difference))}
        </span>
      ),
    },
    {
      key: "kept", header: "Kept", numeric: true, hideBelow: "md",
      cell: (d) => (
        <span>
          {moneyOrDash(d.kept)}
          {d.handedTo && (d.kept ?? 0) > 0 && <span className="block text-2xs text-grey-500">for {d.handedTo}</span>}
        </span>
      ),
    },
  ];
  return (
    <Card className="mb-5">
      <CardHeader title="Cash at the front desk"
        description="Every drawer of the day, from its opening float to what was kept and for whom. In is cash put in; Out is approved paid-outs and cash to the safe. The till is counted at its own day end and is never added to these." />
      <DataTable<CashRow>
        className="border-0 rounded-t-none"
        columns={columns}
        rows={drawers.length ? [...drawers, total] : []}
        rowKey={(d) => d.id}
        empty={<EmptyState compact title="No drawer today" description="Nobody took cash at the front desk on this day." />}
      />
    </Card>
  );
}

/* One counted drawer. A variance is shown as a COUNT of shifts that had
   to explain themselves, not as a rupee difference — the reason a
   drawer is short lives on the shift that closed it, and a number here
   would invite somebody to net two of them off against each other. */
function Drawer({ label, unit, d, count }: {
  label: string;
  unit: string;
  d: { opening: number; counted: number; variances: number };
  count: number;
}) {
  return (
    <div>
      <p className="text-2xs font-medium text-success-600">
        {label}
        <span className="font-normal text-success-600">
          {" · "}{count} {unit}{count === 1 ? "" : "s"} closed
        </span>
      </p>
      {count === 0 ? (
        <p className="text-2xs text-success-600">Not used today.</p>
      ) : (
        <p className="text-2xs text-success-600 tabular">
          Opened {money(d.opening)} · counted {money(d.counted)}
          {d.variances > 0
            ? ` · ${d.variances} explained variance${d.variances === 1 ? "" : "s"}`
            : ""}
        </p>
      )}
    </div>
  );
}
