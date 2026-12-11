import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { Download, Printer, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { moneyPrecise, dateShort } from "@/lib/format";
import { toCsv, downloadCsv, reportFilename } from "@/lib/csv";
import { useSession } from "@/lib/session";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, DataTable,
  StatusPill, Dialog, DialogContent, Skeleton, ReadFailed, Checkbox, toast, type Column,
} from "@/components/ui";
import { BillPaper } from "@/modules/pos/components/BillSlip";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { useBillPrint } from "@/modules/pos/flows/printBill";
import {
  listBillHistory, listWaiters, getOrder, nextBillHeading, listReprints, type BillHistoryAsk, type BillHistoryRow,
  type Reprint,
} from "@/modules/pos/data/till";

/* ══════════════════════════════════════════════════════════════════
   BILL HISTORY (the owner's D27-370, 27 October)

   Every finished bill - paid, VOID and NC - of any range of dates, found
   by its number, table, guest, how it was paid, the waiter or the outlet.
   For the managers, the Accountant and Reception only (D27-372); a bill
   charged to a room names the stay's guest and room, and every bill shows
   when it was settled.
   Tap one to see the whole bill and print it again (BILL · DUPLICATE, the
   Till's own reprint); the list on screen downloads as a file Excel opens.

   It asks the Till's earlier-bills route, which answers for both.

   RELEASE 42 (pan-old-soft P1 item 10, HotelMate's most-run report): no
   500-row end - a page of 100 at a time, Previous and Next, and how many
   matched in all; From and To may carry a time (when the bill was settled);
   and the SETTLEMENT REGISTER - a total per way of payment over every bill
   matched, not the page - with each payment's reference (317). The files
   carry every bill matched: past one page they are gathered first.

   RELEASE 44 (HotelMate's Print Selected Bills, pan-old-soft gap 4): tick
   bills - or every one on the page - and print them together; each paid one
   prints as BILL · DUPLICATE with the reason picked once from the hotel's
   list (328). The DUPLICATE PRINTS report under the bills: every paid bill
   printed again on the From-To days - which, its total, who, when, where,
   why - downloadable like the rest.
   ══════════════════════════════════════════════════════════════════ */

const PAGE = 100;

const MODE_WORD: Record<string, string> = {
  cash: "Cash", card: "Card", upi: "UPI", room: "To a room", function: "To a function",
  allowance: "Owner's allowance", split: "Split",
};
/** Who the bill was for: the stay's guest on a bill charged to a room, else the name taken at the till. */
const guestOf = (r: BillHistoryRow) => r.stayGuest ?? r.guest;
const modesWords = (r: BillHistoryRow) => (r.modes.length ? r.modes.map((m) => MODE_WORD[m] ?? m).join(", ") : "-");
/** The references typed at the settle (317), "UPI 4521…; Card 0099". */
const refsWords = (r: BillHistoryRow) =>
  (r.references ?? []).map((x) => x.replace(/^(\w+) /, (_, m: string) => `${MODE_WORD[m] ?? m} `)).join("; ");

const STATE: Record<string, { words: string; tone: "success" | "danger" | "neutral" }> = {
  settled: { words: "Paid", tone: "success" },
  void: { words: "VOID", tone: "danger" },
  no_charge: { words: "NC", tone: "neutral" },
};

type Draft = Required<BillHistoryAsk>;

/* The filters as words, for the file (D27-383 item 1). */
const FILTER_WORDS: Array<[keyof Draft, string]> = [
  ["from", "From"], ["fromTime", "From time"], ["to", "To"], ["toTime", "To time"], ["no", "Bill"], ["table", "Table"], ["guest", "Guest"],
  ["mode", "Paid by"], ["waiter", "Waiter"], ["outlet", "Outlet"],
];
const EMPTY: Draft = {
  from: "", fromTime: "", to: "", toTime: "", no: "", table: "", guest: "", mode: "", waiter: "", outlet: "",
};

