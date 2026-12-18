import { useState } from "react";
import { useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCurrentHotel, useRole } from "@/lib/session";
import { Button, Field, fieldProps, Input } from "@/components/ui";
import { addIdPhotoAtDesk, getDesk } from "@/modules/online-checkin/data/desk";
import { IdPhotoInputs, WhichPhotoId, type ChosenPhotos } from "@/modules/online-checkin/IdPhotoInputs";
import { AADHAAR_NO_PHOTO_DESK } from "../../../api/src/validate.ts";
import { AADHAAR_MASKED } from "@/modules/online-checkin/idPhotoNotice";
import { DESK_ROLES } from "@/modules/online-checkin/nav";
import { shrinkPhoto } from "@/modules/online-checkin/shrinkPhoto";

/* ══════════════════════════════════════════════════════════════════
   THE DESK ADDS THE ID PHOTO AT CHECK-IN (D27-210)

   For a guest who did not send one from their own page, so there is a
   copy for every guest. The clerk photographs the ID in their hand; the
   guest's yes is the clerk's tick, and the server records the clerk's
   name with it. The same rule as online: an Aadhaar only with its first 8
   digits hidden - or, under the hotel's new guest ID rules (D18-2), a
   passport, a driving licence or a voter ID, never an Aadhaar (K-7, D14-30:
   the QR replaces it).

   The photo is shown FROM THIS DEVICE before it goes, and never fetched
   back: once added it is kept for the owner, an administrator and the GM
   (Online check-in, "ID photos kept"), encrypted, not on this server.

   AN ID FOR EACH PERSON STAYING (the owner, 2 December): the clerk names
   whose ID it is - empty is the guest the booking is in the name of - up
   to the booking's adults, which the server holds to.

   A PHOTO OR SCAN IN PLACE OF THE NUMBER (lane V, 2 December): on a PC
   the file picker takes a PDF scan too; once the booker's is added, the
   check-in's number is optional for an Indian guest (the server's rule,
   validate.ts idAtCheckInProblem), so the check-in's answer is asked again.

   Only the desk's roles are shown it. Where the hotel cannot keep ID
   photos (no password on the server) it says so, in the server's words.
   Drawn by the check-in and the stay panel; it draws nothing of its own
   around itself.
   ══════════════════════════════════════════════════════════════════ */

/** Whether this hotel keeps ID photos, and the server's sentence when it
    does not - the check-in's "Photo or scan" asks it. Null until known, and
    for a role the desk's screen is not for. */
export function useIdPhotos(): { on: boolean; off: string | null } | null {
  const code = useParams().code ?? "";
  const desk = DESK_ROLES.includes(useRole());
  const q = useQuery({
    queryKey: ["online-checkin-desk", code],
    queryFn: () => getDesk(code),
    enabled: desk && !!code,
  });
  /* An answer kept on the device from before this release has no `idPhotos`
     (MEMORY 201). */
  return desk ? q.data?.idPhotos ?? null : null;
}

export interface ChosenId extends ChosenPhotos { agreed: boolean; document: string }
export const NO_ID_CHOSEN: ChosenId = { front: null, back: null, agreed: false, document: "" };

/** The photo or scan chosen, the Aadhaar rule and the guest's yes - nothing
    sent. The walk-in sends it once its booking is made, before the check-in. */
