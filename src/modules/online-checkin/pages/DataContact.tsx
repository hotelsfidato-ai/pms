import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardBody, Field, Input, Page, PageHeader, Skeleton, fieldProps, toast } from "@/components/ui";
import { SettingsSave } from "@/components/app/SettingsSave";
import { useUi } from "@/lib/ui";
import { getDataContact, saveDataContact } from "@/modules/online-checkin/data/desk";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS' DATA PROTECTION CONTACT (the owner's D14-30, K-12; DPDP
   Act s.8(9), Rules r.9)

   One person for the group - the company that runs the hotels answers for
   guests' data - set by the owner or an Admin. The guest's page shows it
   beside the privacy notice, "Questions about your personal data: ...",
   and nothing while all three are blank.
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
      {may && (
        <SettingsSave dirty={JSON.stringify(form) !== JSON.stringify(saved)} saving={save.isPending}
          onSave={() => save.mutate()} />
      )}
    </Page>
  );
}
