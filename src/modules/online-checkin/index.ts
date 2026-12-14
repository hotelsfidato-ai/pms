/* Online check-in — BUILT 21 September: the guest's page (`/g/:token`,
   mounted outside the sign-in gate) and the desk's screen under Front desk.
   What it does, and what it still waits on, is in MODULE.md beside this file.

   Guest messages draws the guest's messages to the front desk (D23-14) with
   this, inside its own screen. */
export { default as MessagesToTheDesk } from "./MessagesToTheDesk";

/* The check-in's ID step draws this: a line to the desk's screen when the
   booking has details waiting from the guest's own page (the owner, 25
   September). */
export { default as WaitingDetailsLink } from "./WaitingDetailsLink";

/* The desk adds a guest's ID photo at check-in (D27-210), for a guest who
   sent none online: front desk's check-in and the stay panel draw this.
   `<AddIdPhotoAtDesk stayId={reservationId} />`, inside a `/h/:code/...`
   screen. It shows itself only to the desk's roles. */
export { default as AddIdPhotoAtDesk } from "./AddIdPhotoAtDesk";
/* The stay panel draws this under it (D7-2, D7-3): the guest's consent, on how
   many of two phones their page is open, and Reset phones. Desk roles only. */
export { default as GuestPhonesAtDesk } from "./GuestPhonesAtDesk";
/* Lane V (2 December): the check-in's "Photo or scan" - whether the hotel
   keeps them, and the walk-in's chooser, sent once its booking is made. */
export {
  useIdPhotos, ChooseIdPhoto, NO_ID_CHOSEN, sendIdPhoto, type ChosenId,
} from "./AddIdPhotoAtDesk";

/* A phone's photo redrawn small before it is sent; Settings' hotel photos use it too (D27-243). */
export { shrinkPhoto } from "./shrinkPhoto";

/* A plain Google Maps link to a hotel's map point; Settings' Profile uses it too (D27-257). */
export { mapLink } from "./AboutTheHotel";

/* D14-2: the check-in's ID step scans the guest's Aadhaar Secure QR; the
   server checks UIDAI's signature and the details fill the form (guests'
   GuestIdFields draws it). The number comes back as its last four only. */
export { VerifyAadhaarQrAtDesk } from "./AadhaarQrAtDesk";
export type { AadhaarQrDetails } from "./data/aadhaarQr";
