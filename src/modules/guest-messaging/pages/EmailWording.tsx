import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Card, CardBody, Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, Page, PageHeader, ReadFailed,
  SkeletonText, Switch, Textarea, toast,
} from "@/components/ui";
import { SettingsSave } from "@/components/app/SettingsSave";
import { getSession } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useUi } from "@/lib/ui";
import {
  getEmailTemplates, previewEmailTemplate, saveEmailTemplate, standardEmailTemplate, switchEmailWording,
  type EmailTemplates, type Words,
} from "../data/settings";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → MESSAGES → EMAIL WORDING (the owner's D22D-11, 350)

   One switch, off at every hotel until somebody turns it on. Off, the page is
   the switch and nothing else. On: each of the five guest emails, its subject
   and message in plain text with fields picked from a list, a preview on a
   real booking, and the way back to the standard wording. WhatsApp is not
   here: Meta approves those words. The server checks every word again.
   ══════════════════════════════════════════════════════════════════ */

const said = (e: unknown) => (e instanceof Error ? e.message : undefined);

export default function EmailWording() {
  const hotel = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["email-templates", hotel], queryFn: () => getEmailTemplates(hotel), enabled: !!hotel });
  const turn = useMutation({
    mutationFn: (isOn: boolean) => switchEmailWording(hotel, isOn),
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["email-templates", hotel] });
      /* The booking's menu reads the switch from the hotel list. */
      void getSession().then(({ hotels }) => useSession.setState({ hotels }), () => undefined);
    },
    onError: (e) => toast.error("Not saved", said(e)),
  });

  return (
    <Page>
      <PageHeader title="Email wording" description="The words of the emails this hotel's guests get." />
      {q.isError && <ReadFailed error={q.error} what="the email wording" onRetry={() => void q.refetch()} />}
      {q.isPending && <SkeletonText lines={4} />}
      {q.data && (
        <Card className="mb-5">
          <CardBody>
            <Switch checked={q.data.isOn} disabled={turn.isPending} onCheckedChange={(v) => turn.mutate(v)}
              label="Our own email wording"
              description="On: an email you change below goes in your words, and a booking's More options has Send email. Off: every email goes in its standard wording, and the booking has no Send email." />
          </CardBody>
        </Card>
      )}
      {q.data?.isOn && q.data.notConnected && (
        <Card className="mb-5 border-brand-yellow-100 bg-brand-yellow-50">
          <CardBody>
            <p className="text-sm text-ink-900 leading-relaxed">
              <span className="font-medium">Nothing is sent yet</span>{" - "}{q.data.notConnected}
            </p>
          </CardBody>
        </Card>
      )}
      {q.data?.isOn && <Editor key={hotel} hotel={hotel} data={q.data} />}
    </Page>
  );
}

