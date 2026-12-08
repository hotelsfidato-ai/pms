import { useQuery } from "@tanstack/react-query";
import { Button, Combobox, Field, fieldProps, Input, Segmented } from "@/components/ui";
import { listBillingCompanies } from "@/modules/finance";
import type { BtcType } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   BILL TO COMPANY ON A NEW BOOKING (292, the owner 3 December; D8-1)

   The company, then what it pays. One block for the full booking page and
   Quick booking, so the two cannot drift. The caller keeps the state and
   says when the Company section is on (D27-372).
   ══════════════════════════════════════════════════════════════════ */
export function BillToCompanyFields({ hotelId, companyId, onCompany, btcType, onBtcType, errors, boxClass = "h-12" }: {
  hotelId: string;
  companyId: string; onCompany: (id: string) => void;
  btcType: BtcType | ""; onBtcType: (t: BtcType | "") => void;
  errors: { company?: string | undefined; btcType?: string | undefined };
  boxClass?: string;
}) {
  const billable = useQuery({
    queryKey: ["billing-companies", hotelId],
    queryFn: () => listBillingCompanies(hotelId),
  });
  const company = (billable.data ?? []).find((c) => c.id === companyId) ?? null;
  return <>
    <Field label="Company" required error={errors.company}>
      {/* Searchable (PAT-05, D27-400): the GSTIN under each
          name, so the bill goes to the right company. */}
      {(f) => (
        <Combobox id={f.id} invalid={f.invalid} value={companyId} onChange={onCompany}
          placeholder="Choose one…" searchPlaceholder="Search companies" className={boxClass}
          loading={billable.isLoading} error={billable.error}
          options={(billable.data ?? []).map((cmp) => ({ value: cmp.id, label: cmp.name, description: cmp.gstin ?? undefined }))} />
      )}
    </Field>
    {/* Its GSTIN, read-only (D27-163, D27-193): from the company's
        record, which the tax invoice prints. Nothing is stored here. */}
    {company && (
      <p className="text-base text-grey-600" data-gstin>
        {company.gstin
          ? <>GSTIN <span className="tabular text-ink-900 font-medium">{company.gstin}</span>, from {company.name}'s record. The tax invoice prints it.</>
          : `${company.name} has no GSTIN on its record.`}
      </p>
    )}
    <Field label="The company pays" required error={errors.btcType}>
      {() => (
        <div data-btc-type>
          <Segmented<BtcType | ""> value={btcType} className="flex-wrap" onChange={onBtcType}
            options={[
              { value: "room", label: "Room + taxes" },
              { value: "room_travel", label: "Room + taxes + travel" },
              { value: "all", label: "Entire bill" },
            ]} />
        </div>
      )}
    </Field>
    {btcType && (
      <p className="text-sm text-grey-600" data-btc-words>
        {btcType === "all"
          ? `One bill, the company's: the room, food, travel and everything else.`
          : `The room and its GST${btcType === "room_travel" ? ", and a pickup or drop," : ""} go to the company's bill by themselves; food, laundry and the rest to the guest's own bill.`}
      </p>
    )}
  </>;
}

/* ── Over the company's credit limit (D27-275) ────────────────────
   The server's sentence. The owner, an administrator or the GM may book it
   anyway with a reason, which the activity log keeps; anybody else is told
   who can. */
export function OverLimit({ reason, mayAllow, allowReason, onReason, saving, onAllow }: {
  reason: string; mayAllow: boolean; allowReason: string;
  onReason: (v: string) => void; saving: boolean; onAllow: () => void;
}) {
  return (
    <div className="rounded-lg border border-grey-200 bg-grey-50 p-3 space-y-2" data-over-limit>
      <p className="text-base text-ink-900">{reason}</p>
      {mayAllow ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          {/* A visible label (UXF-33): it is an audit field. */}
          <Field label="Why it is allowed" className="flex-1">
            {(f) => <Input {...fieldProps(f)} value={allowReason} onChange={(e) => onReason(e.target.value)} />}
          </Field>
          <Button variant="secondary" loading={saving} disabled={saving || !allowReason.trim()}
            onClick={onAllow}>
            Allow, with reason
          </Button>
        </div>
      ) : (
        <p className="text-sm text-grey-600">
          The owner, an administrator or the general manager can allow it.
        </p>
      )}
    </div>
  );
}
