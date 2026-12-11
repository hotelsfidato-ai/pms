import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Building2, Plus, Download } from "lucide-react";
import { cn } from "@/lib/cn";
import { moneyPrecise, dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import { toCsv, downloadCsv, reportFilename } from "@/lib/csv";
import {
  Page, PageHeader, Card, CardBody, CardHeader, DataTable, EmptyState, FilterBar, Button, Dialog, DialogContent,
  Field, fieldProps, Input, Textarea, NativeSelect, Checkbox, toast, type Column,
} from "@/components/ui";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import {
  getBtc, recordBtcPayment, matchBtcPayment, type BtcBill, type BtcUnmatched, type BtcView, type BtcLine,
} from "@/modules/finance/data/btc";
import { OpeningBillButton, TakeBackOpeningBill, useMayOpenBills } from "@/modules/finance/flows/OpeningBills";

/* ══════════════════════════════════════════════════════════════════
   BTC - BILLS SENT TO A COMPANY (the owner, 8-10 December: BT-1, BT-2)

   Every bill settled "Bill to company", one row each: what it was, what the
   company has paid on it, the TDS it kept back, what is left and how old it
   is. A company's payment is recorded against the bills it pays - all of
   one, part of another - with the TDS per bill, typed by accounts; paid +
   TDS closes a bill. A payment recorded before on Company accounts is "not
   matched to a bill" until it is matched here. Seen by whoever sees Company
   accounts; recorded by whoever records a company's payment there.
   ══════════════════════════════════════════════════════════════════ */

const STATE_WORDS: Record<BtcBill["state"], string> = { open: "Open", part: "Part paid", paid: "Paid" };
const paise = (n: number) => Math.round(n * 100);
const rupees = (p: number) => p / 100;
const keyOf = (a: { companyId: string | null; bookingSourceId: string | null }) =>
  a.companyId ? `c:${a.companyId}` : a.bookingSourceId ? `s:${a.bookingSourceId}` : "";

const amount = (v: number) => <span className="tabular">{moneyPrecise(v)}</span>;
const columns = (hotelId: string, mayTakeBack: boolean): Column<BtcBill>[] => [
  { key: "date", header: "Sent", width: "w-[110px]", cell: (b) => <span className="tabular whitespace-nowrap">{dateShort(b.date)}</span> },
  {
    key: "guest", header: "Guest",
    cell: (b) => b.opening ? (
      /* An opening bill: from the old system, no guest or invoice here. */
      <div className="min-w-0" data-btc-opening>
        <p className="truncate">Opening bill {b.reference ?? "-"}</p>
        <p className="text-2xs text-grey-500">
          from before Fidato
          {mayTakeBack && b.received + b.tds === 0 && (
            <> · <TakeBackOpeningBill hotelId={hotelId} bill={{ id: b.id, reference: b.reference, date: b.date, amount: b.amount }} /></>
          )}
        </p>
      </div>
    ) : (
      <div className="min-w-0">
        <p className="truncate">{b.guest ?? "-"}</p>
        <p className="text-2xs text-grey-500 tabular">
          {b.room ? `room ${b.room}` : "no room"}{b.invoice ? ` · ${b.invoice}` : " · no tax invoice yet"}
        </p>
      </div>
    ),
  },
  { key: "account", header: "Company", cell: (b) => <span className="font-medium">{b.account}</span> },
  { key: "amount", header: "Amount", numeric: true, cell: (b) => amount(b.amount) },
  { key: "received", header: "Received", numeric: true, hideBelow: "md", cell: (b) => amount(b.received) },
  { key: "tds", header: "TDS", numeric: true, hideBelow: "md", cell: (b) => amount(b.tds) },
  { key: "left", header: "Left", numeric: true, cell: (b) => <span className="tabular font-medium">{moneyPrecise(b.left)}</span> },
  { key: "age", header: "Days", numeric: true, hideBelow: "lg", cell: (b) => <span className="tabular">{b.age}</span> },
  {
    key: "state", header: "State",
    cell: (b) => (
      <span className={cn(b.state === "paid" ? "text-grey-500" : b.state === "open" ? "font-medium text-ink-900" : "text-ink-900")}>
        {STATE_WORDS[b.state]}
      </span>
    ),
  },
];

const EXPORT: ExportColumn<BtcBill>[] = [
  { label: "Sent", value: (b) => b.date, kind: "date" },
  { label: "Guest", value: (b) => (b.opening ? `Opening bill ${b.reference ?? "-"}` : b.guest) },
  { label: "Room", value: (b) => b.room },
  { label: "Company", value: (b) => b.account },
  { label: "Invoice", value: (b) => b.invoice },
  { label: "Amount", value: (b) => b.amount, kind: "money" },
  { label: "Received", value: (b) => b.received, kind: "money" },
  { label: "TDS", value: (b) => b.tds, kind: "money" },
  { label: "Left", value: (b) => b.left, kind: "money" },
  { label: "Days old", value: (b) => b.age, kind: "count" },
  { label: "State", value: (b) => STATE_WORDS[b.state] },
];

export default function BtcPage() {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  const hotelId = params.code ?? fallback;
  const role = useRole();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["btc", hotelId], queryFn: () => getBtc(hotelId) });
  const [search, setSearch] = useState("");
  const [values, setValues] = useState<Record<string, string>>({ account: "all", state: "all" });
  const [paying, setPaying] = useState<{ match: BtcUnmatched | null } | null>(null);
  const mayRecord = can(role, "create", "payment");
  const mayOpen = useMayOpenBills();
  const COLUMNS = useMemo(() => columns(hotelId, mayOpen), [hotelId, mayOpen]);

  const bills = q.data?.bills;
  const accounts = useMemo(() => [...new Set((bills ?? []).map((b) => b.account))].sort(), [bills]);
  const rows = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (bills ?? []).filter((b) =>
      (values["account"] === "all" || b.account === values["account"])
      && (values["state"] === "all" || b.state === values["state"])
      && (!words || [b.guest, b.room, b.invoice, b.reference, b.account].some((x) => x?.toLowerCase().includes(words))));
  }, [bills, search, values]);
  const left = rupees(rows.reduce((t, b) => t + paise(b.left), 0));
  const refresh = () => {
    for (const key of ["btc", "city-ledger", "company-payments"]) void qc.invalidateQueries({ queryKey: [key, hotelId] });
  };
  const shown = [
    values["account"] !== "all" && `Company: ${values["account"]}`,
    values["state"] !== "all" && `State: ${STATE_WORDS[values["state"] as BtcBill["state"]]}`,
    search.trim() && `Search: ${search.trim()}`,
  ].filter((x): x is string => Boolean(x));

  const csv = () => downloadCsv(reportFilename(hotelId, "btc bills", q.data?.businessDate ?? "today"), toCsv(
    EXPORT.map((c) => c.label), rows.map((b) => EXPORT.map((c) => c.value(b) ?? ""))));

  return (
    <Page>
      <PageHeader
        title="BTC bills"
        description="Every bill sent to a company, what it has paid on each and what is left."
        badge={q.data ? <span className="text-base font-medium tabular" data-btc-left>{moneyPrecise(left)} left</span> : undefined}
        primary={(mayRecord || mayOpen) && q.data && (
          <span className="inline-flex flex-wrap items-center gap-2">
            <OpeningBillButton hotelId={hotelId} />
            {mayRecord && (
              <Button variant="primary" onClick={() => setPaying({ match: null })}>
                <Plus className="size-4" /> Record payment
              </Button>
            )}
          </span>
        )}
        exports={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" disabled={!q.data} onClick={csv}>
              <Download className="size-4" /> CSV
            </Button>
            <ExportButtons screen="btc" rows={q.data ? rows : undefined} columns={EXPORT}
              facts={shown.map((s) => { const [k, ...v] = s.split(": "); return [k!, v.join(": ")]; })} />
          </span>
        }
      />
      <FilterBar
        search={search} onSearchChange={setSearch} searchPlaceholder="Guest, room, invoice"
        filters={[
          { key: "account", label: "Company", options: accounts.map((a) => ({ value: a, label: a })) },
          { key: "state", label: "State", options: (["open", "part", "paid"] as const).map((s) => ({ value: s, label: STATE_WORDS[s] })) },
        ]}
        values={values}
        onFilterChange={(k, v) => setValues((x) => ({ ...x, [k]: v }))}
        onClear={() => { setSearch(""); setValues({ account: "all", state: "all" }); }}
      />
      <Card>
        <DataTable<BtcBill>
          rows={rows}
          columns={COLUMNS}
          rowKey={(b) => b.id}
          loading={q.isLoading}
          error={q.error}
          onRetry={() => void q.refetch()}
          hasFilters={shown.length > 0}
          onClearFilters={() => { setSearch(""); setValues({ account: "all", state: "all" }); }}
          empty={
            <EmptyState compact icon={<Building2 />} title="No bill sent to a company"
              description={"A bill settled \"Bill to company\", or a company's opening bill from before Fidato, is listed here until the company has paid it."} />
          }
        />
      </Card>
      <p className="text-xs text-grey-500 mt-4 leading-relaxed">
        Paid and TDS together close a bill. TDS is what the company kept back as tax at source, typed as it is on
        their payment advice: it is not money received.
      </p>
      {q.data && q.data.unmatched.length > 0 && (
        <Card className="mt-5" data-btc-unmatched>
          <CardHeader title="Payments not matched to a bill"
            description="Recorded on Company accounts against the company. They count on its account; match them to the bills they paid." />
          <CardBody>
            <ul className="divide-y divide-grey-100">
              {q.data.unmatched.map((u) => (
                <li key={u.id} className="py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-base">{u.account} · {u.method}{u.reference ? ` · ${u.reference}` : ""}</p>
                    <p className="text-sm text-grey-600">
                      Received {dateShort(u.receivedOn)} · {moneyPrecise(u.amount)}, of which {moneyPrecise(u.left)} not matched
                    </p>
                  </div>
                  {mayRecord && (
                    <Button variant="secondary" onClick={() => setPaying({ match: u })}>Match to bills</Button>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      {paying && q.data && (
        <PayDialog hotelId={hotelId} view={q.data} match={paying.match}
          onClose={() => setPaying(null)} onDone={refresh} />
      )}
    </Page>
  );
}

type Typed = { amount: string; section: string; tds: string };

/* A company's payment against its bills, oldest first; or a payment from
   before, matched to them. Nothing is filled in but what is ticked: ticking a
   bill pays what is left on it, less the TDS typed. */
function PayDialog({ hotelId, view, match, onClose, onDone }: {
  hotelId: string; view: BtcView; match: BtcUnmatched | null; onClose: () => void; onDone: () => void;
}) {
  const payable = view.bills.filter((b) => b.left > 0 && keyOf(b));
  const accounts = [...new Map(payable.map((b) => [keyOf(b), b.account])).entries()];
  const [account, setAccount] = useState(match ? keyOf(match) : "");
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const [receivedOn, setReceivedOn] = useState("");
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mine = payable.filter((b) => keyOf(b) === account);
  const chosen = mine[0];

  const set = (id: string, patch: Partial<Typed>) =>
    setTyped((t) => ({ ...t, [id]: { amount: "", section: "", tds: "", ...t[id], ...patch } }));
  const all = (b: BtcBill, on: boolean) =>
    set(b.id, { amount: on ? rupees(paise(b.left) - paise(Number(typed[b.id]?.tds) || 0)).toFixed(2) : "" });
  /* Oldest first, as the bills are listed. */
  const lines: BtcLine[] = mine
    .map((b) => [b.id, typed[b.id]] as const)
    .filter((x): x is readonly [string, Typed] => Boolean(x[1]) && (Number(x[1]!.amount) > 0 || Number(x[1]!.tds) > 0))
    .map(([id, t]) => ({
      id, amount: Number(t.amount) || 0,
      ...(t.section || t.tds ? { tdsSection: t.section, tdsAmount: Number(t.tds) || 0 } : {}),
    }));
  const total = rupees(lines.reduce((s, l) => s + paise(l.amount), 0));
  const tdsTotal = rupees(lines.reduce((s, l) => s + paise(l.tdsAmount ?? 0), 0));

  const submit = async () => {
    setProblem(null);
    if (!chosen) return setProblem("Choose the company that paid.");
    if (lines.length === 0) return setProblem("Type what was paid on each bill, or tick a bill to pay all of it.");
    if (!match && (!receivedOn || !method)) return setProblem("Say when the money reached the hotel and how it came.");
    setBusy(true);
    const res = match
      ? await matchBtcPayment(hotelId, match.id, lines)
      : await recordBtcPayment(hotelId, {
        companyId: chosen.companyId, bookingSourceId: chosen.bookingSourceId, receivedOn, method, reference, note, bills: lines,
      });
    setBusy(false);
    if (!res.ok) return setProblem(res.reason);
    toast.success(match ? "Matched to the bills" : "Payment recorded",
      `${moneyPrecise(total)} from ${chosen.account}${tdsTotal ? `, TDS ${moneyPrecise(tdsTotal)}` : ""}.`);
    onClose();
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        title={match ? "Match a payment to bills" : "Record a company's payment"}
        description={match ? `${match.account}: ${moneyPrecise(match.left)} of ${moneyPrecise(match.amount)} received ${dateShort(match.receivedOn)} is not matched yet.` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void submit()}>
              {match ? "Match" : "Record payment"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {!match && (
            <Field label="Who paid">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={account} onChange={(e) => { setAccount(e.target.value); setTyped({}); }}>
                  <option value="">Choose one…</option>
                  {accounts.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
                </NativeSelect>
              )}
            </Field>
          )}
          {account && mine.length === 0 && <p className="text-sm text-grey-600">Nothing is left on this company's bills.</p>}
          {mine.length > 0 && (
            <ul className="space-y-3" data-btc-pay-bills>
              {mine.map((b) => {
                const t = typed[b.id] ?? { amount: "", section: "", tds: "" };
                return (
                  <li key={b.id} className="space-y-2" data-btc-pay-bill={b.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="text-sm text-ink-900">
                        {dateShort(b.date)} · {b.opening ? `Opening bill ${b.reference ?? "-"}`
                          : `${b.guest ?? "-"}${b.room ? `, room ${b.room}` : ""}${b.invoice ? ` · ${b.invoice}` : ""}`}
                      </p>
                      <p className="text-sm tabular text-grey-600">{moneyPrecise(b.left)} left</p>
                    </div>
                    <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 items-end">
                      <Field label="Paid">
                        {(f) => <Input {...fieldProps(f)} inputMode="decimal" value={t.amount} onChange={(e) => set(b.id, { amount: e.target.value })} />}
                      </Field>
                      <Field label="TDS section">
                        {(f) => (
                          <NativeSelect {...fieldProps(f)} value={t.section} onChange={(e) => set(b.id, { section: e.target.value })}>
                            <option value="">None</option>
                            {view.sections.map((s) => <option key={s} value={s}>{s}</option>)}
                          </NativeSelect>
                        )}
                      </Field>
                      <Field label="TDS">
                        {(f) => <Input {...fieldProps(f)} inputMode="decimal" value={t.tds} onChange={(e) => set(b.id, { tds: e.target.value })} />}
                      </Field>
                      <Checkbox label="All of it" checked={Boolean(t.amount) && paise(Number(t.amount)) + paise(Number(t.tds) || 0) === paise(b.left)}
                        onCheckedChange={(on) => all(b, on)} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {mine.length > 0 && (
            <p className="text-sm text-ink-900 tabular" data-btc-pay-total>
              Paid {moneyPrecise(total)}{tdsTotal ? ` · TDS ${moneyPrecise(tdsTotal)}` : ""}
            </p>
          )}
          {!match && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Received on" hint="The day the money reached the hotel.">
                {(f) => <Input {...fieldProps(f)} type="date" value={receivedOn} max={view.businessDate}
                  onChange={(e) => setReceivedOn(e.target.value)} />}
              </Field>
              <Field label="How">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">Choose one…</option>
                    {Object.entries(view.methods).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Reference" hint="The bank's UTR or the cheque's number.">
                {(f) => <Input {...fieldProps(f)} value={reference} onChange={(e) => setReference(e.target.value)} />}
              </Field>
              <Field label="Note" hint="Optional.">
                {(f) => <Textarea {...fieldProps(f)} rows={1} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </div>
          )}
          {problem && <p role="alert" className="text-sm text-brand-red-700">{problem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
