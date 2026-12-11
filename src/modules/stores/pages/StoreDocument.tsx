import { Fragment, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Printer, RotateCcw, Truck, Undo2 } from "lucide-react";
import { useDocumentTitle } from "@/lib/documentTitle";
import { printPage } from "@/lib/printPage";
import { dateShort, moneyPrecise } from "@/lib/format";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import {
  Button, DocPage, Dialog, DialogContent, Field, fieldProps, Input, toast,
} from "@/components/ui";
import { deliveryPhoto } from "@/modules/stores/data/stores";
import {
  DOC_TITLE, getDocument, saveReturn, undoDocument, type StoreDocument,
} from "@/modules/stores/data/documents";

/* ══════════════════════════════════════════════════════════════════
   ONE STORE DOCUMENT, ON PAPER (release 43)

   A note's slip, a supplier bill's voucher, a return's debit note, an ask:
   what it is, its number, its lines and who made it, printed from here.
   Undo (the whole of it, with a reason) for whoever may correct the store;
   Return to the supplier from a bill; Issue from an ask. An undone document
   stays, marked so.
   ══════════════════════════════════════════════════════════════════ */

const qty = (n: number | null) => (n === null ? "-" : String(Math.round(n * 1000) / 1000));
const rupees = (n: number | null | undefined) => (n === null || n === undefined ? "-" : moneyPrecise(n));

export default function StoreDocumentPage() {
  const { code = "", id = "" } = useParams<{ code: string; id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useRole();
  const q = useQuery({ queryKey: ["store-document", code, id], queryFn: () => getDocument(code, id), enabled: !!id });
  const d = q.data;
  useDocumentTitle(d ? `${DOC_TITLE[d.kind]} ${d.number}` : "Store document");
  const [undoing, setUndoing] = useState(false);
  const [returning, setReturning] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["store-document", code] });
    void qc.invalidateQueries({ queryKey: ["stores", code] });
    void qc.invalidateQueries({ queryKey: ["store-book", code] });
  };
  const openPhoto = async () => {
    const got = await deliveryPhoto(code, id);
    if (got.ok) window.open(got.url, "_blank", "noopener"); else toast.error(got.reason);
  };

  const toolbar = (
    <>
      <Button variant="secondary" onClick={() => navigate(`/h/${code}/stores/book`)}>
        <ArrowLeft className="size-4" />Day book
      </Button>
      <div className="flex flex-wrap gap-2">
        {d?.kind === "ask" && !d.cancelled && can(role, "create", "stock") && d.lines.some((l) => (l.pending ?? 0) > 0) && (
          <Button variant="secondary" onClick={() => navigate(`/h/${code}/stores/note/${d.toStoreId ? "transfer" : "issue"}?ask=${d.id}`)}>
            <Truck className="size-4" />Issue
          </Button>
        )}
        {d?.kind === "bill" && !d.cancelled && can(role, "create", "stock") && (
          <Button variant="secondary" onClick={() => setReturning(true)}><RotateCcw className="size-4" />Return to supplier</Button>
        )}
        {d?.mayUndo && <Button variant="secondary" onClick={() => setUndoing(true)}><Undo2 className="size-4" />Undo</Button>}
        <Button variant="primary" onClick={() => void printPage()} disabled={!d}><Printer className="size-4" />Print</Button>
      </div>
    </>
  );

  return (
    <DocPage toolbar={toolbar}>
      {d ? <Paper d={d} onPhoto={() => void openPhoto()} />
        : q.isError ? <p className="text-sm text-danger">{q.error instanceof Error ? q.error.message : "It could not be read."}</p>
        : <p className="text-sm text-grey-600">One moment…</p>}
      {d && <UndoDialog open={undoing} onOpenChange={setUndoing} d={d} code={code} onDone={refresh} />}
      {d?.kind === "bill" && <ReturnDialog open={returning} onOpenChange={setReturning} d={d} code={code}
        onDone={(newId) => { refresh(); navigate(`/h/${code}/stores/doc/${newId}`); }} />}
    </DocPage>
  );
}

