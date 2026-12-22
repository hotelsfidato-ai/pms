import type { Mount } from "../../mount.ts";
import { folios } from "./folios.ts";
import { postings } from "./postings.ts";
import { cashier } from "./cashier.ts";
import { billing } from "./billing.ts";
import { invoices } from "./invoices.ts";
import { tax } from "./tax.ts";
import { deposits } from "./deposits.ts";
import { companyPayments } from "./companyPayments.ts";
import { btc } from "./btc.ts";
import { money } from "./money.ts";
import { refunds } from "./refunds.ts";
import { receipts } from "./receipts.ts";
import { deskDiscount } from "./deskDiscount.ts";
import { openingBills } from "./openingBills.ts";
import { cardMachines } from "./cardMachines.ts";

/* The front door of the finance service on the server — the only file
   the core or another service may import (src/test/boundaries.test.ts).
   Its routers, and where each is mounted (see ../../mount.ts). */
export const mounts: readonly Mount[] = [
  ["/api/hotels", folios],
  ["/api/hotels", postings],
  ["/api/hotels", cashier],
  ["/api/hotels", billing],
  ["/api/hotels", invoices],
  ["/api/hotels", tax],
  /* D27-190: the float kept at each close, and the cash deposits log. */
  ["/api/hotels", deposits],
  /* D27-239: a company pays what it owes on the City ledger. */
  ["/api/hotels", companyPayments],
  /* BT-1, BT-2 (10 Dec): bills sent to a company, settled bill by bill. */
  ["/api/hotels", btc],
  ["/api/hotels", money],
  /* D27-315 B: money given back on a guest's own bill. */
  ["/api/hotels", refunds],
  /* Release 42, lane FIN: the advance receipt, the desk's discount at
     check-out, and companies' opening bills (migrations 315, 316). */
  ["/api/hotels", receipts],
  ["/api/hotels", deskDiscount],
  ["/api/hotels", openingBills],
  /* Release 44, lane FIN2: card machines and the card reconciliation (330). */
  ["/api/hotels", cardMachines],
];
/* 330: a card payment's machine, checked the same way at the restaurant's settle. */
export { cardMachineFor } from "./cardMachines.ts";
/* The GM decides a discount the desk asked for (routes/approvals.ts). */
export { performBillDiscount, rejectBillDiscount } from "./deskDiscount.ts";

/* ⚠ THE DOOR A CHARGE REACHES A ROOM BILL THROUGH — opened 18 September
   for the laundry and the spa, which both owe D18-7: a charge goes
   "straight onto the room bill as its own charge line", not through the
   restaurant till and not by writing `folio_postings`.

   Both chats asked for this rather than writing the table, which is the
   agreement working. There is still exactly ONE insert for a charge, and
   the checks in front of it — a cancelled booking, a closed folio, a
   charge with no words, a charge of nothing — run for a service exactly
   as they run for the desk.

   It answers `{ok:false, reason}` and never throws for a refusal,
   because a refusal returned inside `withSession` is a COMMIT
   (MEMORY 243). `taxKind` is "room" unless the service has its own rule;
   the spa does (D18-21) and laundry does not. */
export { postCharge } from "./postings.ts";
/* D25-40: the cash limit and the PAN, for the till's settle as for the desk. */
export { overCashLimit, panFor, PAN_NEEDED } from "./cashLimit.ts";
/* D27-324, D27-327: a paid restaurant bill voided gives its cash back under
   the refunds' cash ceiling (D27-315 B) until the CA answers - the till uses
   finance's, not a second copy. */
export { CASH_REFUND_CEILING } from "./refunds.ts";
/* D27-370, the petty cash book: a paid-out's five categories and its photo's
   door, for the restaurant's tin as for the desk's drawer - one copy. The
   till wraps the two handlers in its own route (MEMORY 436). */
export { EXPENSE_CATEGORIES, categoryProblem, putExpensePhoto, serveExpensePhoto } from "./expenses.ts";
/* Money in says who gave it, and the hotel's switch asking for the bill's
   photo with every expense (the owner, 3 December; 290). */
export {
  MONEY_IN_SOURCES, sourceProblem, movementInput, photoMissing, photoRequired, storePhoto,
} from "./expenses.ts";
/* The owner, 4 December: the Night audit's Cash section, every front-desk
   drawer of the day closing - read by the night audit, written only here. */
export { drawersOfDay, drawerShiftAlerts, SHIFT_ENDED, type DayDrawer } from "./cashier.ts";
/* D27-195: a room rate that includes GST, split for the booking (reservations). */
export { roomRateBeforeGst } from "./tax.ts";
export type { ChargeToPost } from "./postings.ts";

/* PER BILL (28 September; the master's yes for round E): a payment on one
   folio, a tax invoice for one folio, and one folio's figures. The desk's
   routes call the same three, so a banquet function's bill - a folio with
   no stay - goes through the same checks and the same insert. Each answers
   a refusal as {ok:false, reason} (MEMORY 243). */
export { takeFolioPayment, postFolioCharge, reverseFolioCharge, editFolioCharge } from "./postings.ts";
/* D27-397: what the GM does when the front desk asked - the rate of a guest
   in house, and how a payment was taken (front-desk/afterCheckIn.ts). */
export { changeStayRate, changePaymentMethod } from "./postings.ts";
export type { PaymentToTake, Payer } from "./postings.ts";
export { issueFolioInvoice, invoiceFacts } from "./invoices.ts";
/* Each bill of a stay and who its invoice is addressed to: the night audit's
   check-out issues them as the desk's does (D22D-8). */
export { stayBills } from "./invoices.ts";
/* A line's HSN/SAC as its invoice was issued, opened for the GSTR-1 file
   (reports, D27-383 item 4): one rule, never a copy. */
export { sacOf } from "./invoices.ts";
/* The stay as the documents print it (D27-344): the registration card too. */
export { stayFacts } from "./invoices.ts";
export type { InvoiceRecipient, InvoiceFacts } from "./invoices.ts";
export { folioBalance } from "./folios.ts";
/* D27-242 (Q4): what companies paid, for the accountant's day book. */
export { companyReceipts, COMPANY_PAYMENT_METHODS, type CompanyReceipt } from "./companyPayments.ts";
/* D27-382: the ledger a way of paying posts to, on the accountant's form. */
export { PAYMENT_KINDS } from "./paymentMethods.ts";
/* D27-275 (5): a booking billed to a company over its credit limit (reservations). */
export { overCreditLimit, type OverLimit } from "./creditLimit.ts";
