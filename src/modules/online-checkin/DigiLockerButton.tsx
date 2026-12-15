import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui";
import { DIGILOCKER_TOKEN, startDigilocker } from "@/modules/online-checkin/data/guestWays";
import type { ConsentNotice } from "@/modules/online-checkin/data/guestPage";
import { AgreeBox, NoticeWords } from "@/modules/online-checkin/ConsentSection";
import { messageFrom } from "@/modules/online-checkin/guestKit";

/* ══════════════════════════════════════════════════════════════════
   CONTINUE WITH DIGILOCKER (D27-235 2.5) - placed beside "Continue with
   Google" on the code screen of pages/GuestPage.tsx (the master adds the
   one line at merge: <DigiLockerButton token={token} />)

   Drawn only where the door's opening answer says `digilocker` (its three
   settings set, and the link reaches a stay) - no request of its own, so
   nothing is asked before the code (D27-210). On the press: this link's token is kept in
   this tab's sessionStorage - never in an address, never on the server -
   and the guest goes to DigiLocker's own sign-in; DigiLocker sends them back
   to /g-digilocker (pages/DigiLockerReturn.tsx).

   DigiLocker hands over an ID, so the notice and the tick come first
   (D7-2): the door sends nobody there without the yes, and records it once
   they are back and let in (migration 302).

   D15-2: also one of the two choices in "Verify your Aadhaar"
   (AadhaarQrSection), behind the code. There the stay has already agreed
   to this notice (`given`), so the words and the tick are not asked again;
   the same version goes with the press and the same return brings the
   guest back to their page, verified as from the code screen.

   `go` is the browser's own navigation; tests pass their own.
   ══════════════════════════════════════════════════════════════════ */
export function DigiLockerButton(
  { token, notice, given = false, go = (url: string) => window.location.assign(url) }:
  { token: string; notice?: ConsentNotice; given?: boolean; go?: (url: string) => void },
) {
  const [ticked, setAgreed] = useState(false);
  const agreed = given || ticked;
  const start = useMutation({
    mutationFn: () => {
      try { sessionStorage.setItem(DIGILOCKER_TOKEN, token); } catch { /* a private tab: it cannot come back */ }
      return startDigilocker(token, notice?.version ?? "");
    },
    onSuccess: ({ url }) => go(url),
  });

  return (
    <div className="flex flex-col gap-2">
      {notice && !given && <NoticeWords notice={notice} />}
      {notice && !given && <AgreeBox notice={notice} agreed={ticked} onChange={setAgreed} />}
      <Button type="button" variant="secondary" className="w-full" disabled={start.isPending || !agreed}
              onClick={() => start.mutate()}>
        {start.isPending ? "Opening DigiLocker…" : given ? "Verify with DigiLocker" : "Continue with DigiLocker"}
      </Button>
      {start.error && <p className="text-sm text-brand-red-700">{messageFrom(start.error)}</p>}
    </div>
  );
}