export function ChooseIdPhoto(
  { value, onChange, disabled = false }:
  { value: ChosenId; onChange: (next: ChosenId) => void; disabled?: boolean },
) {
  const rules = useCurrentHotel()?.deskRules;
  /* D18-2: "Which ID is this?" and no Aadhaar only under the new guest ID rules. */
  if (rules?.newGuestIdRules !== true) {
    return (
      <>
        <p className="text-sm text-grey-600">{AADHAAR_MASKED}</p>
        <IdPhotoInputs value={value} onChange={(p) => onChange({ ...value, ...p })} camera scan disabled={disabled} />
        <Agreed value={value} onChange={onChange} disabled={disabled} />
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-grey-600">{AADHAAR_NO_PHOTO_DESK}</p>
      <WhichPhotoId value={value.document} off={rules.idTypesOff ?? []} disabled={disabled}
        onChange={(document) => onChange({ ...value, document })} />
      <IdPhotoInputs value={value} onChange={(p) => onChange({ ...value, ...p })} camera scan disabled={disabled} />
      <Agreed value={value} onChange={onChange} disabled={disabled} />
    </>
  );
}

function Agreed(
  { value, onChange, disabled }: { value: ChosenId; onChange: (next: ChosenId) => void; disabled: boolean },
) {
  return (
    <label className="flex items-start gap-2.5 text-sm text-ink-900 pointer-coarse:min-h-11 cursor-pointer">
      <input
        type="checkbox" className="mt-0.5 size-4 accent-brand-orange cursor-pointer" disabled={disabled}
        checked={value.agreed} onChange={(e) => onChange({ ...value, agreed: e.target.checked })}
      />
      The guest agreed to the hotel keeping this photo
    </label>
  );
}

/** Sent as the desk sends one: an image made small, a PDF as it is. */
export async function sendIdPhoto(code: string, stayId: string, chosen: ChosenId, whose = "") {
  const small = (f: File) => (f.type === "application/pdf" ? f : shrinkPhoto(f));
  return addIdPhotoAtDesk(code, stayId, {
    front: await small(chosen.front!),
    back: chosen.back ? await small(chosen.back) : null,
  }, whose, chosen.document);
}

export default function AddIdPhotoAtDesk({ stayId }: { stayId: string }) {
  const code = useParams().code ?? "";
  const qc = useQueryClient();
  const idPhotos = useIdPhotos();
  const newRules = useCurrentHotel()?.deskRules?.newGuestIdRules === true;
  const [chosen, setChosen] = useState<ChosenId>(NO_ID_CHOSEN);
  const [whose, setWhose] = useState("");
  const [round, setRound] = useState(0);
  const add = useMutation({
    mutationFn: () => sendIdPhoto(code, stayId, chosen, whose),
    onSuccess: () => {
      setChosen(NO_ID_CHOSEN); setWhose("");
      /* The booker's may now stand in for the number (lane V). */
      void qc.invalidateQueries({ queryKey: ["express-check-in"] });
    },
  });

  if (!idPhotos) return null;
  const { on, off } = idPhotos;

  return (
    <div className="flex flex-col gap-3" data-add-id-photo>
      <p className="text-base font-medium text-ink-900">A photo or scan of the ID</p>
      {!on ? (
        <p className="text-sm text-grey-600">{off}</p>
      ) : add.isSuccess ? (
        <>
          <p className="text-sm text-grey-600">
            Added. It is kept, encrypted, for the owner, an administrator and the general manager,
            and only they can delete it.
          </p>
          {/* A photo added here is kept at once and REPLACES NOTHING (1 October):
              another is a second kept photo, not a replacement. */}
          <div>
            <Button type="button" variant="ghost" onClick={() => { add.reset(); setRound((n) => n + 1); }}>
              Add another guest's ID
            </Button>
          </div>
        </>
      ) : (
        <>
          <Field label="Whose ID is this?" hint="Leave it empty for the guest the booking is in the name of.">
            {(f) => (
              <Input {...fieldProps(f)} maxLength={80} value={whose} disabled={add.isPending}
                onChange={(e) => setWhose(e.target.value)} />
            )}
          </Field>
          {/* A new key empties the file buttons after a send or a replace. */}
          <ChooseIdPhoto key={round} value={chosen} onChange={setChosen} disabled={add.isPending} />
          <div>
            <Button type="button" variant="secondary" disabled={add.isPending || !chosen.front || !chosen.agreed || (newRules && !chosen.document)}
              onClick={() => add.mutate()}>
              {add.isPending ? "Adding…" : "Add the photo"}
            </Button>
          </div>
          {add.error && <p className="text-sm text-brand-red-700">{(add.error as Error).message}</p>}
        </>
      )}
    </div>
  );
}
