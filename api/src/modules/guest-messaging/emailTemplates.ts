/* ══════════════════════════════════════════════════════════════════
   THE FIVE EMAILS A HOTEL MAY WORD ITSELF (D22D-11) - their standard words,
   the fields that may be put in them, and the filling in. Plain text: a blank
   line starts a paragraph; the sending workflow escapes every line.

   The confirmation's and the hold reminder's standard words are the sending
   workflow's own (deploy/n8n/pms-send-crs.json, EMAILS), where they still live
   for a hotel that wrote none; emailTemplates.test.ts holds the reminder's two
   copies together. The other three are written nowhere else.
   ══════════════════════════════════════════════════════════════════ */

export interface Wording { subject: string; body: string }

/** What may be filled in, in the order the list shows them. */
export const FIELDS = [
  "Guest name", "Booking number", "Arrival", "Departure", "Room type",
  "Hotel name", "Hotel phone", "Hotel address", "Total", "Paid", "Balance", "Held until",
] as const;

export type TemplateKind =
  "booking-confirmation" | "booking-cancelled" | "booking-held" | "hold-reminder" | "thank-you";

export const TEMPLATES: Record<TemplateKind, Wording & {
  label: string;
  /** When it goes, for Settings. */
  when: string;
  /** The booking's state this email is for. */
  status: "confirmed" | "cancelled" | "tentative" | "checked_out";
  /** What goes with the words, said where they are sent. */
  adds?: string;
}> = {
  "booking-confirmation": {
    label: "Booking confirmation", status: "confirmed",
    when: "By itself when a booking is confirmed, with the voucher attached, as today. The standard email sets the "
      + "whole booking out; once you save your own words, they go in its place.",
    adds: "The voucher goes attached, and the online check-in link at the end where online check-in is on.",
    subject: "Your booking at {Hotel name} is confirmed ({Booking number})",
    body: "Hello {Guest name},\n\nYour stay at {Hotel name} is confirmed.\n\nBooking: {Booking number}\n"
      + "Check-in: {Arrival}\nCheck-out: {Departure}\nRoom: {Room type}\n\nYour reservation voucher is attached.",
  },
  "booking-cancelled": {
    label: "Booking cancelled", status: "cancelled",
    when: "Only when somebody sends it from a cancelled booking.",
    subject: "Your booking at {Hotel name} is cancelled ({Booking number})",
    body: "Hello {Guest name},\n\nYour booking at {Hotel name} for {Arrival} to {Departure} is cancelled.\n\n"
      + "Booking: {Booking number}\n\nFor any question, call the hotel on {Hotel phone}.",
  },
  "booking-held": {
    label: "Booking on hold", status: "tentative",
    when: "Only when somebody sends it from a Waiting booking.",
    subject: "We are holding your booking at {Hotel name} ({Booking number})",
    body: "Hello {Guest name},\n\n{Hotel name} is holding your booking for {Arrival} to {Departure}. "
      + "It is not confirmed yet.\n\nBooking: {Booking number}\nRoom: {Room type}\n\n"
      + "To confirm it, call the hotel on {Hotel phone}.",
  },
  "hold-reminder": {
    label: "Hold reminder", status: "tentative",
    when: "By itself before a Waiting booking's release, where Remind the guest is on in Front desk rules, as today.",
    subject: "Your booking at {Hotel name} is held until {Held until} ({Booking number})",
    body: "Hello {Guest name},\n\n{Hotel name} is holding your booking for {Arrival} to {Departure} until {Held until}.\n\n"
      + "To keep it, please confirm with the hotel before then. After that time the hold may be released.\n\n"
      + "Booking: {Booking number}",
  },
  "thank-you": {
    label: "Thank you after check-out", status: "checked_out",
    when: "Only when somebody sends it from a checked-out booking.",
    subject: "Thank you for staying at {Hotel name}",
    body: "Hello {Guest name},\n\nThank you for staying at {Hotel name}, {Arrival} to {Departure}.\n\n"
      + "We hope to welcome you again.",
  },
};

const FIELD = /\{([^{}\n]*)\}/g;
const known = (name: string) => FIELDS.find((f) => f.toLowerCase() === name.trim().toLowerCase());

/** The names between braces that are no field, each once. */
export const fieldsNotKnown = (text: string): string[] =>
  [...new Set([...text.matchAll(FIELD)].map((m) => m[1]!.trim()).filter((n) => !known(n)))];

/** One pass, so a guest whose name is "{Total}" stays just that. A field with
    no value prints a dash. A value is one line, whatever was typed in it. */
export const fill = (text: string, values: Record<string, string | null>): string =>
  text.replace(FIELD, (whole, name: string) => {
    const field = known(name);
    return field ? (values[field] ?? "").replace(/\s+/g, " ").trim() || "-" : whole;
  });

/** The guest's online check-in page after the words, where the message has one. */
export const withLink = (body: string, link: string | undefined): string =>
  link ? `${body}\n\nCheck in online: ${link}` : body;
