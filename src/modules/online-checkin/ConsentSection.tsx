import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, CardBody } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import {
  getConsent, giveConsent, type ConsentNotice,
} from "@/modules/online-checkin/data/guestPage";
import { H2, SECTION, messageFrom, unlockGone, useUnlockGone } from "@/modules/online-checkin/guestKit";

/* ══════════════════════════════════════════════════════════════════
   THE NOTICE AND THE YES, BEFORE ANY ID (the owner's D7-2, 7 December)

   Behind the code, before the details form and the ID photo: what is
   asked for, why, who sees it, how long it is kept and how to have it
   removed - the door's own words (api/src/routes/guestConsent.ts, sent in
   the opening answer as `notice`) - and an "I agree" tick. The yes is
   recorded on the server with its time and the notice's version; until
   it is given, the ID sections are not drawn (and the door refuses them).
   Once given, the words stay one tap away.

   DigiLocker, before the code, shows the same words (`NoticeWords`).
   ══════════════════════════════════════════════════════════════════ */

/** The notice's points, as the ID photo's notice draws its own. */
export function NoticeWords({ notice }: { notice: ConsentNotice }) {
  return (
    <dl className="rounded-lg bg-grey-100 px-3.5 py-3 text-sm flex flex-col gap-2" data-consent-notice>
      {notice.points.map((p) => (
        <div key={p.label}>
          <dt className="font-medium text-ink-900">{p.label}</dt>
          <dd className="text-grey-600">{p.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The tick, a plain box: the shared one measures itself inside a form. */
export function AgreeBox(
  { notice, agreed, onChange }: { notice: ConsentNotice; agreed: boolean; onChange: (v: boolean) => void },
) {
  return (
    <label className="flex items-start gap-2.5 text-sm text-ink-900 pointer-coarse:min-h-11 cursor-pointer">
      <input type="checkbox" className="mt-0.5 size-4 accent-brand-orange cursor-pointer"
        checked={agreed} onChange={(e) => onChange(e.target.checked)} />
      {notice.agree}
    </label>
  );
}

/** The notice until the stay has agreed; then `children` (the ID sections). */
export function ConsentSection(
  { token, notice, onUnlockGone, children }:
  { token: string; notice: ConsentNotice | undefined; onUnlockGone: () => void; children: ReactNode },
) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ["guest-behind", token, "consent"],
    queryFn: () => getConsent(token),
    retry: false,
    enabled: !!notice,
  });
  const [agreed, setAgreed] = useState(false);
  const agree = useMutation({
    mutationFn: () => giveConsent(token, notice!.version),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["guest-behind", token, "consent"] }); },
  });
  useUnlockGone(state.error ?? agree.error, onUnlockGone);

  /* An older server sends no notice and asks for none. */
  if (!notice) return <>{children}</>;
  if (!state.data) return null;

  if (state.data.given) {
    return (
      <>
        <details className={cn(SECTION, "text-sm text-grey-600")} data-consent-given>
          <summary className="cursor-pointer">You agreed to the notice on {dateTime(state.data.given)}</summary>
          <div className="mt-2"><NoticeWords notice={notice} /></div>
        </details>
        {children}
      </>
    );
  }

  return (
    <section className={SECTION} data-consent>
      <h2 className={cn(H2, "mb-3")}>{notice.heading}</h2>
      <Card><CardBody>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); agree.mutate(); }}>
          <NoticeWords notice={notice} />
          <AgreeBox notice={notice} agreed={agreed} onChange={setAgreed} />
          <Button type="submit" variant="primary" disabled={!agreed || agree.isPending}>
            {agree.isPending ? "One moment…" : "Continue"}
          </Button>
          <p className="text-sm text-grey-600">You can skip this and give your ID at the desk.</p>
          {agree.error && !unlockGone(agree.error) && (
            <p className="text-sm text-brand-red-700">{messageFrom(agree.error)}</p>
          )}
        </form>
      </CardBody></Card>
    </section>
  );
}
