import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { Button, Dialog, DialogContent, Field, fieldProps, Input, Textarea, toast } from "@/components/ui";
import { reissueToCompany } from "@/modules/finance/data/billing";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";

/* ══════════════════════════════════════════════════════════════════
   ADD THE COMPANY'S GSTIN AFTER CHECK-OUT (the owner, 5 December 2026,
   release 38)

   The guest forgot to give their company's GSTIN and the tax invoice is
   issued. It is never edited: the server issues a credit note against it and
   a new tax invoice to the company, with the same lines, in one go
   (invoices.ts, `/reissue`). For the GM and the owner (and an
   administrator) - the server asks the same.
   ══════════════════════════════════════════════════════════════════ */

export function AddCompanyGstin({ hotelId, number }: { hotelId: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState({ company: "", gstin: "", address: "" });
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const role = useRole();

  if (!can(role, "approve", "reservation")) return null;

  const submit = async () => {
    setBusy(true);
    const result = await reissueToCompany(hotelId, number, to);
    setBusy(false);
    if (!result.ok) return toast.error("Not issued", result.reason);
    setOpen(false);
    toast.success(`Tax invoice ${result.number}`, `${number} is cancelled by a credit note. All three stay on the record.`);
    void queryClient.invalidateQueries();
    navigate(`/h/${hotelId}/invoices/doc/${result.number}`);
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} data-add-company-gstin>
        <Building2 className="size-4" />
        Add company GSTIN
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Add a company's GSTIN to ${number}`}
          description="A credit note cancels this invoice, and a new tax invoice with the same charges is issued to the company."
          size="sm"
          footer={
            <div className="flex gap-2 w-full justify-end">
              <Button variant="secondary" size="lg" onClick={() => setOpen(false)}>Keep it</Button>
              <Button variant="primary" size="lg" loading={busy}
                disabled={!to.company.trim() || !to.gstin.trim()}
                onClick={() => void submit()}>
                Issue to the company
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <Field label="Company name" required hint="As on its GST certificate.">
              {(f) => <Input {...fieldProps(f)} value={to.company}
                onChange={(e) => setTo({ ...to, company: e.target.value })} />}
            </Field>
            <Field label="GSTIN" required>
              {(f) => <Input {...fieldProps(f)} value={to.gstin} maxLength={15} placeholder="27AAPFU0939F1ZV"
                onChange={(e) => setTo({ ...to, gstin: e.target.value.toUpperCase() })} />}
            </Field>
            <Field label="Company address">
              {(f) => <Textarea {...fieldProps(f)} rows={2} value={to.address}
                onChange={(e) => setTo({ ...to, address: e.target.value })} />}
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
