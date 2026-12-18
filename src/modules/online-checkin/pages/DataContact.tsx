import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardBody, Field, Input, Page, PageHeader, Skeleton, fieldProps, toast } from "@/components/ui";
import { SettingsSave } from "@/components/app/SettingsSave";
import { useUi } from "@/lib/ui";
import { getSession } from "@/lib/api";
import { useSession } from "@/lib/session";
import { getDataContact, saveDataContact, setNewGuestIdRules } from "@/modules/online-checkin/data/desk";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS' DATA PROTECTION CONTACT (the owner's D14-30, K-12; DPDP
   Act s.8(9), Rules r.9)

   One person for the group - the company that runs the hotels answers for
   guests' data - set by the owner or an Admin. The guest's page shows it
   beside the privacy notice, "Questions about your personal data: ...",
   and nothing while all three are blank.

   THE NEW GUEST ID RULES (the owner's D18-2): this hotel's one switch, off
   until the owner turns it on after the lawyer's review. The owner, the GM
   or an Admin; the server's function decides (migration 344).
   ══════════════════════════════════════════════════════════════════ */

const EMPTY = { name: "", email: "", phone: "" };

export default function DataContact() {
  const code = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["data-contact", code], queryFn: () => getDataContact(code), enabled: !!code });
  const saved = q.data ? { name: q.data.name ?? "", email: q.data.email ?? "", phone: q.data.phone ?? "" } : EMPTY;
  const [form, setForm] = useState(EMPTY);
  useEffect(() => { if (q.data) setForm(saved); }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => saveDataContact(code, form),
    onSuccess: async () => {
      toast.success("Saved", "The guest's page shows it from now on.");
      await qc.invalidateQueries({ queryKey: ["data-contact", code] });
    },
    onError: (e: Error) => toast.error("Not saved", e.message),
  });
  const rules = useMutation({
    mutationFn: (on: boolean) => setNewGuestIdRules(code, on),
    onSuccess: async (_, on) => {
      toast.success(on ? "New guest ID rules on" : "New guest ID rules off");
      await qc.invalidateQueries({ queryKey: ["data-contact", code] });
      /* The desk's screens read the switch from the hotel list. */
      const { hotels } = await getSession().catch(() => ({ hotels: null }));
      if (hotels) useSession.setState({ hotels });
    },
    onError: (e: Error) => toast.error("Not changed", e.message),
  });
  const may = q.data?.mayChange ?? false;
  const line = (key: keyof typeof EMPTY, label: string, extra: Record<string, unknown>) => (
    <Field label={label}>
      {(f) => (
        <Input {...fieldProps(f)} {...extra} value={form[key]} readOnly={!may}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      )}
    </Field>
  );

  return (
    <Page>
      <PageHeader title="Data protection"
        description="The guests' data protection contact: who they ask about their personal data. Shown on the guest's page beside the privacy notice; nothing is shown while it is blank." />
      <Card><CardBody className="flex flex-col gap-3" data-data-contact-form>
        {q.isLoading ? <Skeleton className="h-32 w-full" />
          : q.error ? <p className="text-base text-brand-red-700">{(q.error as Error).message}</p>
          : (
            <>
              {line("name", "Name", { maxLength: 80, autoComplete: "name" })}
              {line("email", "Email", { maxLength: 120, type: "email", autoComplete: "email" })}
              {line("phone", "Phone", { maxLength: 40, type: "tel", autoComplete: "tel" })}
              {!may && <p className="text-sm text-grey-600">The owner or an administrator sets it.</p>}
            </>
          )}
      </CardBody></Card>
      {q.data && (
        <Card><CardBody className="flex flex-col gap-1.5" data-new-guest-id-rules>
          <label className="flex items-center gap-3 text-base text-ink-900 cursor-pointer">
            <span className="flex-1">New guest ID rules (Aadhaar by its QR code)</span>
            <input type="checkbox" role="switch" aria-label="New guest ID rules on"
              checked={q.data.newGuestIdRules === true} disabled={!q.data.mayChangeIdRules || rules.isPending}
              onChange={(e) => rules.mutate(e.target.checked)}
              className="size-4 accent-brand-orange cursor-pointer disabled:cursor-not-allowed" />
          </label>
          <p className="text-sm text-grey-600">
            On, the guest's page and the desk verify an Aadhaar by its QR code or DigiLocker and keep only its
            last 4 digits, take no Aadhaar as a photo, take no ID from a guest under 18, offer to keep a copy of
            the Aadhaar QR, and delete ID photos a year after the stay. Off, the ID steps stay as they are today.
            Leave it off until the lawyer has reviewed the guests' notices.
          </p>
          {!q.data.mayChangeIdRules && (
            <p className="text-sm text-grey-600">The owner, the GM or an administrator switches it.</p>
          )}
        </CardBody></Card>
      )}
      {may && (
        <SettingsSave dirty={JSON.stringify(form) !== JSON.stringify(saved)} saving={save.isPending}
          onSave={() => save.mutate()} />
      )}
    </Page>
  );
}
