/* The front door of Guest messages. New booking's Booked card (Phase 1)
   reads what was sent about a booking - the voucher, when and by whom -
   the same way this service's own screen does. */
export { getGuestMessages, type GuestMessages, type SentMessage } from "./data/guestMessages";
/* Send check-in link (D27-105): the button, for the booking's own screens
   to place - the lane that owns each screen adds the one line. */
export { SendCheckInLink } from "./SendCheckInLink";
export { SendInvoice, WhyInvoiceNotSent } from "./SendInvoice";
/* Send email on the booking (D22D-11): the dialog the booking's menu opens. */
export { SendEmailFlow } from "./SendEmailFlow";
/* Record only (288): the desk's "Send anyway?", for Send voucher on the Booked card. */
export { asksFirst, SendAnyway, RECORD_ONLY_ASK } from "./SendAnyway";
/* Settings → Modules draws Online check-in's switch with the modules' (the
   owner, 2 December); it saves through this service's own route. */
export { getMessageSwitches, setMessageSwitch } from "./data/settings";
