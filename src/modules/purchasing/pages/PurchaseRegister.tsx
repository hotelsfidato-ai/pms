import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Download } from "lucide-react";
import { dateShort, moneyPrecise } from "@/lib/format";
import { toCsv, downloadCsv, reportFilename } from "@/lib/csv";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, NativeSelect, Skeleton, ErrorState, EmptyState,
} from "@/components/ui";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { getBillForm, getPurchaseRegister, type RegisterBill } from "@/modules/purchasing/data/register";

/* ══════════════════════════════════════════════════════════════════
   THE PURCHASE REGISTER (release 43; FLOWS-20 item 20), for the CA

   Every supplier bill of a period, one row each, and each return to a
   supplier as a debit note (its figures negative): the supplier and GSTIN,
   cash or credit, the value before GST and the GST at each rate, split
   CGST and SGST when the supplier is of the hotel's state and IGST when of
   another (IGST Act s.7), freight and packing, round-off, the total, the
   TDS and what is paid. Whether the GST may be claimed is the bill's own
   answer. A GSTIN missing on either side leaves the split to the CA.
   ══════════════════════════════════════════════════════════════════ */

const rupees = (n: number | null | undefined) => (n === null || n === undefined ? "-" : moneyPrecise(n));
const monthStart = (d: string) => `${d.slice(0, 8)}01`;

