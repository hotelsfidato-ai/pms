import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, ReadFailed, SkeletonText, Textarea, toast,
} from "@/components/ui";
import { getBookingEmails, sendBookingEmail } from "./data/guestMessages";

/* ══════════════════════════════════════════════════════════════════
   SEND EMAIL ON THE BOOKING (D22D-11)

   Pick one of the emails that fit the booking as it stands, read it finished,
   change it for this one send, and send it - to the booking's own email, which
   is shown and never typed here. The server decides what fits and refuses with
   its own sentence; what was sent, and by whom, is on Guest messages. Offered
   only where the hotel has its own email wording on.
   ══════════════════════════════════════════════════════════════════ */

export function SendEmailFlow({ hotelId, stay, open, onOpenChange }: {
  hotelId: string; stay: { id: string; reference: string };
  open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  /* Read afresh each time: the booking and its figures move. */
  const q = useQuery({
    queryKey: ["booking-emails", hotelId, stay.id], queryFn: () => getBookingEmails(hotelId, stay.id),
    gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false,
  });
  const [kind, setKind] = useState("");
  const [changed, setChanged] = useState<{ subject?: string; body?: string }>({});
  const [busy, setBusy] = useState(false);
  const email = q.data?.emails.find((e) => e.kind === kind) ?? q.data?.emails[0];
  const words = email && { subject: changed.subject ?? email.subject, body: changed.body ?? email.body };
  const ready = !!words && q.data?.whyNot === null;

  const send = async () => {
    if (!email || !words) return;
    setBusy(true);
    try {
      const { note } = await sendBookingEmail(hotelId, stay.id, email.kind, words);
      if (note) toast.warning("Sent, but not in these words", note);
      else toast.success("Email sent", `${email.label}, to ${q.data?.email}`);
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["guest-messages", hotelId] });
    } catch (error) {
      toast.error("Email not sent", error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Send email"
        description={q.data?.email ? `${stay.reference}, to ${q.data.email}` : stay.reference}
        footer={
          <div className="flex w-full justify-end">
            <Button variant="primary" size="lg" loading={busy} disabled={!ready || !words.subject.trim() || !words.body.trim()}
              onClick={() => void send()}>
              Send
            </Button>
          </div>
        }
      >
        {q.isError && <ReadFailed error={q.error} what="this booking's emails" onRetry={() => void q.refetch()} />}
        {q.isPending && <SkeletonText lines={6} />}
        {q.data?.whyNot && <p role="alert" className="text-sm text-ink-900">{q.data.whyNot}</p>}
        {ready && email && (
          <div className="space-y-4">
            {q.data!.emails.length > 1 && (
              <Field label="Email">
                {(f) => (
                  <NativeSelect {...fieldProps(f)} value={email.kind}
                    onChange={(e) => { setKind(e.target.value); setChanged({}); }}>
                    {q.data!.emails.map((e) => <option key={e.kind} value={e.kind}>{e.label}</option>)}
                  </NativeSelect>
                )}
              </Field>
            )}
            <Field label="Subject">
              {(f) => <Input {...fieldProps(f)} maxLength={200} value={words.subject}
                onChange={(e) => setChanged((c) => ({ ...c, subject: e.target.value }))} />}
            </Field>
            <Field label="Message" hint={["A change here is for this email only.", email.adds].filter(Boolean).join(" ")}>
              {(f) => <Textarea {...fieldProps(f)} rows={12} maxLength={5000} value={words.body}
                onChange={(e) => setChanged((c) => ({ ...c, body: e.target.value }))} />}
            </Field>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
