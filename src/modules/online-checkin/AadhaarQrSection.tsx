import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, CardBody } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import {
  getAadhaarQr, sendAadhaarQr, withdrawAadhaarQr, type AadhaarQrAnswer, type KeptCopy,
} from "@/modules/online-checkin/data/aadhaarQr";
import { H2, LEAD, SECTION, messageFrom, unlockGone, useUnlockGone } from "@/modules/online-checkin/guestKit";
import { ReadQr } from "@/modules/online-checkin/ReadQr";
import { DigiLockerButton } from "@/modules/online-checkin/DigiLockerButton";
import type { ConsentNotice } from "@/modules/online-checkin/data/guestPage";

/* ══════════════════════════════════════════════════════════════════
   VERIFY WITH AADHAAR QR - the guest's page, the identity step
   (the owner's D14-2, D14-6, D14-18)

   Behind the code and the notice's yes, above the typed details. The
   guest scans the QR on their Aadhaar letter, card or e-Aadhaar (or
   chooses a photo of it); the server checks UIDAI's signature. With the
   booking's name the details are kept at once and the desk only sees them
   at the key handover; another name waits for the desk. Only the last 4
   digits of the Aadhaar number are kept.

   The kept copy (D14-18) only on the tick, with the server's own words;
   withdrawn here, with the date and time it was deleted.

   D15-2 (15 December): "Verify your Aadhaar", two choices together - the
   QR scan, and Verify with DigiLocker while DigiLocker is switched on (the
   opening answer's `digilocker`). DigiLocker is the code screen's own flow
   (DigiLockerButton): the stay's yes to the notice goes with it, and the
   guest comes back to this page verified as from the code screen.

   Draws nothing where the server cannot check a QR, DigiLocker is off and
   no copy was kept.
   ══════════════════════════════════════════════════════════════════ */

export function AadhaarQrSection(
  { token, onUnlockGone, digilocker = false, notice }:
  { token: string; onUnlockGone: () => void; digilocker?: boolean; notice?: ConsentNotice },
) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ["guest-behind", token, "aadhaar-qr"],
    queryFn: () => getAadhaarQr(token),
    retry: false,
  });
  const [keep, setKeep] = useState(false);
  const [answer, setAnswer] = useState<AadhaarQrAnswer | null>(null);

  const send = useMutation({
    mutationFn: (qr: string) => sendAadhaarQr(token, qr, keep),
    onSuccess: async (a) => {
      setAnswer(a);
      /* The details section says what was kept; and the kept copy. */
      await qc.invalidateQueries({ queryKey: ["guest-behind", token, "details"] });
      await qc.invalidateQueries({ queryKey: ["guest-behind", token, "aadhaar-qr"] });
    },
  });
  const withdraw = useMutation({
    mutationFn: () => withdrawAadhaarQr(token),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["guest-behind", token, "aadhaar-qr"] }),
  });
  useUnlockGone(state.error ?? send.error ?? withdraw.error, onUnlockGone);
  /* Stable across renders (TanStack's own), so the camera's loop is not restarted. */
  const onText = send.mutate;

  const s = state.data;
  if (state.isPending) return null;
  const qr = !!s?.ready;
  if (!qr && !s?.kept && !digilocker) return null;
  const error = send.error ?? withdraw.error;

  return (
    <section className={SECTION} data-aadhaar-qr>
      <h2 className={H2}>Verify your Aadhaar</h2>
      <p className={cn(LEAD, "mb-3")}>
        {qr && <>Scan the QR on your Aadhaar letter, card or e-Aadhaar, or choose a photo of it. UIDAI&apos;s
        signature on it is checked, and only the last 4 digits of your Aadhaar number are kept.</>}
        {qr && digilocker && " Or verify"}
        {!qr && digilocker && "Verify"}
        {digilocker && " with DigiLocker, signed in with the booking's mobile number."}
        {/* K-8 (D14-30; Aadhaar Act s.8A(3)(c)): the alternatives, said. */}
        {" "}Aadhaar is your choice: you can give a passport, driving licence or voter ID below instead.
      </p>
      <Card><CardBody>
        <div className="flex flex-col gap-3">
          {answer ? (
            <div data-aadhaar-qr-answer>
              <p className="text-base font-medium text-ink-900">
                {answer.verified ? "Verified by Aadhaar QR" : "Checked by UIDAI's signature"}
              </p>
              <p className="text-sm text-grey-600 mt-1">
                {answer.name}, Aadhaar ending {answer.lastFour}.{" "}
                {answer.verified
                  ? "Your ID is done: there is nothing to type below. Show your Aadhaar at the desk when you collect your key."
                  : "The name on it is not the booking's, so the desk will check it against your Aadhaar when you arrive."}
              </p>
            </div>
          ) : qr && s && (
            <>
              <ReadQr onText={onText} disabled={send.isPending} />
              {/* A new copy replaces one kept before. */}
              {s.canKeep && (
                <label className="flex items-start gap-2.5 text-sm text-ink-900 pointer-coarse:min-h-11 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-orange cursor-pointer"
                    checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                  {s.keepWords}
                </label>
              )}
              {send.isPending && <p className="text-sm text-grey-600">Checking…</p>}
            </>
          )}
          {digilocker && !answer && (
            <div className={cn(qr && "mt-2")} data-digilocker-choice>
              <DigiLockerButton token={token} notice={notice} given />
            </div>
          )}
          {s?.kept && <Kept kept={s.kept} busy={withdraw.isPending} onWithdraw={() => withdraw.mutate()} />}
          {error && !unlockGone(error) && <p className="text-sm text-brand-red-700">{messageFrom(error)}</p>}
        </div>
      </CardBody></Card>
    </section>
  );
}

/** The kept copy: since when, and Withdraw; once withdrawn, when it was deleted. */
function Kept({ kept, busy, onWithdraw }: { kept: KeptCopy; busy: boolean; onWithdraw: () => void }) {
  if (!kept.withdrawnAt) {
    return (
      <div className="border-t border-grey-100 pt-3 text-sm text-grey-600" data-aadhaar-kept>
        <p>A copy of your Aadhaar QR is kept, encrypted, since {dateTime(kept.consentedAt)}.</p>
        <Button variant="secondary" className="mt-2.5 w-full" disabled={busy} onClick={onWithdraw}>
          Withdraw my consent and delete the copy
        </Button>
      </div>
    );
  }
  return (
    <div className="border-t border-grey-100 pt-3 text-sm text-grey-600" data-aadhaar-withdrawn>
      <p className="text-ink-900">You withdrew your consent on {dateTime(kept.withdrawnAt)}.</p>
      {kept.deletedAt ? (
        <p className="mt-1">The copy was deleted on {dateTime(kept.deletedAt)}.</p>
      ) : (
        <>
          <p className="mt-1">The copy could not be deleted just now.</p>
          <Button variant="secondary" className="mt-2.5 w-full" disabled={busy} onClick={onWithdraw}>
            Try deleting it again
          </Button>
        </>
      )}
    </div>
  );
}