export default function PurchaseRegisterPage() {
  const { code = "" } = useParams<{ code: string }>();
  /* The CSV asks what the PDF and Excel ask: the screen's export right. */
  const mayExport = can(useRole(), "export", "purchasing");
  const form = useQuery({ queryKey: ["bill-form", code], queryFn: () => getBillForm(code), enabled: !!code });
  const today = form.data?.today ?? "";
  const [draft, setDraft] = useState<{ from: string; to: string; supplier: string } | null>(null);
  const [applied, setApplied] = useState<{ from: string; to: string; supplier: string } | null>(null);
  const period = applied ?? (today ? { from: monthStart(today), to: today, supplier: "" } : null);
  const shown = draft ?? period ?? { from: "", to: "", supplier: "" };
  const q = useQuery({
    queryKey: ["purchase-register", code, period],
    queryFn: () => getPurchaseRegister(code, period!.from, period!.to, period!.supplier || null),
    enabled: !!period,
  });
  const apply = (e: FormEvent) => { e.preventDefault(); setApplied(shown); setDraft(null); };
  const rows = q.data?.rows ?? [];
  const rates = q.data?.rates ?? [];
  /* Added in paise, so the totals are exact. */
  const sum = (f: (r: RegisterBill) => number) => rows.reduce((s, r) => s + Math.round(f(r) * 100), 0) / 100;

  const columns: ExportColumn<RegisterBill>[] = [
    { label: "Date", value: (r) => r.date, kind: "date" }, { label: "Number", value: (r) => r.number },
    { label: "Supplier", value: (r) => r.supplier }, { label: "GSTIN", value: (r) => r.gstin },
    { label: "Bill or credit note", value: (r) => r.billNo }, { label: "Against bill", value: (r) => r.against },
    { label: "Paid", value: (r) => (r.payment === "credit" ? "Credit" : r.payment === "cash" ? "Cash" : null) },
    ...rates.flatMap((rate): ExportColumn<RegisterBill>[] => [
      { label: `Taxable ${rate}%`, value: (r) => r.byRate[rate]?.taxable ?? null, kind: "money" },
      { label: `GST ${rate}%`, value: (r) => r.byRate[rate]?.gst ?? null, kind: "money" }]),
    { label: "CGST", value: (r) => r.cgst, kind: "money" }, { label: "SGST", value: (r) => r.sgst, kind: "money" },
    { label: "IGST", value: (r) => r.igst, kind: "money" }, { label: "GST, state not known", value: (r) => r.gstNotPlaced, kind: "money" },
    { label: "Freight and packing", value: (r) => r.charges || null, kind: "money" },
    { label: "Round-off", value: (r) => r.roundOff || null, kind: "money" }, { label: "Total", value: (r) => r.total, kind: "money" },
    { label: "TDS", value: (r) => r.tds || null, kind: "money" }, { label: "Payable", value: (r) => r.payable, kind: "money" },
    { label: "GST claimable", value: (r) => (r.claimable === null ? null : r.claimable ? "Yes" : "No") },
  ];
  const facts: [string, string][] = [["Register", "Purchase register"], ["From", period?.from ?? ""], ["To", period?.to ?? ""],
    ["Supplier", form.data?.suppliers.find((s) => s.id === period?.supplier)?.name ?? "All"], ["Hotel's GSTIN", q.data?.hotelGstin ?? "-"]];
  const csv = () => downloadCsv(reportFilename(code, "purchase register", `${period?.from} to ${period?.to}`),
    toCsv(columns.map((c) => c.label), rows.map((r) => columns.map((c) => { const v = c.value(r); return v === null || v === undefined ? "" : String(v); }))));

  return (
    <Page>
      <PageHeader title="Purchase register"
        breadcrumbs={[{ label: "Purchasing", to: `/h/${code}/purchasing` }, { label: "Purchase register" }]}
        description="Supplier bills and returns, bill by bill, with GST by rate."
        exports={<>
          <ExportButtons screen="purchasing" rows={q.data ? rows : undefined} columns={columns} facts={facts} />
          <Button variant="secondary" size="sm" onClick={csv} disabled={!mayExport || rows.length === 0}><Download className="size-4" />CSV</Button>
        </>}
      />
      <div className="space-y-5">
        <Card>
          <CardBody>
            <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
              <Field label="From" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.from} onChange={(e) => setDraft({ ...shown, from: e.target.value })} />}
              </Field>
              <Field label="To" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.to} onChange={(e) => setDraft({ ...shown, to: e.target.value })} />}
              </Field>
              <Field label="Supplier" className="w-56">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={shown.supplier} onChange={(e) => setDraft({ ...shown, supplier: e.target.value })}>
                    <option value="">All suppliers</option>
                    {(form.data?.suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </NativeSelect>
                )}
              </Field>
              <Button type="submit" variant="primary">Show</Button>
            </form>
          </CardBody>
        </Card>

        {q.data === undefined ? (
          q.isError || form.isError ? <ErrorState title="The register did not load" error={q.error ?? form.error} onRetry={() => void q.refetch()} />
            : <Skeleton className="h-48" />
        ) : rows.length === 0 ? (
          <EmptyState title="No supplier bill in these days" description="A bill recorded on the Store's Supplier bill shows here by its date." />
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {([["Before GST", sum((r) => r.taxable)], ["GST", sum((r) => r.gst)], ["Total", sum((r) => r.total)],
                 ["TDS", sum((r) => r.tds)]] as const).map(([label, v]) => (
                <Card key={label}><CardBody>
                  <p className="text-sm font-medium text-grey-500">{label}</p>
                  <p className="text-xl font-semibold text-ink-900 tabular">{rupees(v)}</p>
                </CardBody></Card>
              ))}
            </div>
            <Card>
              <ul className="divide-y divide-grey-100" data-purchase-register>
                {rows.map((r) => (
                  <li key={r.id} className="px-4 py-3 sm:px-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
                    <Link to={`/h/${code}/stores/doc/${r.id}`} className="text-sm font-medium text-ink-900 hover:underline">
                      {r.supplier}, {r.kind === "bill" ? `bill ${r.billNo}` : `credit note ${r.billNo} against ${r.against}`}
                    </Link>
                    <p className="text-sm font-medium text-right tabular">{rupees(r.total)}</p>
                    <p className="text-xs text-grey-500">{dateShort(r.date)}, {r.number}{r.gstin ? `, GSTIN ${r.gstin}` : ", no GSTIN"}
                      {r.payment ? `, ${r.payment === "credit" ? "credit" : "cash"}` : ""}</p>
                    <p className="text-xs text-grey-500 text-right tabular">
                      {r.place === "intra" ? `CGST ${rupees(r.cgst)} · SGST ${rupees(r.sgst)}`
                        : r.place === "inter" ? `IGST ${rupees(r.igst)}` : `GST ${rupees(r.gst)}, state not known`}
                    </p>
                    <p className="col-span-2 text-xs text-grey-500 tabular">
                      {Object.entries(r.byRate).map(([rate, v]) => `${rate}%: ${rupees(v.taxable)} + ${rupees(v.gst)}`).join(" · ")}
                      {r.tds ? ` · TDS ${rupees(r.tds)}` : ""}{r.claimable === false ? " · GST not claimable" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </div>
    </Page>
  );
}
