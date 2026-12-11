import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { Download } from "lucide-react";
import { cn } from "@/lib/cn";
import { dateShort, moneyPrecise } from "@/lib/format";
import { toCsv, downloadCsv, reportFilename } from "@/lib/csv";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import {
  Page, PageHeader, Card, CardBody, Button, Field, fieldProps, Input, Skeleton, ErrorState, EmptyState, Menu, MenuItem,
} from "@/components/ui";
import { ExportButtons, type ExportColumn } from "@/modules/reports";
import { getStore } from "@/modules/stores/data/stores";
import { DOC_TITLE, getDayBook, type BookEntry, type DocKind } from "@/modules/stores/data/documents";

/* ══════════════════════════════════════════════════════════════════
   THE STORE DAY BOOK (release 43; FLOWS-20 item 20)

   Every store document of a day - or of any From-To - in the order it was
   made: bills, notes, returns, asks, and the single movements made from the
   shelf, each with what it is worth and who made it. The day's in and out
   at the top. Short enough for the GM to read at night, on a phone.
   The new documents start here.
   ══════════════════════════════════════════════════════════════════ */

const MOVE_WORDS: Record<string, string> = {
  receipt: "Received", issue: "Issued", wastage: "Wasted", breakage: "Broken", return: "Returned to supplier",
  adjustment: "Count corrected", transfer: "Moved",
};
const rupees = (n: number | null | undefined) => (n === null || n === undefined ? "-" : moneyPrecise(n));

/** What an entry is, in words. */
export function entryWhat(e: BookEntry): string {
  if (e.type === "movement") return `${MOVE_WORDS[e.kind] ?? e.kind}: ${e.item}, ${e.quantity} ${e.unit}`;
  const title = DOC_TITLE[e.kind as DocKind] ?? e.kind;
  return `${title} ${e.number}`;
}
/** Where it went, or whom it is from. */
export function entryDetail(e: BookEntry): string {
  if (e.type === "movement") return [e.store, e.supplier ?? e.department].filter(Boolean).join(", ");
  switch (e.kind) {
    case "bill": return `${e.supplier ?? "-"}, bill ${e.billNo ?? "-"}`;
    case "return": return e.supplier ?? "-";
    case "transfer": return `${e.store ?? "-"} to ${e.toStore ?? "-"}`;
    case "ask": return `${e.toStore ?? e.department ?? "-"} asks ${e.store ?? "-"}`;
    case "prep": return `${e.store ?? "-"} into ${e.toStore ?? "-"}`;
    case "amenity": return `${e.store ?? "-"} to room ${e.room ?? "-"}`;
    default: return [e.store, e.outlet ?? e.department].filter(Boolean).join(" to ");
  }
}

