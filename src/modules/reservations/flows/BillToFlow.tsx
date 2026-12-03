import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Combobox, Dialog, DialogContent, Field, Segmented, toast } from "@/components/ui";
import { listBillingCompanies } from "@/modules/finance";
import { saveBillTo } from "@/modules/reservations/data/groups";
import type { BtcType, Stay } from "@/data/repositories";

/* ══════════════════════════════════════════════════════════════════
   BILL TO COMPANY, ON A BOOKING STILL TO ARRIVE (292, the owner 3 December)

   The company, then what it pays - Room + taxes, Room + taxes + travel,
   Entire bill - or the guest pays. Before check-in only: the server refuses
   after it, and the Bill tab moves a line between the bills instead. The
   bills follow by themselves (app.btc_set).
   ══════════════════════════════════════════════════════════════════ */
export function BillToFlow({ hotelId, stay, open, onOpenChange }: {
  hotelId: string; stay: Stay; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const [who, setWho] = useState<"guest" | "company">(stay.btc ? "company" : "guest");
  const [companyId, setCompanyId] = useState(stay.btc?.companyId ?? "");
  const [type, setType] = useState<BtcType | "">(stay.btc?.type ?? "");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const companies = useQuery({
    queryKey: ["billing-companies", hotelId],
    queryFn: () => listBillingCompanies(hotelId),
    enabled: open && who === "company",
  });
  const company = (companies.data ?? []).find((c) => c.id === companyId) ?? null;
  const why = who === "guest" ? null : !companyId ? "Choose the company." : !type ? "Choose what the company pays." : null;

  const save = async () => {
    setBusy(true);
    const res = await saveBillTo(hotelId, stay.id, who === "guest"
      ? { companyId: null, btcType: null } : { companyId, btcType: type || null });
    setBusy(false);
    if (!res.ok) return toast.error("Not changed", res.reason);
    toast.success("Saved", who === "guest" ? `${stay.guest} pays their own bill.`
      : `${company?.name ?? "The company"} is billed.`);
    onOpenChange(false);
    void qc.invalidateQueries();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Who pays" description={`${stay.guest} · ${stay.reference}`} size="sm"
        footer={
          <div className="flex gap-2 w-full justify-end">
            <Button variant="secondary" size="lg" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="primary" size="lg" loading={busy} disabled={why !== null} onClick={() => void save()}>
              Save
            </Button>
          </div>
        }>
        <div className="space-y-4">
          <Segmented<"guest" | "company"> value={who} onChange={setWho}
            options={[{ value: "guest", label: "The guest pays" }, { value: "company", label: "Bill to company" }]} />
          {who === "company" && <>
            <Field label="Company" required>
              {(f) => (
                <Combobox id={f.id} value={companyId} onChange={setCompanyId}
                  placeholder="Choose one…" searchPlaceholder="Search companies" className="h-12"
                  loading={companies.isLoading} error={companies.error}
                  options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name, description: c.gstin ?? undefined }))} />
              )}
            </Field>
            <Field label="The company pays" required>
              {() => (
                <Segmented<BtcType | ""> value={type} onChange={setType} className="flex-wrap"
                  options={[
                    { value: "room", label: "Room + taxes" },
                    { value: "room_travel", label: "Room + taxes + travel" },
                    { value: "all", label: "Entire bill" },
                  ]} />
              )}
            </Field>
          </>}
          {why && <p className="text-sm text-grey-600 text-right" data-why-greyed>{why}</p>}
          <p className="text-sm text-grey-600">
            Before check-in only. The rate stays as booked: Change rate changes it.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