export default function BillHistoryPage() {
  const { code = "" } = useParams();
  const today = useSession((s) => s.hotels.find((h) => h.code === code)?.businessDate) ?? "";
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [applied, setApplied] = useState<Draft | null>(null);
  /* A report's bill number lands here with ?order= (NC bills, Voids; 2 December): that bill opens. */
  const [params] = useSearchParams();
  const [opened, setOpened] = useState<string | null>(params.get("order"));
  const [problem, setProblem] = useState("");
  const set = (k: keyof Draft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));

  /* It opens on today's business day, as the Till is. */
  useEffect(() => {
    if (today && applied === null) {
      const day = { ...EMPTY, from: today, to: today };
      setDraft(day);
      setApplied(day);
    }
  }, [today, applied]);

  /* Where the page starts; a new search goes back to the first. */
  const [offset, setOffset] = useState(0);
  const [wantAll, setWantAll] = useState(false);
  const history = useQuery({
    queryKey: ["bill-history", code, applied, offset],
    queryFn: () => listBillHistory(code, applied!, { offset, limit: PAGE }),
    enabled: applied !== null,
    placeholderData: (previous) => previous,
  });
  /* Every bill matched, for the files: gathered 500 at a time, only when asked. */
  const all = useQuery({
    queryKey: ["bill-history-all", code, applied],
    queryFn: async () => {
      const out: BillHistoryRow[] = [];
      for (let from = 0; ; from += 500) {
        const page = await listBillHistory(code, applied!, { offset: from, limit: 500 });
        out.push(...page.bills);
        if (!page.capped) return out;
      }
    },
    enabled: applied !== null && wantAll,
  });
  const waiters = useQuery({ queryKey: ["till-waiters", code], queryFn: () => listWaiters(code) });
  /* Ticked bills, printed together (release 44); a new search starts afresh. */
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  useEffect(() => setTicked(new Set()), [applied, offset]);
  const batch = useBillPrint(code);
  /* The hotel's reasons travel on each bill (328); the first ticked one asks. */
  const printTicked = async () => {
    const first = await getOrder(code, [...ticked][0]!).catch(() => null);
    if (!first?.reprintReasons?.length) return void toast.error("Not printed", "The connection is down. Try again when it is back.");
    batch.printMany([...ticked], first.reprintReasons, () => void history.refetch());
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.from && !draft.to && !draft.no.trim() && !draft.table.trim() && !draft.guest.trim()) {
      return setProblem("Pick the dates, or type a bill number, a table or a guest.");
    }
    if (draft.from && draft.to && draft.from > draft.to) return setProblem("The first date is after the last.");
    if ((draft.fromTime && !draft.from) || (draft.toTime && !draft.to)) return setProblem("A time needs its date.");
    setProblem("");
    setApplied(draft);
    setOffset(0);
    setWantAll(false);
  };

  const bills = history.data?.bills ?? [];
  /* The files' rows: this page when it is everything, else every bill matched once gathered. */
  const onePage = Boolean(history.data && offset === 0 && !history.data.capped);
  const fileRows = onePage ? history.data?.bills : all.data;
  const outletName = (c: string) => history.data?.outlets.find((o) => o.code === c)?.name ?? c;

  const download = () => {
    /* Figures are bare numbers so Excel can sum them. An NC bill's value is
       its own column (D27-394), so Total still sums only what was paid; a
       blank is not a zero. The bill's own date, 2026-10-27, sorts there. */
    /* The voluntary service charge is inside Total; the tip is not (260). */
    const csv = toCsv(
      ["Bill", "Date", "Settled at", "Outlet", "Table", "Guest", "Room", "Phone", "Waiter", "Paid by", "Reference", "Total",
       "Service charge", "Tip", "NC value", "State"],
      (fileRows ?? []).map((b) => [
        b.orderNo, b.businessDate, b.settledAt ?? "", outletName(b.outlet), b.table ?? "", guestOf(b) ?? "",
        b.room ?? "", b.phone ?? "", b.waiter ?? "", b.modes.map((m) => MODE_WORD[m] ?? m).join(", "), refsWords(b),
        b.status === "no_charge" ? "" : b.payable.toFixed(2),
        b.serviceCharge ? b.serviceCharge.toFixed(2) : "", b.tip ? b.tip.toFixed(2) : "",
        b.status === "no_charge" ? b.net.toFixed(2) : "", STATE[b.status]?.words ?? b.status,
      ]),
    );
    downloadCsv(reportFilename(code, "bill history", `${applied?.from || "start"} to ${applied?.to || "end"}`), csv);
  };

  /* The CSV's columns, as a real Excel and a PDF (D27-383 item 1). An NC
     bill's value is its own column, so Total sums only what was paid. */
  const exportColumns: ExportColumn<BillHistoryRow>[] = [
    { label: "Bill", value: (b) => b.orderNo }, { label: "Date", value: (b) => b.businessDate, kind: "date" },
    { label: "Settled at", value: (b) => b.settledAt }, { label: "Outlet", value: (b) => outletName(b.outlet) },
    { label: "Table", value: (b) => b.table }, { label: "Guest", value: (b) => guestOf(b) },
    { label: "Room", value: (b) => b.room }, { label: "Phone", value: (b) => b.phone },
    { label: "Waiter", value: (b) => b.waiter }, { label: "Paid by", value: (b) => modesWords(b) },
    { label: "Reference", value: (b) => refsWords(b) || null },
    { label: "Total", value: (b) => (b.status === "no_charge" ? null : b.payable), kind: "money" },
    { label: "Service charge", value: (b) => b.serviceCharge || null, kind: "money" },
    { label: "Tip", value: (b) => b.tip || null, kind: "money" },
    { label: "NC value", value: (b) => (b.status === "no_charge" ? b.net : null), kind: "money" },
    { label: "State", value: (b) => STATE[b.status]?.words ?? b.status },
  ];

  const pageIds = (history.data?.bills ?? []).map((b) => b.id);
  const allTicked = pageIds.length > 0 && pageIds.every((id) => ticked.has(id));
  const tick = (ids: string[], on: boolean) => setTicked((t) => {
    const next = new Set(t);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  const columns: Column<BillHistoryRow>[] = [
    {
      /* The tick is its own tap: it never opens the bill. */
      key: "tick",
      header: <Checkbox aria-label="Tick every bill on this page" checked={allTicked}
                        onCheckedChange={(on) => tick(pageIds, on)} />,
      cell: (b) => (
        <span onClick={(e) => e.stopPropagation()}>
          <Checkbox aria-label={`Tick bill ${b.orderNo}`} checked={ticked.has(b.id)}
                    onCheckedChange={(on) => tick([b.id], on)} />
        </span>
      ),
    },
    { key: "no", header: "Bill", cell: (b) => <span className="font-medium tabular">{b.orderNo}</span> },
    { key: "when", header: "Date and time settled", cell: (b) => <span className="tabular">{dateShort(b.businessDate)} · {b.settledAt ?? "-"}</span> },
    { key: "outlet", header: "Outlet", hideBelow: "lg", cell: (b) => outletName(b.outlet) },
    { key: "table", header: "Table", cell: (b) => b.table ?? "-" },
    {
      key: "guest", header: "Guest", hideBelow: "md",
      cell: (b) => guestOf(b) || b.phone || b.room ? (
        <span>{guestOf(b) ?? "-"}
          {b.room && <span className="block text-2xs text-grey-500 tabular">Room {b.room}</span>}
          {b.phone && <span className="block text-2xs text-grey-500 tabular">{b.phone}</span>}</span>
      ) : "-",
    },
    { key: "waiter", header: "Waiter", hideBelow: "md", cell: (b) => b.waiter ?? "-" },
    {
      key: "mode", header: "Paid by",
      cell: (b) => <span>{modesWords(b)}
        {/* The reference typed at the settle (317). */}
        {refsWords(b) && <span className="block text-2xs text-grey-500 tabular">{refsWords(b)}</span>}</span>,
    },
    {
      /* A voided bill keeps its number and its total, struck (D27-324); a
         bill given free says NC with its value, never a sale (D27-394). */
      key: "total", header: "Total", numeric: true,
      cell: (b) => b.status === "no_charge" ? `NC ${moneyPrecise(b.net)}`
        : <span className={cn(b.status === "void" && "text-grey-500 line-through")}>{moneyPrecise(b.payable)}
            {/* Inside the total: the voluntary service charge; outside it: a tip (260). */}
            {Boolean(b.serviceCharge) && <span className="block text-2xs text-grey-500">incl. service {moneyPrecise(b.serviceCharge ?? 0)}</span>}
            {b.tip ? <span className="block text-2xs text-grey-500">+ tip {moneyPrecise(b.tip)}</span> : null}</span>,
    },
    {
      key: "state", header: "State",
      cell: (b) => <StatusPill tone={STATE[b.status]?.tone ?? "neutral"}>{STATE[b.status]?.words ?? b.status}</StatusPill>,
    },
  ];

  return (
    <Page>
      <PageHeader
        title="Bill history"
        description="Every paid, voided and NC bill of any dates. Open one to see it and print it again."
        actions={<>
          {/* Past one page, the files wait for every bill matched (317). */}
          {!onePage && history.data && !all.data && (
            <Button variant="secondary" size="sm" loading={all.isFetching} onClick={() => setWantAll(true)}>
              Get all {history.data.matched ?? ""} bills for the files
            </Button>
          )}
          <ExportButtons screen="bill-history" rows={fileRows} columns={exportColumns}
            facts={FILTER_WORDS.map(([k, label]): [string, string] => [label, k === "outlet" && applied?.outlet ? outletName(applied.outlet) : applied?.[k] ?? ""])} />
          {/* A CSV, and named so: it was "Download to Excel" (D27-383 item 1). */}
          <Button variant="secondary" size="sm" onClick={download} disabled={!fileRows?.length}>
            <Download className="size-4" />
            CSV
          </Button>
        </>}
      />

      <Card className="mb-4">
        <CardBody>
          <form onSubmit={search} className="space-y-3" data-bill-filters>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label="From">
                {(f) => <Input {...fieldProps(f)} type="date" value={draft.from} max={today || undefined}
                  onChange={(e) => set("from")(e.target.value)} />}
              </Field>
              <Field label="From time" hint="When it was settled; blank, the whole day">
                {(f) => <Input {...fieldProps(f)} type="time" value={draft.fromTime}
                  onChange={(e) => set("fromTime")(e.target.value)} />}
              </Field>
              <Field label="To">
                {(f) => <Input {...fieldProps(f)} type="date" value={draft.to} max={today || undefined}
                  onChange={(e) => set("to")(e.target.value)} />}
              </Field>
              <Field label="To time">
                {(f) => <Input {...fieldProps(f)} type="time" value={draft.toTime}
                  onChange={(e) => set("toTime")(e.target.value)} />}
              </Field>
              <Field label="Bill number">
                {(f) => <Input {...fieldProps(f)} value={draft.no} maxLength={40} placeholder="R-0012"
                  onChange={(e) => set("no")(e.target.value)} />}
              </Field>
              <Field label="Table">
                {(f) => <Input {...fieldProps(f)} value={draft.table} maxLength={40}
                  onChange={(e) => set("table")(e.target.value)} />}
              </Field>
              <Field label="Guest name, phone or room">
                {(f) => <Input {...fieldProps(f)} value={draft.guest} maxLength={60}
                  onChange={(e) => set("guest")(e.target.value)} />}
              </Field>
              <Field label="Paid by">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={draft.mode} onChange={(e) => set("mode")(e.target.value)}>
                    <option value="">Any way</option>
                    {Object.entries(MODE_WORD).map(([v, w]) => <option key={v} value={v}>{w}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Waiter">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={draft.waiter} onChange={(e) => set("waiter")(e.target.value)}>
                    <option value="">Anyone</option>
                    {(waiters.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Field label="Outlet">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={draft.outlet} onChange={(e) => set("outlet")(e.target.value)}>
                    <option value="">All outlets</option>
                    {(history.data?.outlets ?? []).map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Button type="submit"><Search className="size-4" />Show bills</Button>
              <Button type="button" variant="link" onClick={() => { setDraft(EMPTY); setProblem(""); }}>Clear</Button>
              {problem && <p className="text-sm text-brand-red-700" role="alert">{problem}</p>}
            </div>
          </form>
        </CardBody>
      </Card>

      {/* THE SETTLEMENT REGISTER (317): a total per way of payment over every
          paid bill matched - not only this page. */}
      {history.data?.totals && history.data.totals.length > 0 && (
        <Card className="mb-4">
          <CardBody>
            <p className="text-sm font-medium text-ink-900 mb-2">Settlement register: paid bills, by way of payment</p>
            <ul className="divide-y divide-grey-100 border-y border-grey-100" data-bill-totals>
              {history.data.totals.map((t) => (
                <li key={t.method} className="flex items-center gap-3 py-1.5 text-sm">
                  <span className="flex-1">{MODE_WORD[t.method] ?? t.method}</span>
                  <span className="text-grey-600 tabular">{t.bills} bill{t.bills === 1 ? "" : "s"}</span>
                  <span className="w-32 text-right tabular font-medium">{moneyPrecise(t.amount)}</span>
                </li>
              ))}
              <li className="flex items-center gap-3 py-1.5 text-sm font-medium">
                <span className="flex-1">Total taken</span>
                <span className="w-32 text-right tabular">{moneyPrecise(history.data.totals.reduce((a, t) => a + t.amount, 0))}</span>
              </li>
            </ul>
          </CardBody>
        </Card>
      )}

      {history.data && (
        <div className="flex items-center gap-3 mb-2 flex-wrap">
          <p className="text-sm text-grey-600 flex-1" data-bill-count>
            {bills.length === 0
              ? "No bills."
              /* The page's own start: while the next page loads, the last one still shows. */
              : `Bills ${(history.data.offset ?? offset) + 1} to ${(history.data.offset ?? offset) + bills.length}${history.data.matched != null ? ` of ${history.data.matched}` : ""}.`}
          </p>
          {ticked.size > 0 && (
            <Button size="sm" onClick={() => void printTicked()} data-print-ticked>
              <Printer className="size-4" />
              Print {ticked.size} bill{ticked.size === 1 ? "" : "s"}
            </Button>
          )}
          {(offset > 0 || history.data.capped) && (
            <span className="inline-flex gap-2">
              <Button variant="secondary" size="sm" disabled={offset === 0 || history.isFetching}
                onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
              <Button variant="secondary" size="sm" disabled={!history.data.capped || history.isFetching}
                onClick={() => setOffset(offset + PAGE)}>Next</Button>
            </span>
          )}
        </div>
      )}

      <DataTable
        columns={columns}
        rows={bills}
        rowKey={(b) => b.id}
        loading={applied === null || (history.isLoading && !history.data)}
        error={history.isError ? history.error : undefined}
        onRetry={() => void history.refetch()}
        onRowClick={(b) => setOpened(b.id)}
        hasFilters
        onClearFilters={() => { setDraft(EMPTY); setProblem(""); }}
      />

      {applied?.from && applied.to && (
        <DuplicatePrints hotelId={code} from={applied.from} to={applied.to} onOpen={setOpened} />
      )}

      <OpenedBill hotelId={code} id={opened} onClose={() => setOpened(null)} />
      {batch.dialog}
    </Page>
  );
}

/* THE DUPLICATE PRINTS REPORT (328): every paid bill printed again on the
   From-To days, by when it was printed. A duplicate from before 328 has no
   reason: a dash, never a made-up one. */
function DuplicatePrints({ hotelId, from, to, onOpen }: {
  hotelId: string; from: string; to: string; onOpen: (orderId: string) => void;
}) {
  const q = useQuery({
    queryKey: ["bill-reprints", hotelId, from, to],
    queryFn: () => listReprints(hotelId, from, to),
  });
  const columns: Column<Reprint>[] = [
    { key: "no", header: "Bill", cell: (r) => <span className="font-medium tabular">{r.orderNo}</span> },
    { key: "when", header: "Printed again", cell: (r) => <span className="tabular">{dateShort(r.printedOn)} · {r.printedAt}</span> },
    { key: "table", header: "Table", hideBelow: "md", cell: (r) => r.table ?? "-" },
    { key: "amount", header: "Total", numeric: true, cell: (r) => moneyPrecise(r.amount) },
    { key: "by", header: "By", cell: (r) => r.by ?? "-" },
    { key: "reason", header: "Why", cell: (r) => r.reason ?? "-" },
    { key: "where", header: "Where", hideBelow: "lg", cell: (r) => r.where ?? "On a device" },
  ];
  /* A file Excel opens, as the bills' CSV (the reports' Excel and PDF are the
     reports lane's registry, not touched here). A blank is not a zero. */
  const download = () => downloadCsv(reportFilename(hotelId, "duplicate prints", `${from} to ${to}`), toCsv(
    ["Bill", "Bill date", "Printed on", "At", "Outlet", "Table", "Total", "By", "Why", "Where"],
    (q.data ?? []).map((r) => [r.orderNo, r.businessDate, r.printedOn, r.printedAt, r.outlet, r.table ?? "",
      r.amount.toFixed(2), r.by ?? "", r.reason ?? "", r.where ?? "On a device"])));
  return (
    <section className="mt-8" data-duplicate-prints>
      <div className="flex items-center gap-3 mb-2 flex-wrap">
        <h2 className="text-md font-semibold text-ink-900 flex-1">
          Duplicate prints, {dateShort(from)}{from === to ? "" : ` to ${dateShort(to)}`}
        </h2>
        <Button variant="secondary" size="sm" onClick={download} disabled={!q.data?.length}
                aria-label="Duplicate prints as CSV">
          <Download className="size-4" />
          CSV
        </Button>
      </div>
      <DataTable
        columns={columns}
        rows={q.data ?? []}
        rowKey={(r) => r.id}
        loading={q.isLoading}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        onRowClick={(r) => onOpen(r.orderId)}
        empty="No paid bill was printed again on these days."
      />
    </section>
  );
}

/* The whole bill, drawn by the bill's own paper (BillSlip) and printed by the
   Till's own reprint, which the server heads BILL · DUPLICATE (D27-292). */
function OpenedBill({ hotelId, id, onClose }: { hotelId: string; id: string | null; onClose: () => void }) {
  const bill = useBillPrint(hotelId);
  const order = useQuery({
    queryKey: ["bill-history-order", hotelId, id],
    queryFn: () => getOrder(hotelId, id ?? ""),
    enabled: id !== null,
    staleTime: 0,
  });
  return (
    <>
      <Dialog open={id !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent
          size="sm"
          title={order.data ? `Bill ${order.data.orderNo}` : "Bill"}
          footer={
            <>
              <Button variant="secondary" onClick={onClose}>Close</Button>
              <Button disabled={!order.data}
                onClick={() => order.data && void bill.print(order.data.id, () => void order.refetch())}>
                <Printer className="size-4" />
                Print the bill
              </Button>
            </>
          }
        >
          {order.isLoading ? <Skeleton className="h-64 w-full" />
            : order.data ? <BillPaper order={order.data} heading={nextBillHeading(order.data)} />
            : <ReadFailed error={order.error} what="this bill" onRetry={() => void order.refetch()} />}
        </DialogContent>
      </Dialog>
      {bill.dialog}
    </>
  );
}
