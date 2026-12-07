import { useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRole } from "@/lib/session";
import { dateTime } from "@/lib/format";
import { Button } from "@/components/ui";
import { getStayGuestPage, resetGuestPhones } from "@/modules/online-checkin/data/desk";
import { DESK_ROLES } from "@/modules/online-checkin/nav";

/* ══════════════════════════════════════════════════════════════════
   THE GUEST'S PAGE, ON THE STAY (the owner's D7-2 and D7-3, 7 December)

   Drawn by the stay panel under the ID photo: whether the guest agreed to
   the notice before giving their ID ("Consent given <time>"), and on how
   many of its two phones their page is open. "Reset phones" signs both out
   at once - a lost phone, a phone handed to someone else, or a third phone
   the page refused - and the next phone to answer the code is let in.

   Only the desk's roles are shown it (the server's DESK_ROLES, as online
   check-in); for anybody else it draws nothing and asks nothing.
   ══════════════════════════════════════════════════════════════════ */
const WAY: Readonly<Record<string, string>> = {
  code: "a code by email", google: "Google", room: "the room's card", digilocker: "DigiLocker",
};

export default function GuestPhonesAtDesk({ stayId }: { stayId: string }) {
  const code = useParams().code ?? "";
  const desk = DESK_ROLES.includes(useRole());
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["stay-guest-page", code, stayId],
    queryFn: () => getStayGuestPage(code, stayId),
    enabled: desk && !!code,
  });
  const reset = useMutation({
    mutationFn: () => resetGuestPhones(code, stayId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stay-guest-page", code, stayId] }),
  });

  if (!desk || !q.data) return null;
  const { consent, phones } = q.data;

  return (
    <div className="flex flex-col gap-1.5" data-guest-phones>
      <p className="text-base font-medium text-ink-900">The guest's page</p>
      <p className="text-sm text-grey-600">
        {consent
          ? `Consent given ${dateTime(consent.at)}, by ${WAY[consent.way] ?? consent.way}.`
          : "No consent given yet."}
      </p>
      <p className="text-sm text-grey-600">
        {phones === 0 ? "Not open on any phone." : `Open on ${phones} of 2 phones.`}
      </p>
      {phones > 0 && (
        <div className="mt-1.5">
          <Button type="button" variant="secondary" disabled={reset.isPending} onClick={() => reset.mutate()}>
            {reset.isPending ? "Resetting…" : "Reset phones"}
          </Button>
        </div>
      )}
      {reset.isSuccess && phones === 0 && (
        <p className="text-sm text-grey-600">Both phones are signed out. The next phone needs the code.</p>
      )}
      {reset.error && <p className="text-sm text-brand-red-700">{(reset.error as Error).message}</p>}
    </div>
  );
}
