import { useState, type ReactNode } from "react";
import { Field, Input, NativeSelect, Segmented, Switch, Term, fieldProps } from "@/components/ui";
import { useCurrentHotel } from "@/lib/session";
import {
  ForeignGuestFields, formIIIMissing, idExpired, idProblem, particularsPayload,
  ID_TYPES, NO_PARTICULARS, type Particulars,
} from "./ForeignGuestFields";
import { AADHAAR_NO_PHOTO_DESK, idAtCheckInProblem } from "../../../../api/src/validate.ts";
import { VerifyAadhaarQrAtDesk } from "@/modules/online-checkin";

/* ══════════════════════════════════════════════════════════════════
   THE GUEST'S ID, ASKED ONCE (D27-158, D27-163)

   The nationality, the document, or a reason for skipping it, and Form
   III's boxes for a foreign guest - with round D's checks (an Aadhaar's
   check digit, impossible dates, an expired passport or visa warned of).
   The check-in and the walk-in each held their own copy of these boxes;
   the one page and the one-page check-in now share this one, so they
   cannot ask different questions. The server refuses independently
   (api/src/modules/guests/formIII.ts, front desk's check-in).
   ══════════════════════════════════════════════════════════════════ */

export interface GuestId {
  nationality: string;
  idType: string;
  idNumber: string;
  idSkipReason: string;
  particulars: Particulars;
  /** An expired passport or visa, and the desk said "check in anyway" (GU-2). */
  expiredOk: boolean;
  /** How the desk records it (lane V, 2 December): a photo or scan of the
      ID, or its typed number. Unset: a photo where the hotel keeps them. */
  way?: "photo" | "number";
}

/** THE PHOTO OR SCAN WAY (lane V, the owner, 2 December: "the option to
    upload each photo or scan - not take the number"), given by the flow
    that has somewhere to send it. */
export interface IdPhotoWay {
  /** The hotel can keep ID photos; `off` is the server's sentence why not. */
  on: boolean;
  off: string | null;
  /** The booker's photo or scan is kept on the stay (the walk-in: chosen,
      with the guest's yes, and sent before its check-in). */
  kept: boolean;
  /** The boxes that take it: the desk's, or the walk-in's. */
  boxes: ReactNode;
}

/** The way shown: as chosen, else a photo where the hotel keeps them. */
export const idWayOf = (id: GuestId, photo?: { on: boolean } | null): "photo" | "number" =>
  id.way ?? (photo?.on ? "photo" : "number");

export const noGuestId = (nationality = "IN"): GuestId => ({
  nationality, idType: "", idNumber: "", idSkipReason: "",
  particulars: NO_PARTICULARS, expiredOk: false,
});

/** The desk's empty ID started on the hotel's defaults (the owner's D27-243
    3.6): its nationality, and its ID type for a guest of that nationality -
    never an Aadhaar for a guest from abroad. */
export const deskGuestId = (
  rules?: { defaultNationality: string; defaultIdType: string | null } | null,
  nationality?: string | null,
): GuestId => {
  const home = rules?.defaultNationality ?? "IN";
  const n = nationality ?? home;
  return { ...noGuestId(n), idType: n === home ? rules?.defaultIdType ?? "" : "" };
};

/** What the boxes say, and the one reason a check-in cannot go yet
    (null when it can). `today` is the hotel's business date. `photo`: the
    hotel keeps ID photos, and the booker's is kept - the server's own rule
    (validate.ts, idAtCheckInProblem) decides with it. `newRules`: the
    hotel's new guest ID rules (D18-2) - no Aadhaar by photo. */
