import { api } from "@/lib/api";
import { at, withUnlock } from "@/modules/online-checkin/data/guestPage";

/* ══════════════════════════════════════════════════════════════════
   VERIFY WITH AADHAAR QR - the calls (api/src/routes/guestAadhaarQr.ts;
   the owner's D14-2, D14-6, D14-18)

   The page sends the QR's TEXT, as the camera or a photo read it; the
   server checks UIDAI's signature and answers. Nothing here decides
   whether a QR is genuine.
   ══════════════════════════════════════════════════════════════════ */

/** The kept copy (D14-18): since when, and when it was withdrawn and deleted. */
export interface KeptCopy {
  consentedAt: string;
  withdrawnAt: string | null;
  deletedAt: string | null;
}

export interface AadhaarQrState {
  /** UIDAI's key is on the server: false, the section shows nothing to press. */
  ready: boolean;
  /** This hotel can keep an encrypted copy (its ID photo password and store). */
  canKeep: boolean;
  /** The words of the tick, as the server saves them. */
  keepWords: string;
  kept: KeptCopy | null;
}

export interface AadhaarQrAnswer {
  /** The QR's name is the booking's: kept without the desk (D14-6). */
  verified: boolean;
  name: string;
  lastFour: string;
  kept: boolean;
}

export const getAadhaarQr = (token: string) =>
  api<AadhaarQrState>(at(token, "/aadhaar-qr"), withUnlock(token));

export const sendAadhaarQr = (token: string, qr: string, keep: boolean) =>
  api<AadhaarQrAnswer>(at(token, "/aadhaar-qr"), withUnlock(token, {
    method: "POST", body: JSON.stringify({ qr, keep }),
  }));

export const withdrawAadhaarQr = (token: string) =>
  api<{ kept: KeptCopy | null }>(at(token, "/aadhaar-qr/withdraw"), withUnlock(token, {
    method: "POST", body: "{}",
  }));

/** The desk's check (whoever checks in): the details to fill the form. */
export interface AadhaarQrDetails {
  name: string;
  dateOfBirth: string | null;
  gender: "female" | "male" | "transgender" | null;
  addressLine: string | null;
  city: string | null;
  country: string;
  lastFour: string;
  /** 'xxxxxxxx' and the last four: the number as it is kept (D14-1). */
  idNumber: string;
}

export const checkAadhaarQrAtDesk = (code: string, qr: string) =>
  api<AadhaarQrDetails>(`/api/hotels/${encodeURIComponent(code)}/aadhaar-qr`, {
    method: "POST", body: JSON.stringify({ qr }),
  });