function Paper({ d, onPhoto }: { d: StoreDocument; onPhoto: () => void }) {
  const facts: [string, ReactNode][] = [
    ["Number", d.number], ["Day", dateShort(d.businessDate)],
    ...(d.kind === "bill" || d.kind === "return" ? [["Supplier", `${d.supplier ?? "-"}${d.gstin ? `, GSTIN ${d.gstin}` : ""}`]] as [string, string][] : []),
    ...(d.kind === "bill" ? [["Bill", `${d.billNo ?? "-"} of ${dateShort(d.billDate)}`],
      ["Paid", d.payment === "credit" ? `On credit, due ${dateShort(d.dueOn)}` : "Cash"],
      ["GST can be claimed", d.gstClaimable ? "Yes" : "No"],
      ...(d.orderReference ? [["Order", d.orderReference]] : [])] as [string, string][] : []),
    ...(d.kind === "return" ? [["Against bill", d.againstNumber ?? "-"],
      ["Supplier's credit note", `${d.creditNoteNo ?? "-"} of ${dateShort(d.creditNoteDate)}`]] as [string, string][] : []),
    ...(d.kind === "issue" || d.kind === "waste" || d.kind === "amenity" || d.kind === "prep" ? [["From", d.store ?? "-"]] as [string, string][] : []),
    /* Room amenities (326): the room and the stay; never charged. */
    ...(d.kind === "amenity" ? [["Room", d.room ?? "-"], ["Stay", d.stayReference ?? "-"], ["Charged", "No, given free"]] as [string, string][] : []),
    /* A preparation (326): what it made and what each cost. */
    ...(d.kind === "prep" ? [["Made", `${qty(d.madeQuantity)} ${d.madeUnit ?? ""} of ${d.madeItem ?? "-"}`], ["Into", d.toStore ?? "-"],
      [`Cost of each ${d.madeUnit ?? "unit"}`, rupees(d.madeUnitCost)]] as [string, string][] : []),
    ...(d.kind === "transfer" ? [["From", d.store ?? "-"], ["To", d.toStore ?? "-"]] as [string, string][] : []),
    ...(d.kind === "issue" ? [["To", [d.outlet, d.department].filter(Boolean).join(", ") || "Not an outlet"]] as [string, string][] : []),
    ...(d.kind === "ask" ? [["Asked of", d.store ?? "-"], ["For", d.toStore ?? d.department ?? "-"]] as [string, string][] : []),
    ...(d.againstNumber && (d.kind === "issue" || d.kind === "transfer") ? [["For ask", d.againstNumber]] as [string, string][] : []),
    ["Made by", `${d.createdBy ?? "-"}, ${d.createdAt}`],
    ...(d.note ? [["Note", d.note]] as [string, string][] : []),
  ];
  const stockLines = d.lines.filter((l) => l.itemId);
  const expenseLines = d.lines.filter((l) => !l.itemId);
  const th = "py-2 pr-3 text-left text-xs font-medium text-grey-500 border-b border-ink-700";
  const td = "py-2 pr-3 align-top border-b border-grey-200 text-sm";
  const num = "text-right tabular";

  return (
    <article className="space-y-5 text-ink-900" data-store-document={d.kind}>
      <header className="space-y-0.5">
        <p className="text-lg font-semibold">{d.hotelName}</p>
        {d.hotelGstin && <p className="text-sm text-grey-700">GSTIN {d.hotelGstin}</p>}
      </header>
      <h1 className="text-xl font-semibold">{DOC_TITLE[d.kind]} {d.number}</h1>
      {d.cancelled && (
        <p className="text-base font-semibold text-danger">
          {d.kind === "ask" ? "Closed" : "Undone"} {d.cancelled.at} by {d.cancelled.by ?? "-"}: {d.cancelled.reason}
        </p>
      )}
      <dl className="grid grid-cols-[9rem_1fr] sm:grid-cols-[11rem_1fr] gap-y-1.5 text-sm">
        {facts.map(([k, v]) => <Fragment key={k}><dt className="text-grey-600">{k}</dt><dd>{v}</dd></Fragment>)}
      </dl>

      {(d.kind === "issue" || d.kind === "transfer" || d.kind === "waste" || d.kind === "amenity" || d.kind === "prep") && (
        <table className="w-full">
          <thead><tr><th className={th}>{d.kind === "prep" ? "What went in" : "Item"}</th><th className={`${th} text-right`}>How many</th>
            {d.kind === "transfer" && <th className={th}>From, to</th>}</tr></thead>
          <tbody>
            {d.moves.map((m, i) => (
              <tr key={i}><td className={td}>{m.item}</td><td className={`${td} ${num}`}>{qty(m.quantity)} {m.unit}</td>
                {d.kind === "transfer" && <td className={td}>{m.from} to {m.to ?? "-"}</td>}</tr>
            ))}
          </tbody>
        </table>
      )}

      {d.kind === "ask" && (
        <table className="w-full">
          <thead><tr><th className={th}>Item</th><th className={`${th} text-right`}>Asked</th>
            <th className={`${th} text-right`}>Issued</th><th className={`${th} text-right`}>Still asked</th></tr></thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id}><td className={td}>{l.item}</td><td className={`${td} ${num}`}>{qty(l.quantity)} {l.unit}</td>
                <td className={`${td} ${num}`}>{qty(l.issued ?? 0)}</td><td className={`${td} ${num}`}>{qty(l.pending ?? 0)}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      {(d.kind === "bill" || d.kind === "return") && (
        /* On a phone each line stacks; the table is from sm, and on paper. */
        <ul className="sm:hidden print:hidden divide-y divide-grey-200 border-y border-ink-700" data-doc-lines-phone>
          {d.lines.map((l) => (
            <li key={l.id} className="py-2.5 text-sm space-y-0.5">
              <p className="font-medium">{l.item ?? l.description}{l.store ? `, ${l.store}` : ""}</p>
              {l.itemId && (
                <p className="text-grey-600 tabular">{qty(l.quantity)} {l.unit}{l.freeQuantity ? ` + ${qty(l.freeQuantity)} free` : ""}
                  {" "}at {rupees(l.rate)}{l.discount ? `, less ${rupees(l.discount)}` : ""}</p>
              )}
              <p className="text-grey-600 tabular">{rupees(l.taxable)} + GST {l.gstRate}% {rupees(l.gst)}</p>
              {d.kind === "bill" && l.returned > 0 && <p className="text-xs text-grey-500">{qty(l.returned)} returned</p>}
            </li>
          ))}
        </ul>
      )}
      {(d.kind === "bill" || d.kind === "return") && (
        <div className="hidden sm:block print:block overflow-x-auto -mx-1 px-1">
          <table className="w-full min-w-[560px]">
            <thead><tr>
              <th className={th}>Item</th><th className={th}>Store</th><th className={`${th} text-right`}>How many</th>
              {d.kind === "bill" && <th className={`${th} text-right`}>Free</th>}
              <th className={`${th} text-right`}>Rate</th>
              {d.kind === "bill" && <th className={`${th} text-right`}>Discount</th>}
              <th className={`${th} text-right`}>Before GST</th><th className={`${th} text-right`}>GST</th>
            </tr></thead>
            <tbody>
              {stockLines.map((l) => (
                <tr key={l.id}>
                  <td className={td}>{l.item}{l.hsn && <span className="block text-xs text-grey-500">HSN {l.hsn}</span>}
                    {d.kind === "bill" && l.returned > 0 && <span className="block text-xs text-grey-500">{qty(l.returned)} returned</span>}</td>
                  <td className={td}>{l.store ?? "-"}</td>
                  <td className={`${td} ${num}`}>{qty(l.quantity)} {l.unit}</td>
                  {d.kind === "bill" && <td className={`${td} ${num}`}>{l.freeQuantity ? qty(l.freeQuantity) : "-"}</td>}
                  <td className={`${td} ${num}`}>{rupees(l.rate)}</td>
                  {d.kind === "bill" && <td className={`${td} ${num}`}>{l.discount ? rupees(l.discount) : "-"}</td>}
                  <td className={`${td} ${num}`}>{rupees(l.taxable)}</td>
                  <td className={`${td} ${num}`}>{rupees(l.gst)}<span className="block text-xs text-grey-500">{l.gstRate}%</span></td>
                </tr>
              ))}
              {expenseLines.map((l) => (
                <tr key={l.id}>
                  <td className={td} colSpan={d.kind === "bill" ? 6 : 4}>{l.description}</td>
                  <td className={`${td} ${num}`}>{rupees(l.taxable)}</td>
                  <td className={`${td} ${num}`}>{rupees(l.gst)}<span className="block text-xs text-grey-500">{l.gstRate}%</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(d.kind === "bill" || d.kind === "return") && (
        <dl className="ml-auto w-full max-w-xs grid grid-cols-[1fr_auto] gap-y-1 text-sm tabular">
          {d.kind === "bill" && <>
            {d.freight ? <><dt className="text-grey-600">Freight</dt><dd className="text-right">{rupees(d.freight)}</dd></> : null}
            {d.packing ? <><dt className="text-grey-600">Packing</dt><dd className="text-right">{rupees(d.packing)}</dd></> : null}
            {d.roundOff ? <><dt className="text-grey-600">Round-off</dt><dd className="text-right">{rupees(d.roundOff)}</dd></> : null}
          </>}
          <dt className="font-semibold border-t border-ink-700 pt-1">Total</dt>
          <dd className="font-semibold text-right border-t border-ink-700 pt-1">{rupees(d.total)}</dd>
          {d.kind === "bill" && d.tds ? <>
            <dt className="text-grey-600">TDS deducted</dt><dd className="text-right">{rupees(d.tds)}</dd>
            <dt className="text-grey-600">To pay</dt><dd className="text-right">{rupees((d.total ?? 0) - d.tds)}</dd>
          </> : null}
        </dl>
      )}

      {d.kind === "bill" && (
        <div className="space-y-1 text-sm no-print">
          {d.hasPhoto ? <button type="button" className="text-ink-900 underline" onClick={onPhoto}>Photo of the bill</button>
            : <p className="text-grey-600">No photo of the bill.</p>}
          {d.returns.map((r) => (
            <p key={r.id}><Link className="underline" to={`../doc/${r.id}`} relative="path">Return {r.number}</Link>,{" "}
              {dateShort(r.day)}, credit note {r.creditNoteNo}, {rupees(r.total)}</p>
          ))}
        </div>
      )}
      {d.kind === "ask" && d.notes.length > 0 && (
        <p className="text-sm no-print">Issued on {d.notes.map((n, i) => (
          <span key={n.id}>{i > 0 && ", "}<Link className="underline" to={`../doc/${n.id}`} relative="path">{n.number}</Link></span>
        ))}</p>
      )}
      <div className="grid grid-cols-2 gap-8 pt-10 text-sm text-grey-600">
        <p className="border-t border-grey-300 pt-1">{d.kind === "ask" ? "Asked by" : d.kind === "bill" ? "Received by" : "Given by"}</p>
        <p className="border-t border-grey-300 pt-1">{d.kind === "issue" || d.kind === "transfer" ? "Taken by" : "Checked by"}</p>
      </div>
    </article>
  );
}

function UndoDialog({ open, onOpenChange, d, code, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; d: StoreDocument; code: string; onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const out = await undoDocument(code, d.kind, d.id, reason);
    setBusy(false);
    if (!out.ok) { toast.error("Not undone", out.reason); return; }
    toast.success(`${d.number} undone`);
    onOpenChange(false);
    onDone();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Undo ${DOC_TITLE[d.kind].toLowerCase()} ${d.number}?`}
        description={d.kind === "bill" ? "Every line comes out of its store again, and a credit bill comes off Supplier dues. The bill stays, marked undone."
          : d.kind === "return" ? "The goods go back into their stores, and the credit note comes off Supplier dues."
          : "Every line is taken back, in its own store. The note stays, marked undone."}
        footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Keep it</Button>
          <Button variant="danger" onClick={() => void go()} disabled={busy || !reason.trim()}>{busy ? "Undoing…" : "Undo it"}</Button></>}>
        <Field label="Why">
          {(f) => <Input {...fieldProps(f)} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ open, onOpenChange, d, code, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; d: StoreDocument; code: string; onDone: (id: string) => void;
}) {
  const [noteNo, setNoteNo] = useState("");
  const [noteDate, setNoteDate] = useState("");
  const [back, setBack] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const lines = d.lines.filter((l) => l.itemId);
  const go = async () => {
    setBusy(true);
    const out = await saveReturn(code, d.id, {
      creditNoteNo: noteNo, creditNoteDate: noteDate, note: null,
      lines: Object.entries(back).filter(([, v]) => v.trim() !== "").map(([lineId, v]) => ({ lineId, quantity: Number(v) })),
    });
    setBusy(false);
    if (!out.ok) { toast.error("Not returned", out.reason); return; }
    toast.success(`Return ${out.number} saved`, `${moneyPrecise(out.total)} off what is owed to ${d.supplier ?? "the supplier"}.`);
    onOpenChange(false);
    onDone(out.id);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Return to the supplier"
        description="How many of each line go back. GST comes back in proportion; Supplier dues go down by the credit note."
        footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => void go()} disabled={busy}>{busy ? "Saving…" : "Save the return"}</Button></>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier's credit note number">
              {(f) => <Input {...fieldProps(f)} value={noteNo} maxLength={60} onChange={(e) => setNoteNo(e.target.value)} />}
            </Field>
            <Field label="Its date">
              {(f) => <Input {...fieldProps(f)} type="date" value={noteDate} min={d.billDate ?? undefined}
                onChange={(e) => setNoteDate(e.target.value)} />}
            </Field>
          </div>
          {lines.map((l) => {
            const left = Math.round(((l.quantity ?? 0) + l.freeQuantity - l.returned) * 1000) / 1000;
            return (
              <Field key={l.id} label={`${l.item}, ${l.store ?? "-"}`} hint={`${left} ${l.unit} can go back`}>
                {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={back[l.id] ?? ""} disabled={left <= 0}
                  onChange={(e) => setBack({ ...back, [l.id]: e.target.value })} />}
              </Field>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