export function guestIdState(
  id: GuestId, today: string, photo?: { on: boolean; kept: boolean } | null, newRules = false,
) {
  const captured = Boolean(id.idType && id.idNumber.trim());
  const foreign = (id.nationality.trim().toUpperCase() || "IN") !== "IN";
  const wrong = idProblem(id.particulars, id.idType, id.idNumber, id.nationality, today);
  const formIII = foreign ? formIIIMissing(id.particulars, id.nationality, captured) : [];
  const expired = foreign ? idExpired(id.particulars, today) : [];
  /* The number is optional for an Indian guest whose own ID is kept. */
  const byPhoto = !captured && !foreign && Boolean(photo?.kept && id.idType);
  const blocked =
    idAtCheckInProblem({
      idType: id.idType, idNumber: id.idNumber, skipReason: id.idSkipReason,
      nationality: id.nationality, photoKept: Boolean(photo?.kept), photoOffered: Boolean(photo?.on), newRules,
    })
      ?? wrong
        ?? (formIII.length > 0 ? `Form III still needs: ${formIII.join(", ")}.` : null)
        ?? (expired.length > 0 && !id.expiredOk
          ? "The document has expired: say whether to check in anyway." : null);
  return { captured, foreign, wrong, formIII, expired, blocked, byPhoto };
}

/** The check-in call's three fields, as the check-in has always sent them:
    the nationality always (a foreign guest with the ID skipped still
    reaches the register), the document only when it was captured - or,
    by a photo or scan kept (`photoKept`), its type alone. */
export function guestIdPayload(id: GuestId, photoKept = false) {
  const { captured, foreign, byPhoto } = guestIdState(id, "", { on: photoKept, kept: photoKept });
  const p = particularsPayload(id.particulars);
  return {
    identity: {
      nationality: id.nationality,
      ...(captured ? { idType: id.idType, idNumber: id.idNumber.trim(), ...p.identity }
        : byPhoto ? { idType: id.idType } : {}),
    },
    ...(foreign ? { visit: p.visit } : {}),
    idSkipReason: id.idSkipReason,
  };
}

