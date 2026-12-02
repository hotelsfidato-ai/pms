import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useRole } from "@/lib/session";
import { can } from "@/lib/permissions";
import { gstinProblem } from "../../../../api/src/validate.ts";
import { Field, fieldProps, Input, toast } from "@/components/ui";
import { listCompanyRecords } from "@/modules/contracts";
import { findKnownGstin } from "@/modules/reservations/data/booking";
import { gstinFacts, gstinFactsWords } from "@/modules/reservations/gstinFacts";

/* ══════════════════════════════════════════════════════════════════
   A COMPANY GUEST'S COMPANY - New booking's fields, and Quick booking's

   GSTIN, company name and address (D27-371, D27-392), moved out of
   BookingPage.tsx so both forms ask the same thing (lane Q). Under the
   GSTIN, what the number says by itself (gstinFacts: the state, who holds
   it, the PAN) and a link to check it on the GST portal - the GSTIN is
   copied and the portal opens; the person solves its captcha, nothing here
   automates it. A GSTIN the group already knows fills the name and address:
   Companies and agents at once, else the server's earlier booking, once,
   and only into an empty name.
   ══════════════════════════════════════════════════════════════════ */

export type GuestCompany = { name: string; gstin: string; address: string };

export const GST_PORTAL = "https://services.gst.gov.in/services/searchtp";

export function GuestCompanyFields({ hotelId, value, onChange, errors, onLeave, inputClass = "h-12 text-base" }: {
  hotelId: string;
  value: GuestCompany;
  onChange: (next: GuestCompany) => void;
  /** Each box's own problem, once shown. */
  errors: { gstin?: string | undefined; name?: string | undefined };
  onLeave: (box: "gstin" | "name") => void;
  inputClass?: string;
}) {
  const role = useRole();
  const companyList = useQuery({
    queryKey: ["company-records", hotelId],
    queryFn: () => listCompanyRecords(hotelId),
  });
  const gstin = value.gstin.trim();
  const facts = gstinFacts(gstin);
  const byGstin = facts ? companyList.data?.find((c) => c.gstin?.toUpperCase() === gstin) : undefined;
  const byName = companyList.data?.find((c) => c.name.trim().toLowerCase() === value.name.trim().toLowerCase());
  /* Not on the list this clerk reads: the group may still know it. */
  const known = useQuery({
    queryKey: ["known-gstin", hotelId, gstin],
    queryFn: () => findKnownGstin(hotelId, gstin),
    enabled: !!facts && !byGstin && !companyList.isLoading,
    staleTime: Infinity,
  });
  const found = known.data;
  const listed = byGstin?.name ?? (found?.from === "company" ? found.name : null);
  useEffect(() => {
    if (found && !value.name.trim()) onChange({ ...value, name: found.name, address: value.address || (found.address ?? "") });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);

  const checkOnPortal = () => {
    void navigator.clipboard?.writeText(gstin).then(
      () => toast.success("GSTIN copied", "Paste it on the GST portal."), () => undefined);
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="GSTIN" required
          hint="The tax invoice is made out to the company. The guest still pays."
          error={gstin.length === 15 ? gstinProblem(gstin) ?? undefined : errors.gstin}>
          {(f) => (
            <Input {...fieldProps(f)} value={value.gstin} maxLength={15} onBlur={() => onLeave("gstin")}
              onChange={(e) => {
                const v = e.target.value.toUpperCase();
                const hit = v.length === 15 ? companyList.data?.find((c) => c.gstin?.toUpperCase() === v) : undefined;
                onChange(hit
                  ? { gstin: v, name: hit.name, address: [hit.addressLine, hit.city, hit.state, hit.pincode].filter(Boolean).join(", ") }
                  : { ...value, gstin: v });
              }}
              className={`${inputClass} tabular uppercase`} data-guest-gstin />
          )}
        </Field>
        <Field label="Company name" required error={errors.name}>
          {(f) => (
            <Input {...fieldProps(f)} value={value.name} maxLength={120} onBlur={() => onLeave("name")}
              onChange={(e) => onChange({ ...value, name: e.target.value })} className={inputClass} />
          )}
        </Field>
      </div>
      {facts && (
        <p className="text-sm text-grey-600 flex flex-wrap items-center gap-x-3 gap-y-1" data-gstin-facts>
          <span className="tabular">{gstinFactsWords(facts)}</span>
          <a href={GST_PORTAL} target="_blank" rel="noopener noreferrer" onClick={checkOnPortal}
            className="inline-flex items-center gap-1 font-medium text-ink-900 underline underline-offset-4
                       rounded-sm focus-visible:outline-2 focus-visible:outline-brand-orange">
            Check on the GST portal <ExternalLink className="size-3.5" />
          </a>
        </p>
      )}
      <Field label="Company address">
        {(f) => (
          <Input {...fieldProps(f)} value={value.address} maxLength={200}
            onChange={(e) => onChange({ ...value, address: e.target.value })} className={inputClass} />
        )}
      </Field>
      {facts && (companyList.data || known.isSuccess) && (
        <p className="text-base text-grey-600" data-company-on-list>
          {listed ? `Found: ${listed}, on Companies and agents.`
            : byName ? `${byName.name} is on Companies and agents ${byName.gstin ? `with GSTIN ${byName.gstin}` : "without a GSTIN"}. This booking keeps the GSTIN typed here; the list is not changed.`
              : found?.from === "booking" ? `Known from an earlier booking as ${found.name}.`
                : can(role, "create", "company")
                  ? "This company is not on your list. Saving the booking adds it to Companies and agents."
                  : "This company is not on your list. It is kept on this booking; the GM can add it to Companies and agents."}
        </p>
      )}
    </>
  );
}
