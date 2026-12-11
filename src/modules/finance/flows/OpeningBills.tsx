import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FilePlus2 } from "lucide-react";
import { useRole } from "@/lib/session";
import { moneyPrecise, dateShort } from "@/lib/format";
import { Button, Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, Textarea, toast } from "@/components/ui";
import { listBillingCompanies } from "@/modules/finance/data/folios";
import { addOpeningBill, takeBackOpeningBill } from "@/modules/finance/data/receipts";

/* ══════════════════════════════════════════════════════════════════
   A COMPANY'S OPENING BILLS (release 42, lane FIN item 3)

   An unpaid bill from before Fidato: the company, the old bill's number,
   its date and what is unpaid. It joins the company's BTC bills and is paid
   like one; the City ledger and Money owed by age count it. Not revenue,
   not tax, not a sale. On BTC bills and Company accounts; the owner, an
   Admin, the GM or the accountant (the server asks the same). Many at once:
   the Companies template in Settings, Import data.
   ══════════════════════════════════════════════════════════════════ */

/** Who brings opening bills in, and takes one back. */
export const useMayOpenBills = () => ["owner", "admin", "gm", "finance"].includes(useRole());

const refreshAll = (qc: ReturnType<typeof useQueryClient>, hotelId: string) => {
  for (const key of ["btc", "city-ledger", "company-payments", "report"]) void qc.invalidateQueries({ queryKey: [key, hotelId] });
};

export function OpeningBillButton({ hotelId }: { hotelId: string }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const companies = useQuery({
    queryKey: ["billing-companies", hotelId], queryFn: () => listBillingCompanies(hotelId), enabled: open,
  });
  const [companyId, setCompanyId] = useState("");
  const [reference, setReference] = useState("");
  const [billDate, setBillDate] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!useMayOpenBills()) return null;

  const submit = async () => {
    setProblem(null);
    setBusy(true);
    const res = await addOpeningBill(hotelId, { companyId, reference: reference.trim(), billDate, amount: Number(amount) });
    setBusy(false);
    if (!res.ok) return setProblem(res.reason ?? "Not added.");
    toast.success("Opening bill added", `${reference.trim()}, ${moneyPrecise(Number(amount))}. It is on BTC bills.`);
    setReference(""); setAmount(""); setBillDate("");
    refreshAll(qc, hotelId);
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} data-opening-bill-button>
        <FilePlus2 className="size-4" /> Opening bills
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="A company's opening bill"
          description="An unpaid bill from before Fidato. It is an opening balance on the company's account: not revenue, not tax."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
              <Button variant="primary" loading={busy}
                disabled={!companyId || !reference.trim() || !billDate || !(Number(amount) > 0)}
                onClick={() => void submit()}>
                Add the bill
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Field label="Company" required>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                  <option value="">Choose one…</option>
                  {(companies.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </NativeSelect>
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Old bill no." required>
                {(f) => <Input {...fieldProps(f)} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}
              </Field>
              <Field label="Bill date" required hint="Before the hotel's first day on Fidato.">
                {(f) => <Input {...fieldProps(f)} type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />}
              </Field>
              <Field label="Unpaid" required>
                {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" placeholder="-" value={amount}
                  onChange={(e) => setAmount(e.target.value)} />}
              </Field>
            </div>
            <p className="text-sm text-grey-600">Many at once: the Companies template, in Settings, Import data.</p>
            {problem && <p role="alert" className="text-sm text-brand-red-700">{problem}</p>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Take back an opening bill typed by mistake, with why - while nothing is paid on it. */
export function TakeBackOpeningBill({ hotelId, bill }: {
  hotelId: string; bill: { id: string; reference: string | null; date: string; amount: number };
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  return (
    <>
      <button type="button" className="text-2xs font-medium text-brand-orange hover:underline"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}>
        Take back
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" title="Take this opening bill back?"
          description={`${bill.reference ?? "-"} of ${dateShort(bill.date)}, ${moneyPrecise(bill.amount)}. It stays on record, taken back.`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
              <Button variant="danger" loading={busy} disabled={!reason.trim()} onClick={async () => {
                setBusy(true);
                const res = await takeBackOpeningBill(hotelId, bill.id, reason.trim());
                setBusy(false);
                if (!res.ok) return void toast.error("Not taken back", res.reason);
                toast.success("Opening bill taken back");
                setOpen(false);
                refreshAll(qc, hotelId);
              }}>Take back</Button>
            </>
          }>
          <Field label="Why" required>
            {(f) => <Textarea {...fieldProps(f)} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </DialogContent>
      </Dialog>
    </>
  );
}