export function GuestIdFields({ value, onChange, today, withDocument = true, companion = false, photo }: {
  value: GuestId;
  onChange: (next: GuestId) => void;
  today: string;
  /** False for a booking that does not arrive today: its document is taken
      at check-in, so only the nationality is asked (and kept). */
  withDocument?: boolean;
  /** Another adult in the room (D27-382): nothing here holds up the check-in,
      so no reason for a missing ID is asked and an expired one is only said. */
  companion?: boolean;
  /** Offered with somewhere to send it (lane V): "Photo or scan" or "Type
      the number", for an Indian guest; a foreign guest's numbers are typed
      and their scan is kept as well. */
  photo?: IdPhotoWay;
}) {
  const rules = useCurrentHotel()?.deskRules;
  const idsOff = rules?.idTypesOff ?? [];
  /* D18-2: the Aadhaar QR and "no Aadhaar by photo" only under the hotel's new guest ID rules. */
  const newRules = rules?.newGuestIdRules === true;

  const set = (patch: Partial<GuestId>) => onChange({ ...value, ...patch });
  const s = guestIdState(value, today, photo, newRules);
  const way = idWayOf(value, photo);
  /* The photo way hides the number box; with the hotel keeping no photos
     it says why, and the number is asked as before. */
  const byNumber = !photo || s.foreign || way === "number" || !photo.on;
  const byPhoto = !byNumber;
  /* A WRONG DOCUMENT IS SAID ONCE A BOX IS LEFT (PAT-22), not at the first
     digit of twelve; the greyed button's own line says it meanwhile. */
  const [left, setLeft] = useState(false);

  return (
    <div className="space-y-4" onBlurCapture={() => setLeft(true)}>
      <Field label="Nationality"
        hint={<>Two letters, IN for India. Anything else puts the stay on the <Term name="formC">Form III</Term> register.</>}>
        {(f) => (
          <Input {...fieldProps(f)} value={value.nationality} maxLength={2} placeholder="IN"
            onChange={(e) => set({ nationality: e.target.value.toUpperCase() })}
            className="w-24 uppercase" />
        )}
      </Field>

      {!withDocument ? (
        s.foreign && (
          <p className="text-sm text-warning-dark">
            A foreign guest: their <Term name="formC">Form III</Term> is due at check-in.
          </p>
        )
      ) : (
        <>
          {photo && !s.foreign && (
            <div className="space-y-1.5" data-id-way>
              <Segmented value={way}
                onChange={(w) => set(w === "photo" ? { way: w, idNumber: "" } : { way: w })}
                options={[{ value: "photo", label: "Photo or scan" }, { value: "number", label: "Type the number" }]} />
              {way === "photo" && !photo.on && (
                <p className="text-sm text-grey-600" data-id-photo-off>
                  {photo.off ?? "ID photos are off for this hotel."} Type the number instead.
                </p>
              )}
            </div>
          )}
          {/* D14-2: an Indian guest's Aadhaar Secure QR, checked by the
              server against UIDAI's key, fills the document and the person's
              details; the number as its last four only (D14-1). */}
          {newRules && !s.foreign && !idsOff.includes("aadhaar") && (
            <VerifyAadhaarQrAtDesk onRead={(d) => set({
              idType: "aadhaar", idNumber: d.idNumber, way: "number",
              particulars: {
                ...value.particulars,
                ...Object.fromEntries(Object.entries({
                  gender: d.gender, dateOfBirth: d.dateOfBirth, addressLine: d.addressLine,
                  city: d.city, country: d.country,
                }).filter(([, v]) => v)) as Record<string, string>,
              },
            })} />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Document">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={value.idType}
                  onChange={(e) => set({ idType: e.target.value })}>
                  <option value="">Not recorded</option>
                  {/* The IDs this hotel does not take are left out (192, D27-260);
                      one already chosen stays, so nothing is silently changed. */}
                  {/* K-7 (D14-30): never an Aadhaar by photo or scan - the QR, or its number. */}
                  {ID_TYPES.filter(([v]) => v === value.idType || (!idsOff.includes(v) && !(newRules && byPhoto && v === "aadhaar")))
                    .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              )}
            </Field>
            {byNumber && (
              <Field label="Number" required={Boolean(value.idType)}>
                {(f) => (
                  <Input {...fieldProps(f)} value={value.idNumber} disabled={!value.idType}
                    placeholder={value.idType === "passport" ? "P1234567" : "Document number"}
                    onChange={(e) => set({ idNumber: e.target.value })} />
                )}
              </Field>
            )}
          </div>
          {newRules && byPhoto && value.idType === "aadhaar" && (
            <p className="text-sm text-grey-600" data-id-aadhaar-no-photo>{AADHAAR_NO_PHOTO_DESK}</p>
          )}
          {/* The photo or scan: the way itself, or a foreign guest's extra. */}
          {photo && photo.on && (!byNumber || s.foreign) && photo.boxes}
          {!s.captured && !s.byPhoto && !companion && (
            <Field label="Reason for skipping" required>
              {(f) => (
                <Input {...fieldProps(f)} value={value.idSkipReason}
                  placeholder="Scanner offline - to be captured at breakfast"
                  onChange={(e) => set({ idSkipReason: e.target.value })} />
              )}
            </Field>
          )}
          {/* Only for a foreign national: asking an Indian guest for a visa
              number teaches people to leave fields blank. */}
          {s.foreign && (
            <ForeignGuestFields value={value.particulars}
              onChange={(particulars) => set({ particulars })}
              nationality={value.nationality} idCaptured={s.captured} nothingRequired={companion} />
          )}
          {s.formIII.length > 0 && (
            <p className="text-sm text-grey-600" data-form-iii-needs>
              Form III still needs: {s.formIII.join(", ")}.
            </p>
          )}
          {s.wrong && left && <p className="text-sm text-brand-red-700" data-id-wrong>{s.wrong}</p>}
          {s.expired.length > 0 && (companion ? (
            <p className="text-sm text-warning-dark">{s.expired.join(" ")} It is recorded as typed.</p>
          ) : (
            <Switch checked={value.expiredOk} onCheckedChange={(expiredOk) => set({ expiredOk })}
              label="Check in anyway"
              description={`${s.expired.join(" ")} It is recorded as typed.`} />
          ))}
        </>
      )}
    </div>
  );
}
