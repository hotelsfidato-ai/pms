import { useState } from "react";
import { useParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui";
import { dateShort, dateTime } from "@/lib/format";
import { checkAadhaarQrAtDesk, type AadhaarQrDetails } from "@/modules/online-checkin/data/aadhaarQr";
import type { WaitingDetails } from "@/modules/online-checkin/data/desk";
import { ReadQr } from "@/modules/online-checkin/ReadQr";

/* ══════════════════════════════════════════════════════════════════
   THE AADHAAR QR AT THE DESK (the owner's D14-2, D14-6, D14-18)

   · `QrLines` - on Online check-in's card: verified by the QR and when, or
     by DigiLocker (D14-24),
     the QR's name where it is not the booking's, the kept copy or its
     withdrawal. The QR's photo is JPEG 2000, which no browser draws, so it
     is not shown: the clerk looks at the guest's Aadhaar at the handover.
   · `VerifyAadhaarQrAtDesk` - the check-in's ID step (guests' GuestIdFields
     draws it through the front door): scan the guest's QR, the server
     checks UIDAI's signature, and the details fill the form. The Aadhaar
     number comes back as its last four only (D14-1).
   ══════════════════════════════════════════════════════════════════ */

export function QrLines({ d }: { d: WaitingDetails }) {
  if (!d.fromAadhaarQr && !d.kept && !d.verified) return null;
  return (
    <div className="text-sm text-grey-600 mt-0.5" data-aadhaar-qr-desk>
      {d.fromAadhaarQr && d.verifiedAt && (
        <p className="text-ink-900">
          {d.verified ? "Verified by Aadhaar QR" : "Aadhaar QR checked by UIDAI's signature"} {dateTime(d.verifiedAt)}
        </p>
      )}
      {/* D14-24: DigiLocker's name was the booking's. */}
      {d.fromDigilocker && d.verified && <p className="text-ink-900">Verified by DigiLocker</p>}
      {d.fromAadhaarQr && !d.verified && d.idName && (
        <p>The name on the QR: {d.idName}. Check it against the guest before confirming.</p>
      )}
      {d.verified && (
        <p>
          {d.fromDigilocker
            ? "Kept without the desk. Look at the guest's Aadhaar when you hand over the key."
            : <>Kept without the desk. The QR&apos;s photo cannot be shown here: look at the guest&apos;s
                Aadhaar when you hand over the key.</>}
        </p>
      )}
      {d.kept && (
        <p data-aadhaar-kept-desk>
          {d.kept.withdrawnAt
            ? `The guest withdrew consent to keep a copy ${dateTime(d.kept.withdrawnAt)}; `
              + (d.kept.deletedAt ? `the copy was deleted ${dateTime(d.kept.deletedAt)}.` : "the copy is not yet deleted.")
            : `A copy of the QR is kept with the guest's consent, given ${dateTime(d.kept.consentedAt)}.`}
        </p>
      )}
    </div>
  );
}

export function VerifyAadhaarQrAtDesk({ onRead }: { onRead: (details: AadhaarQrDetails) => void }) {
  const code = useParams().code ?? "";
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<AadhaarQrDetails | null>(null);
  const check = useMutation({
    mutationFn: (qr: string) => checkAadhaarQrAtDesk(code, qr),
    onSuccess: (d) => { setRead(d); setOpen(false); onRead(d); },
  });

  return (
    <div className="flex flex-col gap-2" data-aadhaar-qr-at-desk>
      {open ? (
        <>
          <ReadQr onText={check.mutate} disabled={check.isPending} />
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </>
      ) : (
        <Button type="button" variant="secondary" className="self-start" onClick={() => { setRead(null); setOpen(true); }}>
          Verify with Aadhaar QR
        </Button>
      )}
      {check.isPending && <p className="text-sm text-grey-600">Checking…</p>}
      {read && (
        <p className="text-sm text-grey-600" data-aadhaar-qr-read>
          <span className="text-ink-900 font-medium">Verified by Aadhaar QR: {read.name}</span>
          {read.dateOfBirth ? `, born ${dateShort(read.dateOfBirth)}` : ""}, Aadhaar
          ending {read.lastFour}. Check the name against the booking. The QR&apos;s photo cannot be
          shown here: look at the guest&apos;s Aadhaar.
        </p>
      )}
      {check.error && <p className="text-sm text-brand-red-700">{(check.error as Error).message}</p>}
    </div>
  );
}