function Editor({ hotel, data }: { hotel: string; data: EmailTemplates }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState(data.templates[0]!.kind);
  /* What was typed and not saved, per email: moving between them loses nothing. */
  const [draft, setDraft] = useState<Record<string, Words>>({});
  const [reference, setReference] = useState("");
  const [asking, setAsking] = useState(false);
  const message = useRef<HTMLTextAreaElement>(null);
  const t = data.templates.find((x) => x.kind === kind)!;
  const words = draft[kind] ?? { subject: t.subject, body: t.body };
  const type = (part: Partial<Words>) => { setDraft((d) => ({ ...d, [kind]: { ...words, ...part } })); preview.reset(); };
  const unsaved = data.templates.filter((x) => {
    const d = draft[x.kind];
    return d && (d.subject !== x.subject || d.body !== x.body);
  });
  const read = () => qc.invalidateQueries({ queryKey: ["email-templates", hotel] });
  const drop = (k: string) => setDraft(({ [k]: _, ...rest }) => rest);

  const save = useMutation({
    mutationFn: async () => {
      for (const x of unsaved) {
        try { await saveEmailTemplate(hotel, x.kind, draft[x.kind]!); } catch (e) {
          setKind(x.kind);
          throw new Error(`${x.label}: ${said(e) ?? "try again."}`);
        }
      }
    },
    onSuccess: async () => { toast.success("Saved"); await read(); setDraft({}); },
    onError: (e) => { toast.error("Not saved", said(e)); void read(); },
  });
  const standard = useMutation({
    mutationFn: () => standardEmailTemplate(hotel, kind),
    onSuccess: async () => {
      setAsking(false); toast.success("Back to the standard wording", t.label);
      await read(); drop(kind); preview.reset();
    },
    onError: (e) => toast.error("Not changed", said(e)),
  });
  const preview = useMutation({ mutationFn: () => previewEmailTemplate(hotel, kind, words, reference) });

  /* Where the cursor is in the message, or at its end. */
  const addField = (field: string) => {
    const box = message.current;
    const at = box?.selectionStart ?? words.body.length;
    const put = `{${field}}`;
    /* Drawn at once, so the cursor lands after the field and typing goes on there. */
    flushSync(() => type({ body: words.body.slice(0, at) + put + words.body.slice(box?.selectionEnd ?? at) }));
    box?.focus();
    box?.setSelectionRange(at + put.length, at + put.length);
  };

  return (
    <>
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardBody className="space-y-4">
            <Field label="Email" hint={t.when}>
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={kind} onChange={(e) => { setKind(e.target.value); preview.reset(); }}>
                  {data.templates.map((x) => (
                    <option key={x.kind} value={x.kind}>{x.label}{x.isOurs ? " (our words)" : ""}</option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label="Subject">
              {(f) => <Input {...fieldProps(f)} maxLength={200} value={words.subject}
                onChange={(e) => type({ subject: e.target.value })} />}
            </Field>
            <Field label="Message" hint="Plain text. Leave a blank line to start a new paragraph.">
              {(f) => <Textarea {...fieldProps(f)} ref={message} rows={13} maxLength={5000} value={words.body}
                onChange={(e) => type({ body: e.target.value })} />}
            </Field>
            <Field label="Add a field to the message" hint="It is filled in from the booking. A field with no value prints a dash.">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value="" onChange={(e) => e.target.value && addField(e.target.value)}>
                  <option value="">Choose a field</option>
                  {data.fields.map((x) => <option key={x} value={x}>{x}</option>)}
                </NativeSelect>
              )}
            </Field>
            {t.isOurs && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button variant="secondary" onClick={() => setAsking(true)}>Back to the standard wording</Button>
                {t.changedBy && <p className="text-xs text-grey-500">Last changed by {t.changedBy}</p>}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-4">
            <div className="flex items-end gap-3">
              <Field label="Preview on booking" className="flex-1 min-w-0" hint="Blank: the newest booking this email is for. Nothing is sent or saved.">
                {(f) => <Input {...fieldProps(f)} placeholder="Booking number" value={reference}
                  onChange={(e) => setReference(e.target.value)} />}
              </Field>
              <Button variant="secondary" className="self-start mt-7" loading={preview.isPending} onClick={() => preview.mutate()}>Preview</Button>
            </div>
            {preview.isError && <p role="alert" className="text-sm text-danger">{said(preview.error)}</p>}
            {preview.data && (
              <div data-email-preview className="rounded-lg border border-grey-200 p-4 space-y-3 break-words">
                <p className="text-sm text-grey-600">Filled in from {preview.data.reference}</p>
                <p className="text-base font-semibold text-ink-900">{preview.data.subject}</p>
                <p className="text-sm text-ink-900 whitespace-pre-wrap leading-relaxed">{preview.data.body}</p>
              </div>
            )}
            <p className="text-sm text-grey-600">
              WhatsApp messages are not here: Meta approves the words of each one, so a hotel cannot change them.
            </p>
          </CardBody>
        </Card>
      </div>

      <SettingsSave dirty={unsaved.length > 0} saving={save.isPending} onSave={() => save.mutate()} />

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent title="Back to the standard wording?" size="sm"
          description={`${t.label}: your subject and message are removed, and the standard ones are used from now on.`}
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="ghost" onClick={() => setAsking(false)}>Keep ours</Button>
              <Button variant="primary" loading={standard.isPending} onClick={() => standard.mutate()}>Use the standard wording</Button>
            </div>
          }>
          <p className="text-sm text-grey-600">The activity log keeps the words you had.</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