export default function StoreBookPage() {
  const { code = "" } = useParams<{ code: string }>();
  /* The CSV asks what the PDF and Excel ask: the screen's export right. */
  const mayExport = can(useRole(), "export", "stock");
  const navigate = useNavigate();
  const role = useRole();
  const mayMake = can(role, "create", "stock");
  const store = useQuery({ queryKey: ["stores", code], queryFn: () => getStore(code), enabled: !!code });
  const today = store.data?.businessDate ?? "";
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const period = applied ?? (today ? { from: today, to: today } : null);
  const q = useQuery({
    queryKey: ["store-book", code, period?.from, period?.to],
    queryFn: () => getDayBook(code, period!.from, period!.to),
    enabled: !!period,
  });
  const shown = draft ?? period ?? { from: "", to: "" };
  const search = (e: FormEvent) => { e.preventDefault(); setApplied(shown); };
  const entries = q.data?.entries ?? [];
  const t = q.data?.totals;

  const exportColumns: ExportColumn<BookEntry>[] = [
    { label: "Day", value: (e) => e.day, kind: "date" }, { label: "Time", value: (e) => e.at },
    { label: "What", value: entryWhat }, { label: "Where, or from", value: entryDetail },
    { label: "Value", value: (e) => e.value, kind: "money" }, { label: "Who", value: (e) => e.who },
    { label: "Undone", value: (e) => (e.cancelled ? "Yes" : "") },
  ];
  const facts: [string, string][] = [["Register", "Store day book"], ["From", period?.from ?? ""], ["To", period?.to ?? ""]];
  const csv = () => downloadCsv(reportFilename(code, "store day book", `${period?.from} to ${period?.to}`),
    toCsv(exportColumns.map((c) => c.label), entries.map((e) => exportColumns.map((c) => {
      const v = c.value(e);
      return v === null || v === undefined ? "" : typeof v === "number" ? v.toFixed(2) : String(v);
    }))));

  return (
    <Page>
      <PageHeader title="Day book"
        breadcrumbs={[{ label: "Store", to: `/h/${code}/stores` }, { label: "Day book" }]}
        description="Every store document, in the order it was made."
        actions={<>
          {mayMake && (
            <Menu label="New">
              <MenuItem onSelect={() => navigate(`/h/${code}/stores/bill`)}>Supplier bill</MenuItem>
              <MenuItem onSelect={() => navigate(`/h/${code}/stores/note/issue`)}>Issue note</MenuItem>
              <MenuItem onSelect={() => navigate(`/h/${code}/stores/note/transfer`)}>Move note</MenuItem>
              <MenuItem onSelect={() => navigate(`/h/${code}/stores/note/waste`)}>Waste note</MenuItem>
              <MenuItem onSelect={() => navigate(`/h/${code}/stores/note/prep`)}>Preparation</MenuItem>
            </Menu>
          )}
        </>}
        exports={<>
          <ExportButtons screen="store" rows={q.data ? entries : undefined} columns={exportColumns} facts={facts} />
          <Button variant="secondary" size="sm" onClick={csv} disabled={!mayExport || entries.length === 0}>
            <Download className="size-4" />CSV
          </Button>
        </>}
      />
      <div className="space-y-5">
        <Card>
          <CardBody>
            <form onSubmit={search} className="flex flex-wrap items-end gap-3">
              <Field label="From" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.from} max={today || undefined}
                  onChange={(e) => setDraft({ ...shown, from: e.target.value })} />}
              </Field>
              <Field label="To" className="w-40">
                {(f) => <Input {...fieldProps(f)} type="date" value={shown.to} max={today || undefined}
                  onChange={(e) => setDraft({ ...shown, to: e.target.value })} />}
              </Field>
              <Button type="submit" variant="primary">Show</Button>
            </form>
          </CardBody>
        </Card>

        {t && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-day-totals>
            {([["Received", t.received], ["Issued", t.issued], ["Wasted", t.wasted], ["Returned", t.returned]] as const)
              .map(([label, v]) => (
                <Card key={label}><CardBody>
                  <p className="text-sm font-medium text-grey-500">{label}</p>
                  <p className="text-xl font-semibold text-ink-900 tabular">{rupees(v)}</p>
                </CardBody></Card>
              ))}
          </div>
        )}

        {q.data === undefined ? (
          q.isError ? <ErrorState title="The day book did not load" error={q.error} onRetry={() => void q.refetch()} />
            : <Skeleton className="h-48" />
        ) : entries.length === 0 ? (
          <EmptyState title="Nothing was recorded" description="No store document and no movement in these days." />
        ) : (
          <Card>
            <ul className="divide-y divide-grey-100" data-day-book>
              {entries.map((e) => (
                <li key={`${e.type}-${e.id}`} className="px-4 py-3 sm:px-5 flex items-start gap-4 min-h-14">
                  <span className="w-14 shrink-0 text-sm text-grey-500 tabular">
                    {period && period.from !== period.to && <span className="block">{dateShort(e.day)}</span>}{e.at}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-medium text-ink-900", e.cancelled && "line-through text-grey-500")}>
                      {e.type === "document"
                        ? <Link to={`/h/${code}/stores/doc/${e.id}`} className="hover:underline">{entryWhat(e)}</Link>
                        : entryWhat(e)}
                    </p>
                    <p className="text-sm text-grey-600">{entryDetail(e)}{e.lines ? `, ${e.lines} ${e.lines === 1 ? "line" : "lines"}` : ""}
                      {e.cancelled ? ", undone" : ""}</p>
                    <p className="text-xs text-grey-500">{e.who ?? "-"}</p>
                  </div>
                  <span className="shrink-0 text-sm font-medium text-ink-900 tabular">{rupees(e.kind === "bill" ? e.total : e.value)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </Page>
  );
}
