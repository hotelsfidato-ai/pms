import { useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { PiggyBank, Check, AlertTriangle, Plus, Undo2, FileImage, Printer, Layers, Scale } from "lucide-react";
import { cn } from "@/lib/cn";
import { dateLong, dateShort, moneyPrecise } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { useSession } from "@/lib/session";
import { useIsTestHotel } from "@/lib/testHotel";
import { printPage } from "@/lib/printPage";
import { TestDocumentMark } from "@/components/app/TestHotel";
import {
  Page, PageHeader, Card, CardBody, CardHeader, Button, Skeleton, toast, EmptyState,
  Dialog, DialogContent, DialogClose, Field, fieldProps, Input, Textarea, NativeSelect,
  StatusPill, DatePicker, ReadFailed, Segmented, Checkbox, Pagination,
  DocMasthead, DocFacts, DocTotals, DocSignature, DOC_TH, DOC_TD,
} from "@/components/ui";
import {
  getCashDeposits, recordDeposit, recordSlip, reverseDeposit, verifyDeposit, explainDay, attachSlip,
  slipAddress, type DepositDay, type Deposit,
} from "@/modules/finance/data/deposits";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* The deposits in a file (D27-383 item 1), newest first as listed. */
const DEPOSIT_EXPORT: ExportColumn<Deposit>[] = [
  { label: "Day banked", value: (x) => x.businessDate, kind: "date" },
  { label: "Amount", value: (x) => x.amount, kind: "money" },
  { label: "Deposited on", value: (x) => x.depositedOn, kind: "date" },
  { label: "Bank", value: (x) => x.bank },
  { label: "Slip number", value: (x) => x.slipNo },
  { label: "Recorded by", value: (x) => x.recordedBy },
  { label: "Recorded", value: (x) => x.recordedAt, kind: "datetime" },
  { label: "Verified by", value: (x) => x.verifiedBy },
  { label: "Verified", value: (x) => x.verifiedAt, kind: "datetime" },
  { label: "Line", value: (x) => (x.reversesId ? "Reversal" : x.reversed ? "Reversed" : "Deposit") },
  { label: "Reason", value: (x) => x.reason },
];

/* ══════════════════════════════════════════════════════════════════
   CASH DEPOSITS - the owner's D27-190 and D27-191

   Each closed day's cash to deposit, per cash point (the closing counts
   less the float kept, plus what went to the safe). The GM records each
   bank deposit against the day it banks, with the slip's photo; the owner
   or the accountant verifies. A day whose deposits differ stays red until
   somebody explains it. Append-only: a wrong line is reversed, never
   edited. One page: record, explain, verify and reverse all happen here.

   A BANK HOLIDAY (the owner, 2 December): a deposit is day by day, or
   several days on one slip - one line per day under it, listed as one row
   that opens to its days, reversed and verified whole. Each slip prints
   (A4) for the bank's counterfoil file. The cash and the deposits side by
   side: the Cash reconciliation report, linked above.
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params["code"] ?? fallback;
}

const figure = (n: number | null) => (n === null ? "-" : moneyPrecise(n));
const paise = (n: number) => Math.round(n * 100);
const sumOf = (lines: Deposit[]) => paise(lines.reduce((s, l) => s + l.amount, 0)) / 100;

/** The lines written together, newest first: a slip, or one reversal of it. */
function slipsOf(deposits: Deposit[]): Deposit[][] {
  const out = new Map<string, Deposit[]>();
  for (const x of deposits) out.set(x.batch, [...(out.get(x.batch) ?? []), x]);
  return [...out.values()].map((ls) => ls.sort((a, b) => a.businessDate.localeCompare(b.businessDate)));
}

export default function CashDepositsPage() {
  const hotelId = useHotel();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const only = params.get("slip");
  /* Ten slips a page, newest first, read a page at a time (the owner, 3 December). */
  const [page, setPage] = useState(1);
  const view = useQuery({
    queryKey: ["cash-deposits", hotelId, page, only],
    queryFn: () => getCashDeposits(hotelId, page, only),
    placeholderData: (previous) => previous,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["cash-deposits", hotelId] });
  const printer = useSlipPrinter(hotelId);

  const [record, setRecord] = useState<{ date: string | null; several: boolean } | null>(null);
  const [explainFor, setExplainFor] = useState<DepositDay | null>(null);
  const [reverseOf, setReverseOf] = useState<Deposit[] | null>(null);

  const header = (
    <PageHeader
      title="Cash deposits"
      description="Each day's cash to deposit, what was banked, and who verified it."
      actions={
        <>
          <Button asChild variant="secondary">
            <Link to="/reports/cash-reconciliation"><Scale className="size-4" /> Cash reconciliation</Link>
          </Button>
        </>
      }
      exports={<ExportButtons screen="cash-deposits" rows={view.data?.deposits} columns={DEPOSIT_EXPORT} />}
    />
  );
  if (view.isLoading) return <Page>{header}<Skeleton className="h-64" /></Page>;
  if (!view.data) {
    return (
      <Page>{header}
        <Card><ReadFailed error={view.error} what="the cash deposits log" onRetry={() => void view.refetch()} /></Card>
      </Page>
    );
  }
  const d = view.data;
  const slips = slipsOf(d.deposits);

  return (
    <Page>
      {header}

      <Card className="mb-5">
        <CardHeader title="Cash to deposit"
          description="Per closed day: the closing counts less the float kept, plus what went to the safe."
          actions={d.canRecord && d.days.length > 0 && (
            <Button variant="secondary" className="h-11" onClick={() => setRecord({ date: null, several: true })}>
              <Layers className="size-4" /> Several days, one slip
            </Button>
          )} />
        <CardBody>
          {d.days.length === 0 ? (
            <EmptyState compact icon={<PiggyBank />} title="Nothing to deposit yet"
              description="A day appears here once its cash points have closed with the float they kept, and the night audit has closed the day." />
          ) : (
            <ul className="divide-y divide-grey-200">
              {d.days.map((day) => (
                <DayRow key={day.date} day={day} canRecord={d.canRecord}
                        onRecord={() => setRecord({ date: day.date, several: false })}
                        onExplain={() => setExplainFor(day)} />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={only ? `Slip ${only}` : "Deposits"}
          description="Newest first. A wrong line is reversed, never edited."
          actions={only && (
            <Button variant="secondary" className="h-11" onClick={() => { setPage(1); setParams({}, { replace: true }); }}>
              Every deposit
            </Button>
          )} />
        <CardBody>
          {slips.length === 0 ? (
            <p className="text-grey-500">{only ? `No deposit has slip number ${only}.` : "No deposit has been recorded yet."}</p>
          ) : (
            <ul className="divide-y divide-grey-200">
              {slips.map((ls) => (
                <SlipRow key={ls[0]!.batch} hotelId={hotelId} lines={ls} open={Boolean(only)}
                         canRecord={d.canRecord} canVerify={d.canVerify}
                         onReverse={() => setReverseOf(ls)} onPrint={() => void printer.print(ls)} onDone={refresh} />
              ))}
            </ul>
          )}
          <Pagination page={d.page} pageSize={d.pageSize} total={d.slips} onPageChange={setPage} className="pt-3" />
        </CardBody>
      </Card>

      {record && (
        <RecordDialog hotelId={hotelId} days={d.days} date={record.date} several={record.several}
                      onClose={() => setRecord(null)} onDone={refresh} />
      )}
      {explainFor && (
        <ExplainDialog hotelId={hotelId} day={explainFor}
                       onClose={() => setExplainFor(null)} onDone={refresh} />
      )}
      {reverseOf && (
        <ReverseDialog hotelId={hotelId} lines={reverseOf}
                       onClose={() => setReverseOf(null)} onDone={refresh} />
      )}
      {printer.node}
    </Page>
  );
}

function DayRow({ day, canRecord, onRecord, onExplain }: {
  day: DepositDay; canRecord: boolean; onRecord: () => void; onExplain: () => void;
}) {
  const settled = day.difference !== null && Math.abs(day.difference) < 0.01;
  return (
    <li className="py-3.5 flex flex-wrap items-start gap-x-6 gap-y-2">
      <div className="min-w-44 flex-1">
        <p className="text-base font-medium">{dateLong(day.date)}</p>
        <p className="text-sm text-grey-600">
          {day.points.map((p) => `${p.point} ${figure(p.amount)}`).join(" · ")}
        </p>
        {day.explanation && (
          <p className="mt-1 text-sm text-grey-600">
            “{day.explanation.reason}” - {day.explanation.by ?? "-"}, {day.explanation.at}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-x-6 text-right tabular">
        <div><dt className="text-xs text-grey-500">To deposit</dt><dd className="text-base">{figure(day.toDeposit)}</dd></div>
        <div><dt className="text-xs text-grey-500">Deposited</dt><dd className="text-base">{moneyPrecise(day.deposited)}</dd></div>
        <div>
          <dt className="text-xs text-grey-500">Difference</dt>
          <dd className={cn("text-base font-medium", day.red ? "text-danger" : settled && "text-success")}>
            {figure(day.difference)}
          </dd>
        </div>
      </dl>
      {canRecord && (
        <div className="flex gap-2">
          <Button variant="secondary" className="h-11" onClick={onRecord}>
            <Plus className="size-4" /> Record deposit
          </Button>
          {day.red && (
            <Button variant="secondary" className="h-11" onClick={onExplain}>
              <AlertTriangle className="size-4" /> Explain
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** "29 Nov–1 Dec", or the one day. */
const spanOf = (lines: Deposit[]) => {
  const first = lines[0]!.businessDate;
  const last = lines[lines.length - 1]!.businessDate;
  return first === last ? dateShort(first) : `${dateShort(first)}–${dateShort(last)}`;
};

/** One slip: a day-by-day deposit, several days on one slip, or a reversal of either. */
function SlipRow({ hotelId, lines, open, canRecord, canVerify, onReverse, onPrint, onDone }: {
  hotelId: string; lines: Deposit[]; open: boolean; canRecord: boolean; canVerify: boolean;
  onReverse: () => void; onPrint: () => void; onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const x = lines[0]!;
  const many = lines.length > 1;
  const amount = sumOf(lines);

  if (x.reversesId) {
    return (
      <li className="py-3 flex items-start gap-3 text-grey-600">
        <div className="min-w-0 flex-1">
          <p className="text-base">
            Reversal for {lines.map((l) => dateShort(l.businessDate)).join(", ")} - “{x.reason}”
          </p>
          <p className="text-sm">{x.recordedBy ?? "-"} · {x.recordedAt}</p>
        </div>
        <span className="text-base tabular">{moneyPrecise(amount)}</span>
      </li>
    );
  }

  const reversed = lines.every((l) => l.reversed);
  const photo = lines.find((l) => l.slipId)?.slipId ?? null;
  const verify = async () => {
    setBusy(true);
    const res = await verifyDeposit(hotelId, x.id);
    setBusy(false);
    if (!res.ok) return toast.error("Not verified", res.reason);
    toast.success("Verified", `Slip ${x.slipNo}, ${moneyPrecise(amount)}.`);
    onDone();
  };
  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const res = await attachSlip(hotelId, x.id, file);
    setBusy(false);
    if (!res.ok) return toast.error("Photo not saved", res.reason);
    toast.success("Slip photo saved", `Slip ${x.slipNo}.`);
    onDone();
  };
  const openPhoto = async () => {
    const res = await slipAddress(hotelId, photo!);
    if (!res.ok || !res.url) return toast.error("Not opened", res.ok ? "" : res.reason);
    window.open(res.url, "_blank");
  };

  return (
    <li className="py-3 flex flex-wrap items-start gap-x-4 gap-y-2" data-slip={x.slipNo}>
      <div className="min-w-0 flex-1">
        <p className={cn("text-base", reversed && "line-through text-grey-500")}>
          {many
            ? `Slip ${x.slipNo} · ${lines.length} days · ${spanOf(lines)} · ${x.bank}`
            : `${dateShort(x.businessDate)}'s cash · ${x.bank} · slip ${x.slipNo}`}
        </p>
        <p className="text-sm text-grey-600">
          Deposited {dateShort(x.depositedOn)} · recorded by {x.recordedBy ?? "-"}, {x.recordedAt}
          {x.verifiedAt && <> · verified by {x.verifiedBy ?? "-"}, {x.verifiedAt}</>}
        </p>
        {many && (
          <details open={open} className="mt-1 text-sm">
            <summary className="cursor-pointer text-grey-600">The days on it</summary>
            <ul className="mt-1 max-w-sm">
              {lines.map((l) => (
                <li key={l.id} className="flex justify-between gap-4 py-0.5 tabular">
                  <span>{dateLong(l.businessDate)}</span><span>{moneyPrecise(l.amount)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <span className="text-base font-medium tabular">{moneyPrecise(amount)}</span>
      <div className="flex flex-wrap items-center gap-2">
        {reversed && <StatusPill tone="neutral">Reversed</StatusPill>}
        {x.verifiedAt && <StatusPill tone="success"><Check className="size-3" /> Verified</StatusPill>}
        {!reversed && (
          <Button variant="secondary" className="h-11" onClick={onPrint}>
            <Printer className="size-4" /> Print slip
          </Button>
        )}
        {photo ? (
          <Button variant="secondary" className="h-11" onClick={() => void openPhoto()}>
            <FileImage className="size-4" /> Slip photo
          </Button>
        ) : !reversed && canRecord && (
          <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-grey-300 px-3 text-base">
            <FileImage className="size-4" /> Add slip photo
            <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={busy}
                   onChange={(e) => void addPhoto(e.target.files?.[0])} />
          </label>
        )}
        {!reversed && !x.verifiedAt && canVerify && (
          <Button variant="primary" className="h-11" disabled={busy} onClick={() => void verify()}>
            <Check className="size-4" /> Verify
          </Button>
        )}
        {!reversed && !x.verifiedAt && canRecord && (
          <Button variant="secondary" className="h-11" onClick={onReverse}>
            <Undo2 className="size-4" /> Reverse
          </Button>
        )}
      </div>
    </li>
  );
}

/* ── The slip on paper (A4, through the Fidato Printer app or the browser) ──
   Only the slip reaches the paper, as the invoice printer does
   (finance/pages/Invoice.tsx). */
const PRINT_CSS = `
  @media screen { .invoice-print { display: none; } }
  @media print { body > *:not(.invoice-print) { display: none !important; } }`;

function useSlipPrinter(hotelId: string) {
  const [lines, setLines] = useState<Deposit[] | null>(null);
  const hotel = useSession((s) => s.hotels.find((h) => h.code === hotelId || h.id === hotelId));
  const test = useIsTestHotel(hotelId);
  const print = async (ls: Deposit[]) => {
    flushSync(() => setLines(ls));
    try { await printPage(); } finally { setLines(null); }
  };
  const node: ReactNode = lines && createPortal(
    <div className="invoice-print" data-slip-print>
      <style>{PRINT_CSS}</style>
      {test && <TestDocumentMark />}
      <SlipSheet hotel={hotel?.name ?? hotelId} place={hotel ? [hotel.city, hotel.state].filter(Boolean).join(", ") : ""} lines={lines} />
    </div>,
    document.body,
  );
  return { print, node };
}

function SlipSheet({ hotel, place, lines }: { hotel: string; place: string; lines: Deposit[] }) {
  const x = lines[0]!;
  return (
    <article className="max-w-[210mm] mx-auto bg-white text-ink-700">
      <DocMasthead name={hotel} title="Cash deposit" number={`Slip ${x.slipNo}`}>{place}</DocMasthead>
      <DocFacts items={[
        { label: "Bank", value: x.bank ?? "-" },
        { label: "Deposited on", value: x.depositedOn ? dateShort(x.depositedOn) : "-" },
        { label: "Days", value: String(lines.length) },
        { label: "Total", value: moneyPrecise(sumOf(lines)), strong: true, end: true },
      ]} />
      <table className="w-full mt-5">
        <thead>
          <tr>
            <th className={cn(DOC_TH, "text-left")}>The day's cash it banks</th>
            <th className={cn(DOC_TH, "text-right")}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td className={DOC_TD}>{dateLong(l.businessDate)}</td>
              <td className={cn(DOC_TD, "text-right tabular")}>{moneyPrecise(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-end mt-3">
        <DocTotals rows={[]} total={["Total", moneyPrecise(sumOf(lines))]} />
      </div>
      <p className="mt-4 text-sm text-grey-600">Recorded by {x.recordedBy ?? "-"}, {x.recordedAt}.</p>
      <div className="grid grid-cols-2 gap-10 mt-4 break-inside-avoid">
        <DocSignature label="Deposited by" />
        <DocSignature label={x.verifiedBy ? `Verified by · ${x.verifiedBy}` : "Verified by"} />
      </div>
    </article>
  );
}

/* ── Recording: day by day, or several days on one slip ─────────────── */

function RecordDialog({ hotelId, days, date, several, onClose, onDone }: {
  hotelId: string; days: DepositDay[]; date: string | null; several: boolean;
  onClose: () => void; onDone: () => void;
}) {
  const [mode, setMode] = useState<"day" | "slip">(several ? "slip" : "day");
  const [day, setDay] = useState(date ?? days[0]?.date ?? "");
  const [amount, setAmount] = useState("");
  /* Several days: each ticked day's amount, as typed. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [total, setTotal] = useState("");
  const [depositedOn, setDepositedOn] = useState("");
  const [bank, setBank] = useState("");
  const [slipNo, setSlipNo] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = days.find((x) => x.date === day);

  /* The days not yet banked in full, oldest first: the cash still to bank is
     offered as the day's amount; a day whose cash to deposit is unknown is
     left empty to be typed (no default). */
  const open = days.filter((x) => x.difference === null || x.difference > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const tick = (x: DepositDay, on: boolean) => setPicked((p) => {
    const next = { ...p };
    if (on) next[x.date] = x.difference !== null && x.difference > 0 ? String(x.difference) : "";
    else delete next[x.date];
    return next;
  });
  const ticked = Object.entries(picked).sort(([a], [b]) => a.localeCompare(b));
  const typed = ticked.every(([, v]) => Number(v) > 0);
  const added = ticked.reduce((s, [, v]) => s + paise(Number(v) || 0), 0);
  const matches = total !== "" && added === paise(Number(total));
  const common = Boolean(depositedOn && bank.trim() && slipNo.trim());

  const submit = async () => {
    setBusy(true);
    const res = mode === "day"
      ? await recordDeposit(hotelId, { businessDate: day, amount: Number(amount), depositedOn, bank, slipNo })
      : await recordSlip(hotelId, {
          days: ticked.map(([businessDate, v]) => ({ businessDate, amount: Number(v) })),
          total: Number(total), depositedOn, bank, slipNo });
    if (!res.ok) { setBusy(false); return toast.error("Not recorded", res.reason); }
    /* The deposit stands without the photo; it can be added from its line. */
    const photo = file && res.id ? await attachSlip(hotelId, res.id, file) : null;
    setBusy(false);
    if (photo && !photo.ok) toast.error("Deposit recorded, photo not saved", photo.reason);
    else if (mode === "day") toast.success("Deposit recorded", `${moneyPrecise(Number(amount))} for ${dateShort(day)}.`);
    else toast.success("Slip recorded", `Slip ${slipNo.trim()}: ${ticked.length} days, ${moneyPrecise(added / 100)}.`);
    onClose();
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title="Record a deposit">
        <div className="space-y-4">
          <Segmented value={mode} onChange={setMode} options={[
            { value: "day", label: "Day by day" },
            { value: "slip", label: "Several days, one slip" },
          ]} />
          {mode === "day" ? (
            <>
              <Field label="The day's cash it banks"
                     hint={chosen ? `To deposit ${figure(chosen.toDeposit)}, deposited so far ${moneyPrecise(chosen.deposited)}.` : undefined}>
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={day} onChange={(e) => setDay(e.target.value)}
                                className="h-12 text-base">
                    {days.map((x) => <option key={x.date} value={x.date}>{dateLong(x.date)}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Amount deposited">
                {(f) => (
                  <Input {...fieldProps(f)} type="number" inputMode="decimal" min={0} value={amount}
                         onChange={(e) => setAmount(e.target.value)} className="h-12 text-lg tabular" />
                )}
              </Field>
            </>
          ) : (
            <fieldset className="space-y-2" data-slip-days>
              <legend className="text-sm font-medium text-ink-900">The days on the slip</legend>
              {open.length === 0 && <p className="text-sm text-grey-600">Every closed day is banked in full.</p>}
              {open.map((x) => {
                const on = x.date in picked;
                return (
                  <div key={x.date} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="min-w-44 flex-1">
                      <Checkbox checked={on} onCheckedChange={(v) => tick(x, v)} label={dateLong(x.date)} />
                      <p className="pl-7 text-xs text-grey-600">
                        To deposit {figure(x.toDeposit)} · banked {moneyPrecise(x.deposited)}
                      </p>
                    </div>
                    {on && (
                      <Input type="number" inputMode="decimal" min={0} aria-label={`Amount for ${dateLong(x.date)}`}
                             value={picked[x.date]} onChange={(e) => setPicked((p) => ({ ...p, [x.date]: e.target.value }))}
                             className="h-11 w-36 text-base tabular" />
                    )}
                  </div>
                );
              })}
              <Field label="The slip's total" hint={ticked.length
                ? `The days add up to ${moneyPrecise(added / 100)}${total !== "" && !matches ? " - not the slip's total." : "."}`
                : undefined}>
                {(f) => (
                  <Input {...fieldProps(f)} type="number" inputMode="decimal" min={0} value={total}
                         onChange={(e) => setTotal(e.target.value)} className="h-12 text-lg tabular" />
                )}
              </Field>
            </fieldset>
          )}
          <Field label="Deposited on">
            {(f) => <DatePicker id={f.id} value={depositedOn} onChange={setDepositedOn} />}
          </Field>
          <Field label="Bank">
            {(f) => <Input {...fieldProps(f)} value={bank} onChange={(e) => setBank(e.target.value)} className="h-12 text-base" />}
          </Field>
          <Field label="Slip number" hint={mode === "slip" ? "One slip number for every day on it." : "As printed on the bank's slip."}>
            {(f) => <Input {...fieldProps(f)} value={slipNo} onChange={(e) => setSlipNo(e.target.value)} className="h-12 text-base" />}
          </Field>
          <Field label="Photo of the slip" hint="It can be added later from its line; it is verified only once it is there.">
            {(f) => (
              <input id={f.id} type="file" accept="image/*,application/pdf"
                     onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                     className={cn("block w-full min-h-12 text-base text-grey-700",
                       "file:mr-3 file:min-h-11 file:rounded-md file:border file:border-grey-300",
                       "file:bg-white file:px-3 file:text-base file:text-ink-900")} />
            )}
          </Field>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="h-12 flex-1">Cancel</Button>
            </DialogClose>
            <Button variant="primary" className="h-12 flex-1"
                    disabled={busy || !common || (mode === "day" ? !amount || !day : !ticked.length || !typed || !matches)}
                    onClick={() => void submit()}>
              {mode === "day" ? "Record deposit" : "Record the slip"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ExplainDialog({ hotelId, day, onClose, onDone }: {
  hotelId: string; day: DepositDay; onClose: () => void; onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await explainDay(hotelId, day.date, reason);
    setBusy(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    toast.success("Explained", dateLong(day.date));
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`Why ${dateShort(day.date)} differs`}>
        <div className="space-y-4">
          <p className="text-base text-grey-600">
            To deposit {figure(day.toDeposit)}, deposited {moneyPrecise(day.deposited)}:
            a difference of {figure(day.difference)}.
          </p>
          <Field label="Why" hint="What the owner or the accountant needs, in a sentence.">
            {(f) => <Textarea {...fieldProps(f)} rows={3} value={reason} autoFocus
                              onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="h-12 flex-1">Cancel</Button>
            </DialogClose>
            <Button variant="primary" className="h-12 flex-1" disabled={busy || !reason.trim()}
                    onClick={() => void submit()}>
              Save the explanation
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReverseDialog({ hotelId, lines, onClose, onDone }: {
  hotelId: string; lines: Deposit[]; onClose: () => void; onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const x = lines[0]!;
  const submit = async () => {
    setBusy(true);
    const res = await reverseDeposit(hotelId, x.id, reason);
    setBusy(false);
    if (!res.ok) return toast.error("Not reversed", res.reason);
    toast.success("Reversed", "Record it again with the right figures.");
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={lines.length > 1 ? "Reverse this slip?" : "Reverse this deposit?"}>
        <div className="space-y-4">
          <p className="text-base text-grey-600">
            {moneyPrecise(sumOf(lines))} for {spanOf(lines)}, slip {x.slipNo}.
            {lines.length > 1 ? ` Every one of its ${lines.length} days is reversed.` : ""} The line stays; a reversal is added beside it.
          </p>
          <Field label="Why" hint="This is the line somebody asks about.">
            {(f) => <Textarea {...fieldProps(f)} rows={2} value={reason} autoFocus
                              onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button variant="secondary" className="h-12 flex-1">Cancel</Button>
            </DialogClose>
            <Button variant="danger" className="h-12 flex-1" disabled={busy || !reason.trim()}
                    onClick={() => void submit()}>
              Reverse it
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
