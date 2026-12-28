import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { withSession } from "./auth.ts";
import { ROLES, can, type Action, type Resource, type Role } from "./permissions.ts";

/* ══════════════════════════════════════════════════════════════════
   WHO MAY WRITE — THE SERVER ASKS THE ROLE, ON EVERY WRITE (PMS-2)

   Row level security answers "which hotel". Until 22 September nothing on
   the server answered "which role": any rostered person, a Viewer included,
   could make bookings, guests, bills and prices, because the role matrix
   lived only in the website (the readiness audit of 15 September, PMS-2).
   The owner's D21-88: fix it before 5 Elements' first real day.

   One gate, mounted once in server.ts, in front of every router. For each
   write it finds the route that will answer, looks it up in WRITE_RULES
   below, and asks the person's role at the hotel named in the address:

     grant   the matrix (api/src/permissions.ts, the website's own) must give
             the role this action on this resource - plus any role named in
             `also`, each one there for a reason written beside it
     own    the route already decides who, in its own words; the gate lets
             every role through so that answer is unchanged
     self    a person's own settings, which belong to no hotel

   The role is read the way the website reads it (`useRole`): a group
   administrator is the owner everywhere; anybody else has the role their
   staff_hotels row gives them AT THIS HOTEL. Nobody rostered here passes
   through, and the route answers "No such property" exactly as before.

   A refusal is 403, one sentence naming who may, and nothing is written:
   the gate runs before the route does (root MEMORY 243 cannot bite here).

   AND SINCE 28 SEPTEMBER EVERY READ TOO (READ_RULES, below; RO-1, A7).

   ⚠ A WRITE ROUTE MISSING FROM WRITE_RULES IS REFUSED FOR EVERYBODY. A new
   route cannot slip past by being new, and api/test/roleGate.test.ts fails
   before it gets that far: it lists every write the server mounts and names
   any that is not here.

   THE DOORS THAT HAVE NO PERSON are not this gate's (server.ts): the guest's
   page (/api/guest - a link, hashed), an outside till (/api/pos - an outlet
   key, whose service account is scoped by what the key opens) and SU's push
   (/api/channel - SU's key, checked in the channel manager's door), and the
   OTA reader (/api/ota-reader - its key, checked in market-rates' door, D7-5),
   and the email sign-in (/api/sign-in - before anybody is signed in: the
   password, checked by Firebase in routes/signInByEmail.ts, SI-1).
   ══════════════════════════════════════════════════════════════════ */

type Grant = {
  readonly kind: "grant";
  /** One resource, or - for a read several screens share - any of several:
      the role needs the action on one of them. */
  readonly resource: Resource | readonly Resource[];
  readonly action: Action;
  /** Roles let in by name beyond the matrix. Every use says why. */
  readonly also: readonly Role[];
  /** What the person was doing, for the sentence: "Making a booking". */
  readonly doing: string;
};

export type Rule =
  | Grant
  | { readonly kind: "own"; readonly where: string }
  | { readonly kind: "self" }
  /* A read every person rostered here needs, whatever their role: the
     property's name, the room list. Row security still answers "which
     hotel"; `why` says why it is nobody's in particular. */
  | { readonly kind: "anyone"; readonly why: string };

const grant = (
  resource: Resource | readonly Resource[], action: Action, doing: string,
  also: readonly Role[] = [],
): Grant => ({ kind: "grant", resource, action, also, doing });
const own = (where: string): Rule => ({ kind: "own", where });
const SELF: Rule = { kind: "self" };
const anyone = (why: string): Rule => ({ kind: "anyone", why });

/* ── The rules, one per kind of act ────────────────────────────────── */

/* Bookings, stays and functions: `reservation`. */
const BOOK = grant("reservation", "create", "Making a booking");
const CHANGE_BOOKING = grant("reservation", "edit", "Changing a booking");
const CHECK_IN = grant("reservation", "edit", "Checking a guest in");
const CHECK_OUT = grant("reservation", "edit", "Checking a guest out");
/* D27-182: whoever may check a guest in cuts their key cards, a lost card too. */
const KEY_CARDS = grant("reservation", "edit", "Cutting key cards");
const ROOMING = grant("reservation", "edit", "Giving a booking a room, or moving it");
const VOID = grant("reservation", "cancel", "Voiding a booking");
const GUEST_PAGE = grant("reservation", "edit", "Making a guest's own page");
const FUNCTION_BOOK = grant("reservation", "create", "Booking a function");
const FUNCTION_CHANGE = grant("reservation", "edit", "Changing a function");
const FUNCTION_CANCEL = grant("reservation", "cancel", "Cancelling a function");
/* ── Round E (BQ-1, 28 September): a function's bill ─────────────────
   The owner's D27-132: the owner, an administrator and the GM take an
   advance, bill the function and settle it - `approve` on a booking is
   exactly those three; the tax invoice also the accountant - `approve` on
   an invoice is exactly those four (D22-33). */
const FUNCTION_MONEY = grant("reservation", "approve", "Taking money for a function, or billing it");
const FUNCTION_INVOICE = grant("invoice", "approve", "Issuing a function's tax invoice");

/* Guests: `customer`. */
const GUEST = grant("customer", "edit", "Changing a guest's record");
const FORM_C = grant("customer", "edit", "Recording Form III");
/* D25-38: guests' passport, visa and ID details are READ only by the people
   who check guests in - the owner, an administrator, the GM, the hotel manager
   and reception. Exactly who may record Form C, so one grant answers both. */
const GUEST_ID = grant("customer", "edit", "Reading guests' passport and ID details");

/* System health (D27-91): the owner and an administrator - exactly `role`
   view today, and api/test/modules/admin/systemHealth.test.ts fails if that
   ever changes. The database asks the same two (app.reads_system_health). */
const SYSTEM_HEALTH = grant("role", "view", "Reading the system's health");

/* Bills: `invoice`. Money taken: `payment`. */
const CHARGE = grant("invoice", "create", "Adding to a bill");
/* Loyalty (D27-179): the desk joins a guest and takes points off a bill (L6). */
const LOYALTY_MEMBER = grant("customer", "edit", "Joining a guest to loyalty, or taking them out");
/* Redeeming is its own right (the owner's D27-305), no longer the invoice's,
   which let the accountant in: Reception and above - the owner, an
   administrator, the GM, the hotel manager and reception, exactly who checks
   a guest in (`reservation` edit) today. The database asks the same five
   (app.redeems_loyalty_points, 213); api/test/modules/loyalty/loyalty.test.ts
   fails if the two ever differ. */
const LOYALTY_POINTS = grant("reservation", "edit", "Using a guest's loyalty points");
const CHANGE_BILL = grant("invoice", "edit", "Changing a bill");
const TAX_INVOICE = grant("invoice", "create", "Issuing a tax invoice");
/* The owner's D22-33: the owner, an administrator, the GM and the accountant -
   no longer reception or the hotel manager. `approve` on an invoice is exactly
   those four in the matrix. */
const CREDIT_NOTE = grant("invoice", "approve", "Issuing a credit note");
/* Adding a company's GSTIN to an issued tax invoice (the owner, 5 December
   2026, release 38): a credit note and a new invoice, by the GM and the owner
   ONLY (the owner, 6 December) - `approve` on a booking is those and an
   administrator (D27-157's three); the route (finance/invoices.ts) refuses
   the administrator. */
const REISSUE = grant("reservation", "approve", "Adding a company's GSTIN to a tax invoice");
/* D22-44: a VAT bill is cancelled like a credit note, by the same four. */
const VAT_CANCEL = grant("invoice", "approve", "Cancelling a VAT bill");
/* The night audit posts the night's room charges to every bill in the house,
   so it is asked the question a charge is asked - the owner, an administrator,
   the GM, the hotel manager, reception and the accountant, as it is (D22-36). */
const CLOSE_DAY = grant("invoice", "create", "Closing the day");
/* Correcting a closed day: the owner, an administrator and the GM, the people
   who may waive a charge (the owner's D24-3) - `approve` on a booking is
   exactly those three. The database asks the same three (134). */
const CORRECT_DAY = grant("reservation", "approve", "Correcting a closed day");
/* Cancelling night audits (the owner's D27-390): the owner and an
   administrator - `role` view is exactly those two in the matrix, as for
   System health. The database asks the same (app.undoes_night_audits). */
const UNDO_DAY = grant("role", "view", "Cancelling a night audit");
/* Backfill data (the owner's D27-398): entered, corrected and removed by the
   owner, an administrator and the GM - `approve` on a booking is exactly those
   three; read also by the accountant - `approve` on an invoice is exactly those
   four. The database asks the same (app.manages_hotel, app.reads_backfill). */
const BACKFILL = grant("reservation", "approve", "Entering what happened before the hotel's first day");
const BACKFILL_READ = grant("invoice", "approve", "Reading what happened before the hotel's first day");
/* Editing a charge and changing a stay's rate: the same three (D27-157). */
const EDIT_BILL = grant("reservation", "approve", "Editing a charge on a bill");
const PAYMENT = grant("payment", "create", "Taking a payment");
/* A company's payment on the City ledger (D27-239): recorded by the desk or
   accounts - `payment` create; reversed by the four who may reverse any
   payment (D27-125) - exactly `payment` edit. */
const COMPANY_PAYMENT = grant("payment", "create", "Recording a company's payment");
const COMPANY_PAYMENT_REVERSE = grant("payment", "edit", "Reversing a company's payment");
const DRAWER = grant("payment", "create", "Running the cashier's drawer");
/* My shift (the owner, 4 December): reception, the hotel manager, the GM and
   the owner - and an administrator. Exactly who may make a booking, which is
   also the menu's test for the page (navigation.ts), so the two agree. */
const MY_SHIFT_NOTE = grant("reservation", "create", "Writing a handover note");

/* Rooms on the floor: `inventory`, which reception and housekeeping hold. */
const ROOM_STATE = grant("inventory", "edit", "Changing a room's status");
const OUT_OF_SERVICE = grant("inventory", "edit", "Taking a room out of service, or back");
const HOUSEKEEPING_ROUNDS = grant("inventory", "edit", "Giving rooms to housekeeping");
/* D27-383 item 10: ticking a room's checklist marks it, as the tap does; the
   lists, their switch and the minibar's prices are the hotel's setup; the desk
   decides a waiting minibar charge, as anyone who adds to a bill. */
const CHECKLIST_TICK = grant("inventory", "edit", "Ticking a room's checklist");
const CHECKLISTS = grant("room_config", "edit", "Setting the housekeeping checklists");
const MINIBAR_LIST = grant("room_config", "edit", "Setting the minibar's items and prices");
const MINIBAR_DECIDE = grant("invoice", "create", "Deciding a waiting minibar charge");

/* Setting the hotel up: `room_config`, which the matrix gives the owner, an
   administrator and the GM (the owner's D22-30, in the matrix itself). */
const SETUP_ADD = grant("room_config", "create", "Setting the hotel up");
const EMAIL_WORDS = grant("room_config", "edit", "Changing the hotel's email wording");
const SETUP_CHANGE = grant("room_config", "edit", "Changing the hotel's setup");
const HALLS = grant("room_config", "edit", "Setting up the banquet halls and packages");
/* A16, the owner's answer of 26 September: the owner, an administrator or
   the GM - the people who set the hotel up. */
const FSSAI = grant("room_config", "edit", "Setting the FSSAI licence number");
/* The group's name and logo (D27-53, D27-65): the owner, an administrator or
   the GM, the owner's answer of 27 September - exactly `room_config` edit
   today, and api/test/modules/admin/groupSettings.test.ts fails if that ever
   changes. The database asks the same three (app.sets_group_settings). */
const GROUP_NAME = grant("room_config", "edit", "Changing the group's name");
const GROUP_LOGO = grant("room_config", "edit", "Changing the group's logo");
/* A hotel's OWN logo (D27-214): the same three, at the hotel in the address;
   the table's policy asks app.manages_hotel behind it (migration 168). */
const HOTEL_LOGO = grant("room_config", "edit", "Changing the hotel's logo");
/* A hotel's stamp on its bills (D14-14): the logo's three, at that hotel; the
   table's policies ask app.manages_hotel behind it (migration 334). */
const HOTEL_STAMP = grant("room_config", "edit", "Changing the hotel's stamp");
/* A hotel's photo gallery (D27-243): the logo's three, at that hotel. */
const HOTEL_GALLERY = grant("room_config", "edit", "Changing the hotel's photos");
/* The property's profile (D27-257): the logo's three; the amenities LIST is
   narrowed to the owner and an Admin by property.ts and its table's policy. */
const PROPERTY = grant("room_config", "edit", "Changing the property's profile");
/* What the voucher prints (D27-215): a hotel's bank details and the group's
   office details - the same three, and for the bank details the route and the
   table ask app.manages_hotel behind it (migration 169). */
const BANK_DETAILS = grant("room_config", "edit", "Changing the hotel's bank details");
const GROUP_OFFICE = grant("room_config", "edit", "Changing the group's office details");
/* GST sits on Configuration (D27-194; Room types before), so it is setup - and the accountant, who holds no
   setup grant, sets the rate too: "the accountant confirms the rate on the tax
   screen" (D21-91), and "owner, admin, GM and accountant" (D22-32). */
const GST = grant("room_config", "edit", "Setting GST", ["finance"]);

/* Prices: `rate` with `edit`, which is exactly RATE_SETTER_ROLES - the owner's
   INV-5 (owner, admin, GM, and the revenue manager of 16 September). */
const PRICE = grant("rate", "edit", "Setting a price");
const RESTRICTION = grant("rate", "edit", "Setting a stop sell or a minimum stay");
const TERMS = grant("rate", "edit", "Setting the cancellation terms");
/* A source's commission: the owner, an administrator and the GM, in the
   matrix (D22-30). */
const COMMISSION = grant("commission", "edit", "Setting a booking source's commission");
const MONEY_SETTING = grant("room_config", "edit", "Changing the hotel's money settings");

/* Laundry: its own resource (D18-8, reception and housekeeping). */
const LAUNDRY_TAKE = grant("laundry", "create", "Taking in laundry");
const LAUNDRY_CHANGE = grant("laundry", "edit", "Changing a laundry docket");
const LAUNDRY_CANCEL = grant("laundry", "cancel", "Cancelling a laundry docket");
const LAUNDRY_CHARGE = grant("laundry", "edit", "Charging laundry to a room");
const LAUNDRY_PRICE_ADD = grant("laundry", "create", "Adding to the laundry price list");
const LAUNDRY_PRICE = grant("laundry", "edit", "Changing the laundry price list");

/* The restaurant. The matrix has no resource of its own for it, so the
   website's menu decides who sees each screen: a grant, plus the restaurant's
   roles by name (src/modules/pos/nav.ts). The write asks the same, with the
   write's action - so a Viewer, who may look at the till, rings nothing up.
   The Bar role (D27-324) is named wherever the waiter is: the waiter's
   rights, with the till and the database keeping it to the bar's dishes
   (api/test/modules/pos/barRole.test.ts holds the two equal at every door). */
const TILL = grant("payment", "create", "Ringing up an order", ["pos", "bar"]);
const DAY_END = grant("payment", "create", "Closing the restaurant's day", ["pos", "bar", "kitchen_manager"]);
const PASS = grant("payment", "create", "Moving a dish along at the pass", ["chef", "kitchen_manager"]);
/* The menu has its own resource since D22-35 kept the revenue manager out of
   it: the owner, an administrator, the GM and the kitchen manager. */
const MENU = grant("menu", "edit", "Changing the menu");
/* Restaurant setup (D22-6): the restaurant's name, its sections and tables -
   the owner, an administrator and the GM, the people who set the hotel up
   (the owner's answer, 25 September). `room_config` is exactly those three. */
const TILL_SETUP = grant("room_config", "edit", "Setting up the restaurant's tables");
/* Closing the restaurant early, and reopening it (UXO-32, D27-400): it stops
   every new order, so Restaurant setup's three, no longer every waiter - the
   till's rule let any of them shut the restaurant (closeOutlet.test.ts). */
const OUTLET_CLOSE = grant("room_config", "edit", "Closing the restaurant early");
/* Table booking (D27-224): a guest's request is answered by whoever may ring
   an order; the restaurant's booking hours are Restaurant setup's. An outside
   diner's booking and every booking on the night - arrived, seated (which
   opens the table's bill), a no-show, cancelled (259) - are the same people's,
   under the same rule (the Roles screen names its words). */
const TABLE_ANSWER = grant("payment", "create", "Answering a table booking", ["pos", "bar"]);
const TABLE_HOURS = grant("room_config", "edit", "Setting the restaurant's table-booking hours");
/* The KOT station (D27-159, D27-161). Switching it: the menu's four - the
   owner, an administrator, the GM and the kitchen manager. Printing: whoever
   is signed in on the kitchen or POS PC - the till, the chef, the kitchen
   manager, or a `payment` holder. */
const KOT_SWITCH = grant("menu", "edit", "Choosing the KOT printer");
const KOT_PRINT = grant("payment", "create", "Printing the kitchen's KOTs", ["pos", "bar", "chef", "kitchen_manager"]);
/* Voiding a PAID restaurant bill (the owner's D27-324): the owner, an
   administrator or the GM - `approve` on a booking is exactly those three.
   The database asks the same three (app.voids_paid_pos_bills, 222);
   api/test/modules/pos/voidPaidBill.test.ts refuses a waiter. */
const VOID_PAID_BILL = grant("reservation", "approve", "Voiding a paid restaurant bill");
/* A restaurant bill given free, NC (the owner's D27-351): the owner, an
   administrator or the GM - the same three, written out apart because it is
   another answer of theirs. The database asks them too (app.gives_pos_no_charge,
   233); api/test/modules/pos/noCharge.test.ts refuses a waiter. */
const NO_CHARGE = grant("reservation", "approve", "Giving a restaurant bill free (NC)");
/* A discount or a promotion on a restaurant bill (the owner's D27-352): the GM,
   the owner and an administrator - no longer the till, the bar or a waiter. */
const DISCOUNT = grant("reservation", "approve", "Giving a discount on a restaurant bill");

/* No screen calls these two yet. A bill photographed for a purchase (§15) is
   purchasing's; where n8n copied a file is an integration's. */
const BILL_PHOTO = grant("purchasing", "create", "Attaching a bill");
const MIRROR = grant("integration", "edit", "Recording where a file was copied");

/* ── Every write the staff API mounts ──────────────────────────────── */

const H = "/api/hotels/:code";

export const WRITE_RULES: Readonly<Record<string, Rule>> = {
  /* The core */
  [`POST ${H}/approvals/:id/:decision`]: own("routes/approvals.ts: the request's approver role"),
  [`PUT ${H}/approval-rules/:kind`]: own("routes/approvals.ts: the owner only"),
  [`POST ${H}/places`]: own("routes/places.ts: keepsPlaces"),
  [`PUT ${H}/places/:id`]: own("routes/places.ts: keepsPlaces"),
  [`POST ${H}/suppliers`]: own("routes/places.ts: keepsPlaces"),
  [`POST ${H}/suppliers/import`]: own("routes/places.ts: keepsPlaces"),
  [`PUT ${H}/suppliers/:id`]: own("routes/places.ts: keepsPlaces"),
  [`POST ${H}/stays/:id/guest-link`]: GUEST_PAGE,
  /* Send check-in link (D27-105): the same page, sent rather than copied -
     so whoever may make it may send it. */
  [`POST ${H}/stays/:id/checkin-link`]: GUEST_PAGE,
  [`POST ${H}/online-checkin/submissions/:id/confirm`]: own("routes/guestDoor.ts: DESK_ROLES"),
  [`POST ${H}/online-checkin/submissions/:id/set-aside`]: own("routes/guestDoor.ts: DESK_ROLES"),
  [`POST ${H}/online-checkin/requests/:id`]: own("routes/guestDoor.ts: DESK_ROLES"),
  [`POST ${H}/online-checkin/rooms/:roomId/card`]: own("routes/guestDoor.ts: DESK_ROLES"),
  [`POST ${H}/online-checkin/cards`]: own("routes/guestDoor.ts: DESK_ROLES"),
  /* The desk's reply to a guest's message (D27-224). */
  [`POST ${H}/online-checkin/messages/:reservationId/reply`]: own("routes/guestMessages.ts: DESK_ROLES"),
  /* A guest's ID photo (D27-207 to D27-212): removed by the desk while its
     details wait, by the owner, Admin or GM once kept; added at check-in by
     the desk. Asked in the route, on every call. */
  [`POST ${H}/online-checkin/id-photos/:id/remove`]: own("routes/guestDoor.ts: DESK_ROLES while the details wait, then KEEPER_ROLES"),
  [`POST ${H}/stays/:id/id-photo`]: own("routes/guestDoor.ts: DESK_ROLES"),
  /* Reset phones on the guest's page (D7-3): signs out both. */
  [`POST ${H}/stays/:id/guest-phones/reset`]: own("routes/guestPhones.ts: DESK_ROLES"),
  [`POST ${H}/attachments`]: BILL_PHOTO,
  [`POST ${H}/attachments/:id/mirrored`]: MIRROR,

  /* front-desk */
  [`POST ${H}/stays/:id/check-in`]: CHECK_IN,
  /* D14-2: an Aadhaar Secure QR checked for the ID step - whoever checks in. */
  [`POST ${H}/aadhaar-qr`]: CHECK_IN,
  /* K-12 (D14-30): the guests' data protection contact, one for the group. */
  [`PUT ${H}/data-protection-contact`]: own("routes/guestDataContact.ts: the owner or an administrator (app.keeps_amenities)"),
  /* D18-2 (344): the hotel's new guest ID rules, one switch. */
  [`PUT ${H}/new-guest-id-rules`]: own("routes/guestDataContact.ts: the owner, GM or Admin at this hotel (app.set_new_guest_id_rules)"),
  /* K-10 (D14-30): a child on a stay, a name and an age; Form III's people. */
  [`POST ${H}/stays/:id/children`]: FORM_C,
  [`DELETE ${H}/stays/:id/children/:childId`]: FORM_C,
  [`POST ${H}/stays/:id/check-out`]: CHECK_OUT,
  [`POST ${H}/stays/:id/assign`]: ROOMING,
  [`POST ${H}/stays/:id/move`]: ROOMING,
  [`PATCH ${H}/stays/:id`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/unassign`]: ROOMING,
  [`POST ${H}/stays/:id/void`]: VOID,
  /* D27-397: the route decides who (afterCheckIn.ts: the owner, an Admin, the
     GM with the switch on); the desk is let in to be told to ask the GM. */
  [`POST ${H}/stays/:id/undo-check-in`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/cancel-in-house`]: grant("reservation", "cancel", "Cancelling a booking"),
  [`POST ${H}/stays/:id/requests`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/exchange`]: ROOMING,
  /* room-systems */
  [`POST ${H}/stays/:id/keys`]: KEY_CARDS,
  /* The hotel's list of inclusions carries a default price; no screen adds
     to it yet. */
  [`POST ${H}/inclusions`]: PRICE,
  [`POST ${H}/stays/:id/inclusions`]: CHANGE_BOOKING,
  [`DELETE ${H}/stays/:id/inclusions/:lineId`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/whatsapp`]: GUEST,
  [`POST ${H}/stays/:id/record-only`]: CHANGE_BOOKING,

  /* reservations */
  [`POST ${H}/groups/:id/master`]: CHARGE,
  /* Who leads a group - who gets its one confirmation and its one review
     request (D22-52, D22-10) - is a change to the booking. */
  [`POST ${H}/groups/:id/lead`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/routing`]: CHANGE_BILL,
  [`POST ${H}/bookings`]: BOOK,
  /* D27-383 item 8: a group's rooming list is filled in by whoever may change
     its bookings (reading a file saves nothing, but is part of it); the
     waitlist is the desk's, whoever may make a booking. */
  [`POST ${H}/groups/:id/rooming-list/read`]: CHANGE_BOOKING,
  [`PUT ${H}/groups/:id/rooming-list`]: CHANGE_BOOKING,
  [`POST ${H}/waitlist`]: grant("reservation", "create", "Putting a guest on the waitlist"),
  [`POST ${H}/waitlist/:id/remove`]: grant("reservation", "create", "Taking a guest off the waitlist"),
  /* Phase 1 (the owner, 27 Sep): whoever may make a booking confirms one that
     was waiting for the hotel, and sends its one voucher (D27-35). The two
     lists are kept by the owner, an administrator or the GM - asked in
     reservations/desk.ts. */
  [`POST ${H}/stays/:id/confirm`]: grant("reservation", "create", "Confirming a booking"),
  /* D27-64: a booking waiting for the hotel is cancelled by whoever may
     cancel a booking - the same grant as the void. */
  [`POST ${H}/stays/:id/cancel`]: grant("reservation", "cancel", "Cancelling a booking"),
  /* D22D-6 (347): a Waiting booking's release date and reminder. */
  [`PUT ${H}/stays/:id/hold`]: CHANGE_BOOKING,
  [`POST ${H}/stays/:id/confirmation`]: grant("reservation", "create", "Sending a booking's voucher"),
  /* D22D-11: the same people, one email from the booking. */
  [`POST ${H}/stays/:id/emails/:kind`]: grant("reservation", "create", "Sending a booking's email"),
  [`PUT ${H}/sales-people`]: own("reservations/desk.ts: owner, admin, GM"),
  /* D27-371: the guest's company and GSTIN on a stay, for its tax invoice. */
  [`PUT ${H}/stays/:id/guest-company`]: CHANGE_BOOKING,
  /* 292: Bill to company and its way, before check-in. */
  [`PUT ${H}/stays/:id/bill-to`]: CHANGE_BOOKING,

  /* finance */
  [`POST ${H}/stays/:id/folios`]: CHARGE,
  [`POST ${H}/postings/:id/transfer`]: CHANGE_BILL,
  [`POST ${H}/stays/:id/charges`]: CHARGE,
  [`POST ${H}/stays/:id/charges/:postingId/reverse`]: CHANGE_BILL,
  [`POST ${H}/stays/:id/charges/:postingId/edit`]: EDIT_BILL,
  [`POST ${H}/stays/:id/rate`]: EDIT_BILL,
  [`POST ${H}/stays/:id/payments`]: PAYMENT,
  /* D27-397: how a payment was taken - the owner, an Admin or the GM; the desk asks. */
  [`POST ${H}/stays/:id/payments/:postingId/method`]: grant("reservation", "approve", "Changing how a payment was taken"),
  /* D27-315 B: a refund - the owner, an administrator, the GM or the
     accountant (D27-125's four), asked by the route and by the database. */
  [`POST ${H}/stays/:id/refunds`]: own("finance/refunds.ts: the four of D27-125"),
  /* D27-305 (10): a group's master bill is settled and invoiced as a stay's. */
  [`POST ${H}/groups/:id/payments`]: PAYMENT,
  [`POST ${H}/groups/:id/invoice`]: TAX_INVOICE,
  [`POST ${H}/cashier-shift/open`]: DRAWER,
  [`POST ${H}/cashier-shift/movements`]: DRAWER,
  /* A paid-out's photo of its bill (D27-370): whoever records one. */
  [`POST ${H}/cashier-shift/movements/:id/photo`]: DRAWER,
  [`POST ${H}/cashier-shift/count`]: DRAWER,
  [`POST ${H}/cashier-shift/close`]: DRAWER,
  [`POST ${H}/my-shift/notes`]: MY_SHIFT_NOTE,
  [`POST ${H}/my-shift/notes/:id/done`]: MY_SHIFT_NOTE,
  /* Cash deposits (D27-191): record, reverse and explain - the owner, an
     administrator and the GM; verify - the owner and the accountant. No grant
     in the matrix is exactly either, so the route asks. */
  [`POST ${H}/cash-deposits`]: own("finance/deposits.ts: owner, admin, GM"),
  /* A collective slip, several days on one (the owner, 2 December): the same three. */
  [`POST ${H}/cash-deposits/slip`]: own("finance/deposits.ts: owner, admin, GM"),
  [`POST ${H}/company-payments`]: COMPANY_PAYMENT,
  [`POST ${H}/company-payments/:id/reverse`]: COMPANY_PAYMENT_REVERSE,
  /* BTC (BT-1, 10 Dec): a company's payment against chosen bills, or one
     recorded before matched to them - who records a company's payment. */
  [`POST ${H}/btc/payments`]: COMPANY_PAYMENT,
  [`POST ${H}/btc/payments/:id/match`]: COMPANY_PAYMENT,
  /* A closed company bill's payment typed as cash, billed to the company
     instead (the owner, 10 Dec): who changes how a payment was taken. */
  [`POST ${H}/stays/:id/payments/:postingId/to-company`]: grant("reservation", "approve", "Correcting how a payment was taken"),
  /* Money in the settings console (191, the owner's D27-259): the owner, an
     administrator and the GM. */
  [`POST ${H}/payment-methods`]: MONEY_SETTING,
  [`PATCH ${H}/payment-methods/:id`]: MONEY_SETTING,
  [`DELETE ${H}/payment-methods/:id`]: MONEY_SETTING,
  [`POST ${H}/payment-methods/:id/default`]: MONEY_SETTING,
  [`PUT ${H}/payment-methods/order`]: MONEY_SETTING,
  /* The petty cash switch: an expense needs its bill's photo (3 December, 290). */
  [`PATCH ${H}/petty-cash-rules`]: MONEY_SETTING,
  /* Release 42, FIN-2: the desk's discount at check-out - the cap and the reasons. */
  [`PUT ${H}/discount-rules`]: MONEY_SETTING,
  /* Release 44, FIN2 (330): the card machines and the switch making one compulsory. */
  [`POST ${H}/card-machines`]: MONEY_SETTING,
  [`PATCH ${H}/card-machines/:id`]: MONEY_SETTING,
  [`DELETE ${H}/card-machines/:id`]: MONEY_SETTING,
  [`PATCH ${H}/card-machine-rules`]: MONEY_SETTING,
  /* The bank's credit, typed: the owner, an administrator, the GM, the accountant. */
  [`PUT ${H}/card-reconciliation`]: own("finance/cardMachines.ts: owner, admin, GM, accountant"),
  /* A discount at check-out: whoever adds to a bill, up to the cap; above it the GM approves. */
  [`POST ${H}/stays/:id/discount`]: CHARGE,
  /* FIN-3: a company's opening bills - the four of D27-125; the Companies
     template - the owner, an Admin or the GM, who give credit (C-6). */
  [`POST ${H}/opening-bills`]: own("finance/openingBills.ts: owner, admin, GM, accountant"),
  [`POST ${H}/opening-bills/:id/take-back`]: own("finance/openingBills.ts: owner, admin, GM, accountant"),
  [`POST ${H}/companies/import`]: own("finance/openingBills.ts: owner, admin, GM"),
  [`POST ${H}/extra-charges`]: MONEY_SETTING,
  [`PATCH ${H}/extra-charges/:id`]: MONEY_SETTING,
  [`DELETE ${H}/extra-charges/:id`]: MONEY_SETTING,
  [`PUT ${H}/extra-charges/order`]: MONEY_SETTING,
  [`POST ${H}/discounts`]: MONEY_SETTING,
  [`PATCH ${H}/discounts/:id`]: MONEY_SETTING,
  [`DELETE ${H}/discounts/:id`]: MONEY_SETTING,
  [`POST ${H}/cash-deposits/:id/reverse`]: own("finance/deposits.ts: owner, admin, GM"),
  [`POST ${H}/cash-deposits/days/:date/explain`]: own("finance/deposits.ts: owner, admin, GM"),
  [`POST ${H}/cash-deposits/:id/verify`]: own("finance/deposits.ts: owner, accountant"),
  /* Backfill data (D27-398). */
  [`POST ${H}/backfill/:kind`]: BACKFILL,
  [`PUT ${H}/backfill/:kind/:id`]: BACKFILL,
  [`POST ${H}/backfill/:kind/:id/remove`]: BACKFILL,
  /* D27-383 item 7: an old system's guests and bookings - the owner or an
     administrator at the hotel (the module switches' pair). */
  [`POST ${H}/imports/:kind/check`]: own("admin/oldSystem.ts: the owner or an administrator (app.imports_old_data)"),
  [`POST ${H}/imports/:kind`]: own("admin/oldSystem.ts: the owner or an administrator (app.imports_old_data)"),
  [`POST ${H}/imports/:id/undo`]: own("admin/oldSystem.ts: the owner or an administrator (app.imports_old_data)"),
  /* The Accountant, the GM, the owner and an Admin (D27-382): who may export. */
  [`PUT ${H}/accounting/tally-ledgers`]: own("accounting/routes.ts: MAY_EXPORT (D27-382)"),
  [`POST ${H}/stays/:id/invoice`]: TAX_INVOICE,
  [`POST ${H}/invoices/:number{.+}/credit-note`]: CREDIT_NOTE,
  [`POST ${H}/invoices/:number{.+}/reissue`]: REISSUE,
  /* Recording a print (299): whoever may read the invoice, a viewer too -
     the route asks `invoice` view, so it is not a grant here. */
  [`POST ${H}/invoices/:number{.+}/printed`]: own("finance/invoices.ts: invoice view (299)"),
  /* Send invoice (D27-252, D27-261): whoever may issue it may send it. */
  [`POST ${H}/invoices/:number{.+}/send`]: TAX_INVOICE,
  /* Settings → Messages (D27-261): the people who set the hotel up; the
     database asks app.manages_hotel too. */
  [`PUT ${H}/guest-message-settings/:kind`]: grant("room_config", "edit", "Switching a guest message"),
  /* D22D-11: the hotel's own email wording - the owner, an Admin, the GM (and app.manages_hotel). */
  [`PUT ${H}/email-templates`]: EMAIL_WORDS,
  [`PUT ${H}/email-templates/:kind`]: EMAIL_WORDS,
  [`DELETE ${H}/email-templates/:kind`]: EMAIL_WORDS,
  [`POST ${H}/email-templates/:kind/preview`]: EMAIL_WORDS,
  [`PUT ${H}/report-emails`]: grant("room_config", "edit", "Choosing who gets the reports by email"),
  /* D27-383 item 5: any report by email - whoever may open it (its own read rule,
     asked by the route) - and the reports on a schedule, set as the daily ones. */
  [`POST ${H}/reports/:key/email`]: own("reports/emails.ts: the report's own read rule (READ_RULES)"),
  /* D27-383 item 1: a list screen as a PDF or Excel - the screen's own read rule,
     and the reports' download right for money and guests (asked by the route). */
  [`POST ${H}/exports/:file{[a-z0-9-]+\\.(?:pdf|xlsx)}`]: own("reports/listFiles.ts: the screen's read rule (READ_RULES), and REPORT_EXPORTERS for money and guests"),
  /* A CSV the browser made, for the activity log (audit 18 Dec): whoever made it, at a hotel they work at. */
  [`POST ${H}/exports/noted`]: own("reports/listFiles.ts: anybody at this hotel (app.note_file_taken)"),
  [`POST ${H}/report-schedules`]: grant("room_config", "edit", "Choosing which reports go by email on a schedule"),
  [`PUT ${H}/report-schedules/:id`]: grant("room_config", "edit", "Choosing which reports go by email on a schedule"),
  [`DELETE ${H}/report-schedules/:id`]: grant("room_config", "edit", "Choosing which reports go by email on a schedule"),
  /* Rivals' prices (D27-270): switched by the people who set the hotel up; the
     table asks app.manages_hotel too. */
  [`PUT ${H}/market-rates/switch`]: grant("room_config", "edit", "Switching rivals' prices"),
  /* Suggested rates (D7-4): floors, ceilings, the comp set and Approve are the
     owner's, an Admin's or the GM's; the tables ask app.manages_hotel too. */
  [`PUT ${H}/revenue/bounds`]: grant("room_config", "edit", "Setting a floor and ceiling"),
  [`PUT ${H}/revenue/comp-set`]: grant("room_config", "edit", "Choosing which nearby hotels count"),
  [`POST ${H}/revenue/approve`]: grant("room_config", "edit", "Approving a suggested rate"),
  /* The hotel's pricing rules and their switch (D22D-4): the same three. */
  [`PUT ${H}/revenue/rules/switch`]: grant("room_config", "edit", "Switching pricing rules"),
  [`PUT ${H}/revenue/rules/order`]: grant("room_config", "edit", "Changing a pricing rule"),
  [`POST ${H}/revenue/rules`]: grant("room_config", "edit", "Changing a pricing rule"),
  [`PUT ${H}/revenue/rules/:id{[0-9a-fA-F-]{36}}`]: grant("room_config", "edit", "Changing a pricing rule"),
  [`DELETE ${H}/revenue/rules/:id{[0-9a-fA-F-]{36}}`]: grant("room_config", "edit", "Changing a pricing rule"),
  /* Rival prices by site (D7-5): the chosen rivals and the two switches. */
  [`PUT ${H}/market-rates/rivals/switches`]: grant("room_config", "edit", "Switching rivals' prices per OTA"),
  [`POST ${H}/market-rates/rivals`]: grant("room_config", "edit", "Choosing the rivals"),
  [`PUT ${H}/market-rates/rivals/:id{[0-9a-fA-F-]{36}}`]: grant("room_config", "edit", "Choosing the rivals"),
  [`DELETE ${H}/market-rates/rivals/:id{[0-9a-fA-F-]{36}}`]: grant("room_config", "edit", "Choosing the rivals"),
  /* Rival prices from TripAdvisor (release 40): the area and this hotel. */
  [`PUT ${H}/market-rates/tripadvisor`]: grant("room_config", "edit", "Choosing the rivals"),
  [`POST ${H}/vat-bills/:number{.+}/cancel`]: VAT_CANCEL,
  [`PUT ${H}/tax/:kind`]: GST,
  [`PUT ${H}/tax/:kind/sac`]: GST,   // D27-258 Q6
  [`PATCH ${H}/menu-categories/:name/tax-kind`]: GST,

  /* guests */
  [`POST ${H}/guests/:id/vip`]: GUEST,
  /* GU-1 (round D): correcting a guest's name, phone, email, address, nationality. */
  [`PATCH ${H}/guests/:id`]: GUEST,
  /* D27-383 item 10: a guest's preferences, by whoever may edit the guest. */
  [`PUT ${H}/guests/:id/preferences`]: GUEST,
  [`POST ${H}/form-c/:reservationId`]: FORM_C,
  [`PUT ${H}/form-c/:reservationId/details`]: FORM_C,
  /* D27-382: the other adults in a room, by the people who record the lead's. */
  [`POST ${H}/stays/:id/companions`]: FORM_C,
  [`PUT ${H}/stays/:id/companions/:guestId`]: FORM_C,
  [`DELETE ${H}/stays/:id/companions/:guestId`]: FORM_C,
  [`POST ${H}/booking-sources`]: own("guests/bookingSources.ts: the database, app.is_manager"),
  [`PATCH ${H}/booking-sources/:id`]: own("guests/bookingSources.ts: the database, app.is_manager"),
  [`PUT ${H}/booking-sources/:id/commission`]: COMMISSION,
  [`POST ${H}/crm/joins`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/joins/:id/undo`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/not-same`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/not-same/:id/undo`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/guests/:id/blacklist`]: own("guests/people.ts: app.is_crm_manager"),
  [`DELETE ${H}/crm/guests/:id/blacklist`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/no-offers`]: own("guests/people.ts: app.is_crm_manager"),
  [`DELETE ${H}/crm/no-offers/:id`]: own("guests/people.ts: app.is_crm_manager"),
  [`POST ${H}/crm/offers-yes`]: own("guests/people.ts: app.is_crm_manager"),

  /* loyalty (D27-179) */
  [`PUT ${H}/loyalty/rules`]: own("loyalty/loyalty.ts: app.sets_group_settings"),
  [`POST ${H}/loyalty/guests/:id/join`]: LOYALTY_MEMBER,
  [`POST ${H}/loyalty/guests/:id/leave`]: LOYALTY_MEMBER,
  [`POST ${H}/loyalty/stays/:id/redeem`]: LOYALTY_POINTS,
  [`POST ${H}/loyalty/guests/:id/adjust`]: own("loyalty/loyalty.ts: app.loyalty_adjust asks app.is_crm_manager"),

  /* night-audit */
  [`POST ${H}/night-audit/run`]: CLOSE_DAY,
  [`POST ${H}/night-audit/days/:date/corrections`]: CORRECT_DAY,
  [`POST ${H}/night-audit/undo`]: UNDO_DAY,
  [`PUT ${H}/night-audit/undo-mode`]: UNDO_DAY,
  /* The automatic steps (D22D-8): the people who set the hotel up; the route
     asks app.manages_hotel too. */
  [`PUT ${H}/night-audit/automatic`]: SETUP_CHANGE,

  /* pos: the menu */
  [`POST ${H}/till/menu/categories`]: MENU,
  [`POST ${H}/till/menu/items`]: MENU,
  [`POST ${H}/till/menu/import`]: MENU,
  [`POST ${H}/till/menu/items/:id/course`]: MENU,
  [`POST ${H}/till/menu/categories/:id/course`]: MENU,
  [`POST ${H}/till/menu/items/:id/prep`]: MENU,
  /* A dish's MRP, for valuing NC bills in the stock (D27-373): the menu's. */
  [`POST ${H}/till/menu/items/:id/mrp`]: MENU,
  [`POST ${H}/till/menu/items/:id/delivery-price`]: MENU,  // 329
  [`POST ${H}/till/menu/categories/:id/prep`]: MENU,
  /* A section's tax heading on the Menu screen (D22-4): the menu's, as the
     import that also sets it. The tax card's own picker stays GST. */
  [`POST ${H}/till/menu/categories/:id/tax-kind`]: MENU,
  /* A section on the Liquor bill (279): the menu's, as its tax heading. */
  [`POST ${H}/till/menu/categories/:id/liquor-bill`]: MENU,
  [`POST ${H}/till/menu/items/:id/toggle`]: MENU,
  /* Ticked dishes deleted, or taken off where a bill names them (6 December 2026). */
  [`POST ${H}/till/menu/items/delete`]: MENU,
  [`PUT ${H}/till/menu/items/:id/variations`]: MENU,  // the whole set, D27-192
  [`POST ${H}/till/menu/addon-groups`]: MENU,
  [`PATCH ${H}/till/menu/addon-groups/:id`]: MENU,
  [`POST ${H}/till/menu/addon-groups/:id/dishes`]: MENU,
  [`POST ${H}/till/menu/addon-groups/:id/addons`]: MENU,
  [`PATCH ${H}/till/menu/addons/:id`]: MENU,
  [`POST ${H}/till/menu/addons/:id/remove`]: MENU,
  [`POST ${H}/till/menu/addon-groups/import`]: MENU,
  [`POST ${H}/till/promotions`]: MENU,
  [`PATCH ${H}/till/promotions/:id`]: MENU,
  /* Off and back on ("out of onions until eight") is pressed on the Menu. */
  [`POST ${H}/till/menu/items/:id/off`]: MENU,
  [`POST ${H}/till/menu/items/:id/on`]: MENU,
  [`POST ${H}/till/addons/:id/off`]: MENU,
  [`POST ${H}/till/addons/:id/on`]: MENU,
  /* The numbered Add-ons list (D27-289): whoever edits the menu. */
  [`POST ${H}/till/numbered-addons`]: MENU,
  [`PATCH ${H}/till/numbered-addons/:id`]: MENU,
  [`POST ${H}/till/numbered-addons/:id/off`]: MENU,
  [`POST ${H}/till/numbered-addons/:id/on`]: MENU,
  /* pos: service */
  [`POST ${H}/till/orders`]: TILL,
  [`POST ${H}/till/orders/:id/lines`]: TILL,
  [`POST ${H}/till/orders/:id/lines/:lineId/void`]: TILL,
  [`POST ${H}/till/orders/:id/discount`]: DISCOUNT,  // D27-352
  [`POST ${H}/till/orders/:id/promotion`]: DISCOUNT,
  [`POST ${H}/till/orders/:id/discount/clear`]: DISCOUNT,
  [`POST ${H}/till/orders/:id/lines/:lineId/discount`]: DISCOUNT,  // one item's (353)
  [`POST ${H}/till/orders/:id/lines/:lineId/discount/clear`]: DISCOUNT,
  [`POST ${H}/till/orders/:id/round-off`]: TILL,
  /* The voluntary service charge, ticked with the guest's agreement (260). */
  [`POST ${H}/till/orders/:id/service-charge`]: TILL,
  [`POST ${H}/till/orders/:id/charges`]: TILL,  // the owner, 28 Dec (353)
  [`POST ${H}/till/orders/:id/separate-bills`]: TILL,  // the owner, 25 Nov
  [`POST ${H}/till/outlet/:outlet/closed`]: OUTLET_CLOSE,  // UXO-32
  [`POST ${H}/till/orders/:id/printed`]: TILL,
  [`POST ${H}/till/orders/:id/clear`]: TILL,
  [`PATCH ${H}/till/orders/:id`]: TILL,
  [`POST ${H}/till/orders/:id/settle`]: TILL,
  [`POST ${H}/till/orders/:id/abandon`]: TILL,
  /* Table shifting: whoever takes orders moves one or joins two (D27-370). */
  [`POST ${H}/till/orders/:id/move`]: TILL,
  [`POST ${H}/till/orders/:id/join`]: TILL,
  [`POST ${H}/till/orders/:id/void`]: VOID_PAID_BILL,  // D27-324
  [`POST ${H}/till/orders/:id/no-charge`]: NO_CHARGE,  // D27-351
  [`POST ${H}/till/orders/:id/lines/:lineId/qty`]: TILL,
  /* Customise: the numbered add-ons on a dish not yet sent (D27-289). */
  [`POST ${H}/till/orders/:id/lines/:lineId/numbered-addons`]: TILL,
  /* Anyone who takes orders adds a custom add-on (the owner's D27-291). */
  [`POST ${H}/till/orders/:id/lines/:lineId/extras`]: TILL,
  [`POST ${H}/till/orders/batch`]: TILL,
  [`POST ${H}/till/orders/:id/kot`]: TILL,
  [`POST ${H}/till/orders/:id/taken`]: TILL,  // the waiter's Taken, D27-222
  [`POST ${H}/till/guest-orders/:id/decline`]: TILL,  // in-room dining, D27-224
  [`POST ${H}/till/orders/:id/kot/:no/printed`]: KOT_PRINT,
  /* The KOT section (D27-292): set up by Restaurant setup's people and the
     kitchen manager; the station's asks and claims are the printing's. */
  [`POST ${H}/till/kot-stations/poll`]: KOT_PRINT,
  [`POST ${H}/till/bill-prints/:id/printed`]: KOT_PRINT,
  /* Reprint a KOT at its station (D27-329): asked by whoever takes orders,
     as on the order pad; claimed by the computer that prints it. */
  [`POST ${H}/till/orders/:id/kot/:no/reprint`]: TILL,
  [`POST ${H}/till/kot-reprints/:id/printed`]: KOT_PRINT,
  [`POST ${H}/till/kot-setup/kinds`]: KOT_SWITCH,
  [`PATCH ${H}/till/kot-setup/kinds/:id`]: KOT_SWITCH,
  [`POST ${H}/till/kot-setup/kinds/:id/off`]: KOT_SWITCH,
  [`POST ${H}/till/kot-setup/sections/:id`]: KOT_SWITCH,
  [`POST ${H}/till/kot-setup/this-computer`]: KOT_SWITCH,
  [`POST ${H}/till/kot-setup/stations/:id/remove`]: KOT_SWITCH,
  [`POST ${H}/till/kot-setup/stations/:id/print`]: KOT_SWITCH,  // D27-363
  [`POST ${H}/till/orders/:id/tenders/change`]: own("pos/tenderChanges.ts: MODE_CHANGERS"),  // D27-363
  [`POST ${H}/till/orders/:id/requests`]: TILL,  // D27-363: whoever works the till sends the GM
  [`PUT ${H}/till/owner-allowance`]: own("pos/ownerAllowance.ts: ALLOWANCE_SETTERS"),  // D27-355, D27-365
  [`PUT ${H}/till/kot-setup/design`]: own("pos/kotDesign.ts: KOT_DESIGNERS"),  // D27-368
  /* A bill asked of the bill printer, or printed here: whoever prints one. */
  [`POST ${H}/till/orders/:id/bill-print`]: TILL,
  [`POST ${H}/till/orders/:id/bill-print/here`]: TILL,
  /* Open the day, the float counted (D27-190): whoever closes it. */
  [`POST ${H}/till/day-end/open`]: DAY_END,
  [`POST ${H}/till/day-end/movements`]: DAY_END,
  [`POST ${H}/till/day-end/movements/:id/photo`]: DAY_END,  // D27-370
  [`POST ${H}/till/day-end/count`]: DAY_END,
  [`POST ${H}/till/day-end/close`]: DAY_END,
  /* pos: restaurant setup */
  [`POST ${H}/till/setup/restaurant`]: TILL_SETUP,
  [`POST ${H}/till/setup/packing`]: TILL_SETUP,  // D27-359
  [`POST ${H}/till/setup/service-charge`]: TILL_SETUP,  // 264
  [`POST ${H}/till/setup/payment-reference`]: TILL_SETUP,  // 317
  [`POST ${H}/till/setup/reasons`]: TILL_SETUP,  // 278, UXO-09
  [`POST ${H}/till/setup/reprint-reasons`]: TILL_SETUP,  // 328
  [`POST ${H}/till/setup/price-list`]: TILL_SETUP,  // 329
  [`POST ${H}/till/setup/room-service`]: TILL_SETUP,  // 333, D14-7
  [`POST ${H}/till/setup/sections`]: TILL_SETUP,
  [`PATCH ${H}/till/setup/sections/:id`]: TILL_SETUP,
  [`POST ${H}/till/setup/sections/:id/off`]: TILL_SETUP,
  [`POST ${H}/till/setup/sections/:id/tables`]: TILL_SETUP,
  [`PATCH ${H}/till/setup/tables/:id`]: TILL_SETUP,
  [`POST ${H}/till/setup/tables/:id/off`]: TILL_SETUP,
  [`POST ${H}/table-bookings/:id/confirm`]: TABLE_ANSWER,
  [`POST ${H}/table-bookings/:id/decline`]: TABLE_ANSWER,
  [`PUT ${H}/table-bookings/hours`]: TABLE_HOURS,
  [`POST ${H}/table-bookings`]: TABLE_ANSWER,  // 263: an outside diner, and the night's acts below
  [`POST ${H}/table-bookings/:id/arrive`]: TABLE_ANSWER,
  [`POST ${H}/table-bookings/:id/seat`]: TABLE_ANSWER,
  [`POST ${H}/table-bookings/:id/no-show`]: TABLE_ANSWER,
  [`POST ${H}/table-bookings/:id/cancel`]: TABLE_ANSWER,
  [`POST ${H}/kitchen/lines/:lineId/:to`]: PASS,

  /* admin */
  [`POST ${H}/modules/:module`]: own("admin/moduleSwitches.ts: the owner or an administrator"),
  [`POST /api/admin/hotels`]: own("admin/admin.ts: a group administrator, with the provisioning key"),
  /* One price change across properties (D27-383 item 6): each property's PUT pricing/base rule. */
  [`POST /api/group/rate-change`]: own("inventory/groupRates.ts: each property's price rule, all or none"),
  [`PATCH /api/admin/hotels/:code`]: own("admin/admin.ts: app.manages_hotel - a group administrator, or owner, GM or Admin at that hotel; the name a group administrator only (D27-214)"),
  [`PUT ${H}/fssai`]: FSSAI,
  [`PUT ${H}/group/name`]: GROUP_NAME,
  [`PUT ${H}/group/logo`]: GROUP_LOGO,
  [`DELETE ${H}/group/logo`]: GROUP_LOGO,
  [`PUT ${H}/logo`]: HOTEL_LOGO,
  [`DELETE ${H}/logo`]: HOTEL_LOGO,
  [`PUT ${H}/stamp`]: HOTEL_STAMP,
  [`DELETE ${H}/stamp`]: HOTEL_STAMP,
  [`POST ${H}/gallery`]: HOTEL_GALLERY,
  [`PATCH ${H}/gallery/:id`]: HOTEL_GALLERY,
  [`PUT ${H}/gallery/order`]: HOTEL_GALLERY,
  [`DELETE ${H}/gallery/:id`]: HOTEL_GALLERY,
  [`PUT ${H}/registrations`]: PROPERTY,
  [`PUT ${H}/texts/:kind`]: PROPERTY,
  [`PUT ${H}/child-ages`]: PROPERTY,
  [`PUT ${H}/amenities/order`]: PROPERTY,
  [`PUT ${H}/amenities/:id`]: PROPERTY,
  [`POST ${H}/amenities`]: PROPERTY,
  [`PATCH ${H}/amenities/:id`]: PROPERTY,
  [`DELETE ${H}/amenities/:id`]: PROPERTY,
  [`PUT ${H}/bank-details`]: BANK_DETAILS,
  [`DELETE ${H}/bank-details`]: BANK_DETAILS,
  [`PUT ${H}/group/office`]: GROUP_OFFICE,
  [`POST /api/admin/hotels/:code/:state`]: own("admin/admin.ts: a group administrator"),
  /* D27-296: test hotels - the owner or a group administrator (testHotels.ts, and the
     database: app.create_test_hotel, app.reset_test_hotel, app.recopy_test_hotel). */
  [`POST /api/admin/hotels/:code/test-hotel`]: own("admin/testHotelRoutes.ts: a group administrator (D27-296)"),
  [`POST /api/admin/hotels/:code/test-reset`]: own("admin/testHotelRoutes.ts: a group administrator, typed RESET (D27-296)"),
  [`POST /api/admin/hotels/:code/test-recopy`]: own("admin/testHotelRoutes.ts: a group administrator, typed RE-COPY (D27-296)"),
  /* D27-342: the owner's full reset - the account whose e-mail is RESET_OWNER_EMAIL, no role. */
  [`POST /api/admin/hotels/:code/owner-reset`]: own("admin/ownerReset.ts: only the e-mail RESET_OWNER_EMAIL names, typed code (D27-342)"),
  [`PATCH /api/admin/staff/:id`]: own("admin/admin.ts: app.manages_person (D22-3)"),
  [`PUT /api/admin/staff/:id/home-screen`]: own("admin/admin.ts: app.set_home_screen asks app.may_manage_person"),
  [`PUT /api/me/preferences`]: SELF,
  [`POST /api/admin/staff/:id/reactivate`]: own("admin/admin.ts: app.may_switch_person (D22-3)"),
  [`POST /api/admin/staff`]: own("admin/admin.ts: app.require_hotel_admin and the grantable roles (D22-2)"),
  [`POST /api/admin/staff/:id/password`]: own("admin/admin.ts: app.may_set_password"),
  /* D27-255: one device signed out, by whoever may read the person's sign-ins. */
  [`POST /api/admin/sign-ins/:id/sign-out`]: own("admin/admin.ts: app.sign_out_device"),
  [`POST /api/admin/staff/:id/access`]: own("admin/admin.ts: app.require_hotel_admin and the grantable roles"),
  [`DELETE /api/admin/staff/:id/access/:code`]: own("admin/admin.ts: app.require_hotel_admin"),
  [`PUT /api/admin/staff/:id/access/:code/shift`]: own("admin/admin.ts: app.require_hotel_admin and the grantable roles (the owner, 4 December)"),
  [`POST /api/admin/staff/:id/deactivate`]: own("admin/admin.ts: app.may_switch_person (D22-3)"),
  /* 304: a person's record and its two photos - whoever manages them (and row security). */
  [`PUT /api/admin/staff/:id/record`]: own("admin/staffRecord.ts: app.manages_person, and 304's row policies"),
  [`POST /api/admin/staff/:id/record/:kind`]: own("admin/staffRecord.ts: app.manages_person, and 304's row policies"),
  /* D27-396: two-step sign-in - a person's own, and the owner's or an Admin's switches. */
  [`POST /api/me/two-step/setup`]: SELF,
  [`POST /api/me/two-step`]: SELF,
  [`POST /api/admin/staff/:id/two-step/off`]: own("admin/twoStep.ts: app.two_step_off asks app.may_see_sign_ins"),
  [`PUT /api/admin/two-step-required`]: own("admin/twoStep.ts: app.set_two_step_required, the owner or an Admin"),

  /* inventory */
  [`PUT ${H}/room-types/:id/rate`]: PRICE,
  [`POST ${H}/rate-plans`]: PRICE,
  [`DELETE ${H}/rate-plans/:id`]: PRICE,
  [`POST ${H}/cancellation-policies`]: TERMS,
  [`DELETE ${H}/cancellation-policies/:id`]: TERMS,
  [`PUT ${H}/cancellation-policies/:id/default`]: TERMS,
  [`PUT ${H}/rate-grid`]: own("inventory/rateSetters.ts: RATE_SETTER_ROLES (INV-5)"),
  [`POST ${H}/restrictions`]: RESTRICTION,
  [`PUT ${H}/pricing/basis`]: PRICE,
  [`PUT ${H}/pricing/base`]: PRICE,
  [`PUT ${H}/pricing/offset`]: PRICE,
  [`PUT ${H}/pricing/addon`]: PRICE,
  /* D27-258: a rate plan's Off, place and sources, and meal plans by day. */
  [`PUT ${H}/plan-settings/order`]: PRICE,
  [`PUT ${H}/plan-settings/:roomTypeId/:mealPlan`]: PRICE,
  [`PUT ${H}/meal-days/:mealPlan`]: PRICE,
  [`POST ${H}/room-types`]: SETUP_ADD,
  [`PATCH ${H}/room-types/:id`]: SETUP_CHANGE,
  [`POST ${H}/rooms`]: SETUP_ADD,
  [`PATCH ${H}/rooms/:number`]: SETUP_CHANGE,
  /* D27-258, D27-263: Remove a room type nothing uses; rooms in order. */
  [`DELETE ${H}/room-types/:id`]: SETUP_CHANGE,
  /* D27-336: Remove a room nothing has used - as a room is changed. */
  [`DELETE ${H}/rooms/:number`]: SETUP_CHANGE,
  [`PUT ${H}/rooms/order`]: SETUP_CHANGE,
  [`POST ${H}/room-types/:id/photos`]: SETUP_CHANGE,
  [`PUT ${H}/room-types/:id/photos/order`]: SETUP_CHANGE,
  [`DELETE ${H}/room-types/:id/photos/:photoId`]: SETUP_CHANGE,
  [`PUT ${H}/room-types/:id/amenities`]: SETUP_CHANGE,
  /* The front desk's hours and its early and late charges: setup. */
  [`PATCH ${H}/front-desk`]: SETUP_CHANGE,
  /* D27-311: Set up this hotel - the owner, an administrator or the GM, exactly
     room setup's edit; admin/setup.ts and the table's policy ask app.manages_hotel. */
  [`PUT ${H}/setup/:step`]: SETUP_CHANGE,
  /* Phase 5 of the settings plan (D27-260): the lists, holidays, the group's
     VIP levels (row security also asks app.sets_group_settings) and the front
     desk's settings - changed from the Settings console. */
  [`POST ${H}/lists/:kind`]: SETUP_CHANGE,
  [`PATCH ${H}/lists/:kind/:id`]: SETUP_CHANGE,
  [`DELETE ${H}/lists/:kind/:id`]: SETUP_CHANGE,
  [`POST ${H}/holidays`]: SETUP_CHANGE,
  [`PATCH ${H}/holidays/:id`]: SETUP_CHANGE,
  [`DELETE ${H}/holidays/:id`]: SETUP_CHANGE,
  [`POST ${H}/vip-levels`]: SETUP_CHANGE,
  [`PATCH ${H}/vip-levels/:id`]: SETUP_CHANGE,
  [`DELETE ${H}/vip-levels/:id`]: SETUP_CHANGE,
  [`PATCH ${H}/desk-settings`]: SETUP_CHANGE,
  [`POST ${H}/room-types/import`]: SETUP_ADD,
  [`POST ${H}/rooms/import`]: SETUP_ADD,

  /* banquet */
  [`POST ${H}/banquet/events`]: FUNCTION_BOOK,
  [`POST ${H}/banquet/events/:id/confirm`]: FUNCTION_CHANGE,
  [`POST ${H}/banquet/events/:id/cancel`]: FUNCTION_CANCEL,
  [`PATCH ${H}/banquet/events/:id`]: FUNCTION_CHANGE,
  [`POST ${H}/banquet/events/:id/catering`]: FUNCTION_CHANGE,
  [`DELETE ${H}/banquet/events/:id/catering/:lineId`]: FUNCTION_CHANGE,
  /* Round E (BQ-1): a function's bill. */
  [`POST ${H}/banquet/events/:id/bill`]: FUNCTION_MONEY,
  /* D27-154: reopening the bill is the same people as billing it. */
  [`POST ${H}/banquet/events/:id/reopen`]: FUNCTION_MONEY,
  [`POST ${H}/banquet/events/:id/payments`]: FUNCTION_MONEY,
  [`POST ${H}/banquet/events/:id/invoice`]: FUNCTION_INVOICE,
  [`POST ${H}/banquet/venues`]: HALLS,
  [`PATCH ${H}/banquet/venues/:id`]: HALLS,
  [`POST ${H}/banquet/packages`]: HALLS,
  /* D27-305 (8): switched off or on, never changed - whoever adds packages. */
  [`PATCH ${H}/banquet/packages/:id`]: HALLS,

  /* stores */
  [`POST ${H}/stores/items`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/movements`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/movements/:id/reverse`]: own("stores/stockGrants.ts"),
  [`PUT ${H}/bar/pours`]: own("stores/stockGrants.ts: mayStock edit"),  // D27-354
  [`POST ${H}/bar/count`]: own("stores/stockGrants.ts: BAR_KEEPERS"),  // D27-354
  [`PUT ${H}/bar/sheet-format`]: own("stores/barSheet.ts: FORMAT_SETTERS"),  // D27-354
  /* D27-361: the bar's own drinks, "Bar closed today", the counter's asks. */
  [`POST ${H}/bar/drinks`]: own("stores/stockGrants.ts: mayStock edit"),
  [`PUT ${H}/bar/drinks/:id`]: own("stores/stockGrants.ts: mayStock edit"),
  [`POST ${H}/bar/closed`]: own("stores/barSheet.ts: FORMAT_SETTERS"),
  [`POST ${H}/bar/closed/undo`]: own("stores/barSheet.ts: FORMAT_SETTERS"),
  [`POST ${H}/bar/requests`]: own("stores/stockGrants.ts: BAR_KEEPERS"),
  [`POST ${H}/bar/requests/:id/approve`]: own("stores/barRequests.ts: BAR_APPROVERS, never one's own ask"),
  [`POST ${H}/bar/requests/:id/reject`]: own("stores/barRequests.ts: BAR_APPROVERS, never one's own ask"),
  /* D27-373, D27-374: the kitchen's count, its store, its recipes. */
  [`POST ${H}/kitchen-stock/count`]: own("stores/stockGrants.ts: KITCHEN_KEEPERS"),
  [`PUT ${H}/kitchen-stock/store`]: own("stores/stockGrants.ts: KITCHEN_KEEPERS"),
  [`PUT ${H}/kitchen-stock/recipes`]: own("stores/stockGrants.ts: KITCHEN_KEEPERS"),
  [`POST ${H}/stores/transfers`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/import`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/opening-stock`]: own("stores/stockGrants.ts: mayStock create, as receiving is"),
  [`PATCH ${H}/stores/items/:id`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/items/:id/barcodes`]: own("stores/stockGrants.ts: mayStock edit"),  // 305
  [`DELETE ${H}/stores/items/:id/barcodes/:barcode`]: own("stores/stockGrants.ts: mayStock edit"),  // 305
  [`POST ${H}/stores/counts`]: own("stores/stockGrants.ts"),
  [`POST ${H}/stores/deliveries/:id/photo`]: own("stores/stockGrants.ts: mayStock create, as receiving is"),  // 5 Dec
  [`PUT ${H}/stores/expiry-warning`]: own("stores/stores.ts: WARNING_SETTERS"),  // D27-383 item 11
  /* Release 43 (319, 320): notes, asks, who may ask. */
  [`POST ${H}/stores/notes`]: own("stores/documents.ts: mayStock create"),
  [`POST ${H}/stores/documents/:id/undo`]: own("stores/documents.ts: mayStock edit"),
  [`POST ${H}/stores/asks`]: own("stores/documents.ts: app.may_ask_store (320)"),
  [`POST ${H}/stores/asks/:id/close`]: own("stores/documents.ts: mayStock edit, or whoever asked"),
  [`PUT ${H}/stores/askers/:role`]: own("stores/documents.ts: ASKER_KEEPERS"),

  /* housekeeping */
  [`PUT ${H}/rooms/:number/housekeeping`]: ROOM_STATE,
  [`POST ${H}/rooms/:number/block`]: OUT_OF_SERVICE,
  [`DELETE ${H}/rooms/:number/block/:id`]: OUT_OF_SERVICE,
  [`PUT ${H}/housekeeping/assignments/:number`]: HOUSEKEEPING_ROUNDS,
  [`DELETE ${H}/housekeeping/assignments/:number`]: HOUSEKEEPING_ROUNDS,
  /* A repair on equipment asks REPAIR_REPORTERS; any other repair, and every
     update, asks REPAIR_UPDATERS (D22-34). The route decides, because only
     the body says whether a repair names a piece of equipment. */
  [`POST ${H}/work-orders`]: own("housekeeping/repairRoles.ts: REPAIR_REPORTERS for equipment, REPAIR_UPDATERS for the rest"),
  [`PATCH ${H}/work-orders/:id`]: own("housekeeping/repairRoles.ts: REPAIR_UPDATERS"),
  [`POST ${H}/repair-costs`]: own("housekeeping/repairRoles.ts: COST_RECORDERS"),
  [`POST ${H}/repair-costs/:id/cancel`]: own("housekeeping/repairRoles.ts: COST_RECORDERS"),
  [`POST ${H}/housekeeping/checklist-runs`]: CHECKLIST_TICK,
  [`PUT ${H}/checklists/required`]: CHECKLISTS,
  [`POST ${H}/checklists`]: CHECKLISTS,
  [`PUT ${H}/checklists/:id`]: CHECKLISTS,
  [`DELETE ${H}/checklists/:id`]: CHECKLISTS,
  [`POST ${H}/minibar/items`]: MINIBAR_LIST,
  [`PATCH ${H}/minibar/items/:id`]: MINIBAR_LIST,
  [`POST ${H}/minibar/records`]: own("housekeeping/minibar.ts: MINIBAR_RECORDERS"),
  [`POST ${H}/minibar/records/:id/decide`]: MINIBAR_DECIDE,
  [`POST ${H}/room-amenities`]: own("housekeeping/amenities.ts: AMENITY_GIVERS"),
  /* guest services: in-stay requests - the desk and the team that receives each (D27-181) */
  [`POST ${H}/requests`]: own("guest-services/requests.ts: teamsFor"),
  [`PATCH ${H}/requests/:id`]: own("guest-services/requests.ts: teamsFor"),
  /* wake-up calls (the desk) and lost property (the desk and housekeeping log; the desk clears), D27-241 */
  [`POST ${H}/wake-up-calls`]: own("guest-services/wakeAndLost.ts: DESK"),
  [`PATCH ${H}/wake-up-calls/:id`]: own("guest-services/wakeAndLost.ts: DESK"),
  [`POST ${H}/lost-property`]: own("guest-services/wakeAndLost.ts: LOST_LOGGERS"),
  [`PATCH ${H}/lost-property/:id`]: own("guest-services/wakeAndLost.ts: DESK"),

  /* equipment */
  [`POST ${H}/equipment`]: own("equipment/grants.ts"),
  [`PATCH ${H}/equipment/items/:id`]: own("equipment/grants.ts"),
  [`POST ${H}/equipment/items/:id/move`]: own("equipment/grants.ts"),
  [`POST ${H}/equipment/items/:id/status`]: own("equipment/grants.ts"),
  [`POST ${H}/equipment/items/:id/retire`]: own("equipment/grants.ts"),
  [`POST ${H}/equipment/import`]: own("equipment/grants.ts"),

  /* channel-manager */
  [`POST /api/channel-manager/su/login`]: own("channel-manager/access.ts"),
  [`PUT ${H}/channel-manager/hotel`]: own("channel-manager/access.ts"),
  [`PUT ${H}/channel-manager/room-types/:roomTypeId`]: own("channel-manager/access.ts"),
  [`PUT ${H}/channel-manager/rate-plans/:mealPlan`]: own("channel-manager/access.ts"),
  [`POST ${H}/channel-manager/content/send`]: own("channel-manager/access.ts"),
  [`POST ${H}/channel-manager/availability/send`]: own("channel-manager/access.ts"),
  [`POST ${H}/channel-manager/bookings/:id/done`]: own("channel-manager/access.ts"),

  /* crs: a desk note done is a change to how the booking stands (D27-168) */
  [`POST ${H}/crs/bookings/:crsId/done`]: CHANGE_BOOKING,
  [`PUT ${H}/crs/setup`]: own("crs/setup.ts: the owner and an administrator (D27-171)"),

  /* contracts (D27-184): reception adds a company (C-7) without credit, which
     the route asks; the owner, an administrator and the GM change companies
     and keep contracts (C-6). */
  [`POST ${H}/companies`]: grant("company", "create", "Adding a company"),
  [`PATCH ${H}/companies/:id`]: grant("company", "edit", "Changing a company"),
  [`POST ${H}/contracts`]: grant("company", "edit", "Setting a company's contract"),
  [`PUT ${H}/contracts/:id`]: grant("company", "edit", "Setting a company's contract"),
  /* Allotments (D27-383 item 8, 267): kept as contracts are (C-6). */
  [`POST ${H}/allotments`]: grant("company", "edit", "Holding rooms in an allotment"),
  [`PUT ${H}/allotments/:id`]: grant("company", "edit", "Changing an allotment"),

  /* purchasing */
  [`PUT ${H}/purchasing/requesters/:role`]: own("purchasing/purchasingGrants.ts"),
  [`POST ${H}/purchasing/requests`]: own("purchasing/purchasingGrants.ts"),
  [`PUT ${H}/purchasing/requests/:id/lines/:lineId`]: own("purchasing/purchasingGrants.ts"),
  [`POST ${H}/purchasing/requests/:id/order`]: own("purchasing/purchasingGrants.ts"),
  [`POST ${H}/purchasing/requests/:id/cancel`]: own("purchasing/purchasingGrants.ts"),
  [`POST ${H}/purchasing/requests/:id/delivery`]: own("purchasing/purchasingGrants.ts"),
  [`POST ${H}/bar/purchases`]: own("purchasing/purchasingGrants.ts: BAR_RECORDERS"),  // D27-354
  [`POST ${H}/bar/purchases/:id/photo`]: own("purchasing/purchasingGrants.ts: BAR_RECORDERS"),  // D27-354
  [`POST ${H}/purchasing/dues/:id/payment`]: own("purchasing/supplierDues.ts: DUES_ROLES"),  // D27-370
  [`POST ${H}/purchasing/dues/credit-notes`]: own("purchasing/supplierDues.ts: DUES_ROLES"),  // D27-372
  [`POST ${H}/purchasing/dues/reverse`]: own("purchasing/supplierDues.ts: DUES_ROLES"),  // D27-372
  /* Release 43 (319): the supplier bill as one document and its return. */
  [`POST ${H}/purchasing/bills`]: own("purchasing/supplierBills.ts: the Store's mayDeliverInto, per store"),
  [`POST ${H}/purchasing/bills/:id/return`]: own("purchasing/supplierBills.ts: the Store's mayDeliverInto"),
  [`POST ${H}/purchasing/documents/:id/undo`]: own("purchasing/supplierBills.ts: the Store's edit roles"),

  /* laundry */
  [`POST ${H}/laundry/price-list`]: LAUNDRY_PRICE_ADD,
  [`POST ${H}/laundry/price-list/:id`]: LAUNDRY_PRICE,
  [`POST ${H}/laundry/dockets`]: LAUNDRY_TAKE,
  [`POST ${H}/laundry/dockets/:id/return`]: LAUNDRY_CHANGE,
  [`POST ${H}/laundry/dockets/:id/cancel`]: LAUNDRY_CANCEL,
  [`POST ${H}/laundry/dockets/:id/charge`]: LAUNDRY_CHARGE,
  [`POST ${H}/laundry/outside/laundries`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/laundries/:id`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/laundries/:id/rates`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/sent`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/sent/:id/cancel`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/sent/:id/back`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/sent/:id/short`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`POST ${H}/laundry/outside/bills`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),

  /* spa */
  [`POST ${H}/spa/treatments`]: own("spa/spa.ts: its own role lists"),
  [`PATCH ${H}/spa/treatments/:id`]: own("spa/spa.ts: its own role lists"),
  [`POST ${H}/spa/therapists`]: own("spa/spa.ts: its own role lists"),
  [`PATCH ${H}/spa/therapists/:id`]: own("spa/spa.ts: its own role lists"),
  [`POST ${H}/spa/appointments`]: own("spa/spa.ts: its own role lists"),
  [`POST ${H}/spa/appointments/:id/cancel`]: own("spa/spa.ts: its own role lists"),
  [`POST ${H}/spa/appointments/:id/close`]: own("spa/spa.ts: its own role lists"),

  /* reputation */
  [`PUT ${H}/reviews/link`]: own("reputation/reputation.ts: its own role lists"),
  [`POST ${H}/reviews/:id/ask`]: own("reputation/reputation.ts: its own role lists"),
  /* Google reviews (D22D-9), behind the hotel's switch. */
  [`PUT ${H}/reviews/google/profile`]: own("reputation/googleReviews.ts: LINK_ROLES"),
  [`PUT ${H}/reviews/google/:reviewId/reply`]: own("reputation/googleReviews.ts: REPLY_ROLES"),
  [`DELETE ${H}/reviews/google/:reviewId/reply`]: own("reputation/googleReviews.ts: REPLY_ROLES"),
};

/* ══════════════════════════════════════════════════════════════════
   WHO MAY READ — EVERY READ ASKS THE ROLE TOO (RO-1, A7; 28 September)

   Until 28 September only Form III and online check-in asked: row security
   answered "which hotel", and nothing answered "which role", so the chef
   read the Manager report, every stay and every bill by address, and the
   owner's rules on money and guests held only because the menu hid the
   screens (QA RO-1 to RO-3; docs/SELLING-IN-INDIA.md A7).

   Now every read the server mounts has a rule, from the same matrix the
   screens use - the resource of the screens that call it, and where several
   screens share one read, any of their resources. A READ MISSING FROM HERE
   IS REFUSED FOR EVERYBODY, as a write is, and api/test/roleGate.test.ts
   names any mounted read that is not here.

   What a read gives is the matrix's own words: a stay is `reservation`, a
   bill `invoice`, money taken `payment`, a guest `customer`, a report
   `report`. The owner's answers of 28 September (D27-140 to D27-147) are
   in the matrix itself; the two that are about FIELDS rather than whole
   reads are WITHHELD, below.
   ══════════════════════════════════════════════════════════════════ */

const see = (resource: Resource | readonly Resource[], what: string, also: readonly Role[] = []) =>
  grant(resource, "view", `Reading ${what}`, also);

const STAYS = see("reservation", "bookings");
const BILLS = see("invoice", "bills");
/* D27-147: the City ledger, Guest ledger and Cashier shift reports are money
   owed and money taken, so they ask `invoice` as a bill does - the revenue
   manager, who keeps `report`, is not let in. D27-145: Company accounts'
   balances the same. */
const MONEY_REPORT = see("invoice", "money owed and taken");
const MONEY = see("payment", "payments and the cash drawer");
const GUESTS = see("customer", "guests");
const REPORTS = see("report", "reports");
/* The Store and equipment reports (phase 3A; the owner's D27-240 R-1): the
   owner, an administrator, the GM, the Inventory Manager and the accountant
   (who hold the Store's export), and the hotel manager and the Viewer. Not
   the kitchen manager, chef or housekeeping (they see the Store, but D27-141
   took reports from them and these carry costs), the revenue manager or
   reception. */
const STORE_REPORTS = grant("stock", "export", "Reading the store's reports", ["hotel_manager", "read_only"]);
/* What we owe suppliers (the owner's D27-370): the accountant, the GM, the
   owner and an administrator - exactly who holds `approve` on `invoice`, held
   equal to purchasing's DUES_ROLES by purchasingGrants.test.ts. Not the
   Inventory Manager, who records the bill but does not pay it. */
const SUPPLIER_DUES = grant("invoice", "approve", "Reading what is owed to suppliers");
const CASH_RECONCILIATION = grant("invoice", "approve", "Reading the cash reconciliation", ["read_only"]);
/* Business activity (release 42, pan-old-soft build 9): the owner, an Admin and
   the GM - the roles holding the console's `setting`, as Scheduled reports. */
const BUSINESS_ACTIVITY = see("setting", "the business activity");
const PRICES = see("rate", "prices");
const SETUP = see("room_config", "the hotel's setup");
const LAUNDRY = see("laundry", "laundry");
/* The restaurant's screens are a grant plus the till by name (pos/nav.ts). */
const TILL_READ = see("payment", "the restaurant's orders", ["pos", "bar"]);
const MENU_READ = see(["menu", "payment"], "the menu", ["pos", "bar"]);
const KOT_READ = see("payment", "the kitchen's KOTs", ["pos", "bar", "chef", "kitchen_manager"]);
/* The Housekeeping board, Work orders and an item's page share these. */
const REPAIRS = see(["room_config", "equipment", "inventory"], "repairs");

export const READ_RULES: Readonly<Record<string, Rule>> = {
  /* ── Every person rostered here: the shell and the room list ── */
  [`GET /api/hotels`]: own("routes/hotels.ts: the hotels this person works at"),
  [`GET ${H}`]: anyone("the property's name and business date, on every screen"),
  [`GET ${H}/modules`]: anyone("which services are on: the menu itself"),
  [`GET ${H}/live`]: anyone("a ping that something changed, with no data in it"),
  [`GET ${H}/rooms`]: anyone("room numbers and their states: nearly every screen"),
  [`GET ${H}/house-now`]: anyone("which rooms are occupied, blocked or empty - no guest"),
  [`GET ${H}/group`]: anyone("the group's name and logo, on every document"),
  [`GET ${H}/gallery`]: anyone("the hotel's photos, public on the guest's page"),
  [`GET ${H}/gallery/:id`]: anyone("one of the hotel's photos, public on the guest's page"),
  [`GET ${H}/property-profile`]: anyone("the property's numbers, texts and child ages"),
  [`GET ${H}/amenities`]: anyone("the amenities list and this hotel's"),
  [`GET ${H}/bank-details`]: own("admin/bankDetails.ts: app.manages_hotel - the hotel's owner, GM or Admin, or a group administrator (D27-215)"),
  [`GET ${H}/tax`]: anyone("the GST rates in use: neither a guest nor money taken"),
  [`GET ${H}/tax/:kind/rate`]: anyone("the GST rate for an amount"),
  [`GET ${H}/tax/room/before-gst`]: anyone("the rate before GST inside an inclusive room rate"),
  [`GET ${H}/till/access`]: anyone("what the till lets this person do"),
  [`GET ${H}/notifications`]: see("notification", "notifications"),
  [`GET /api/admin/overview`]: anyone("counts of people and hotels, under row security"),

  /* ── Bookings and stays ── */
  [`GET ${H}/stays`]: STAYS,
  [`GET ${H}/stays/:id`]: STAYS,
  /* Whether a stay checks in by express, its ID masked (D27-236 3.4): the
     people who check a guest in. */
  [`GET ${H}/stays/:id/express-check-in`]: CHECK_IN,
  /* D27-344: the registration card carries the guest's ID, as Form C does. */
  [`GET ${H}/stays/:id/registration-card`]: GUEST_ID,
  /* The pickers on every desk screen read these (D27-260). */
  [`GET ${H}/lists/:kind`]: anyone("the hotel's lists: segments and ready reasons, offered on the desk's screens"),
  [`GET ${H}/holidays`]: anyone("the hotel's holidays, shaded on the Calendar and Rates"),
  /* Each night's price on the Calendar (D27-271 item 3): whoever opens the
     Calendar, as every night showed the business date's price to before. */
  [`GET ${H}/calendar-prices`]: see("reservation", "the Calendar's prices"),
  [`GET ${H}/vip-levels`]: anyone("the group's VIP levels, offered on a guest"),
  [`GET ${H}/stays/:id/exchangeable`]: STAYS,
  [`GET ${H}/stays/:id/inclusions`]: STAYS,
  [`GET ${H}/stays/:id/guest-marks`]: STAYS,
  /* Release 44: the room amenities given on the stay, without their cost. */
  [`GET ${H}/stays/:id/amenities`]: STAYS,
  [`GET ${H}/stays/:id/keys`]: STAYS,
  /* D27-315: what the Check out step shows a guest leaving early. */
  [`GET ${H}/stays/:id/leaving-early`]: STAYS,
  [`GET ${H}/stays/:id/nights`]: STAYS,
  /* D27-187: View voucher, for the people who may send it. */
  [`GET ${H}/stays/:id/voucher.pdf`]: grant("reservation", "create", "Viewing a booking's voucher"),
  /* D27-348: Settings › Documents' sample voucher - a made-up booking. */
  [`GET ${H}/documents/sample-voucher.pdf`]: see("setting", "the documents' samples"),
  /* The owner, 2 December: the confirmation email's body, for the same sample booking. */
  [`GET ${H}/documents/sample-email.html`]: see("setting", "the documents' samples"),
  [`GET ${H}/inclusions`]: STAYS,
  [`GET ${H}/early-arrival`]: STAYS,
  [`GET ${H}/groups`]: STAYS,
  [`GET ${H}/groups/:id`]: STAYS,
  /* D27-383 item 8: a group's rooming list (and its files), and the waitlist. */
  [`GET ${H}/groups/:id/rooming-list`]: STAYS,
  [`GET ${H}/waitlist`]: STAYS,
  [`GET ${H}/guests/blacklist-warnings`]: STAYS,
  [`GET ${H}/sales-people`]: STAYS,
  [`GET ${H}/room-promotions`]: STAYS,
  /* Lane Q: a GSTIN's name and address, for whoever books (reservations/desk.ts). */
  [`GET ${H}/known-gstin`]: STAYS,
  [`GET ${H}/banquet`]: STAYS,
  [`GET ${H}/banquet/events/:id`]: STAYS,
  [`GET ${H}/banquet/setup`]: see(["reservation", "room_config"], "the banquet halls"),
  [`GET ${H}/tariff`]: see(["reservation", "rate"], "a stay's price"),
  [`GET ${H}/inventory`]: see(["inventory", "reservation"], "availability"),
  [`GET ${H}/booking-sources`]: see(["reservation", "commission"], "booking sources"),
  [`GET ${H}/companies`]: see("company", "companies"),

  /* ── Guests (D25-38 for their ID details; D27-144 for their messages) ── */
  [`GET ${H}/guests`]: GUESTS,
  [`GET ${H}/guests/returning`]: GUESTS,
  [`GET ${H}/crm/guests`]: GUESTS,
  [`GET ${H}/crm/guests/:id`]: GUESTS,
  [`GET ${H}/crm/same-person`]: GUESTS,
  [`GET ${H}/crm/joins`]: GUESTS,
  [`GET ${H}/crm/not-same`]: GUESTS,
  [`GET ${H}/crm/offers-yes`]: GUESTS,
  [`GET ${H}/crm/no-offers`]: GUESTS,
  /* GU-1 (round D): the record Edit guest shows, for those who may correct it
     (customer:edit, as the change itself). */
  [`GET ${H}/guests/:id/record`]: GUEST,
  [`GET ${H}/form-c`]: GUEST_ID,
  [`GET ${H}/reports/c-form`]: GUEST_ID,
  /* D27-382: a companion's ID, as a lead guest's. */
  [`GET ${H}/stays/:id/companions`]: GUEST_ID,
  [`GET ${H}/data-protection-contact`]: own("routes/guestDataContact.ts: whoever works at the hotel; the Settings page reads it"),
  /* The details guests sent from their own page: asked in the route. */
  [`GET ${H}/online-checkin`]: own("routes/guestDoor.ts: DESK_ROLES"),
  [`GET ${H}/online-checkin/messages`]: own("routes/guestDoor.ts: DESK_ROLES"),
  /* The stay's guest page: consent and how many phones (D7-2, D7-3). */
  [`GET ${H}/stays/:id/guest-page`]: own("routes/guestPhones.ts: DESK_ROLES"),
  /* A guest's ID photo itself, and the list of kept ones. */
  [`GET ${H}/online-checkin/id-photos`]: own("routes/guestDoor.ts: KEEPER_ROLES, a narrowing of DESK_ROLES"),
  [`GET ${H}/online-checkin/id-photos/:id`]: own("routes/guestDoor.ts: DESK_ROLES while the details wait, then KEEPER_ROLES"),
  [`GET ${H}/guest-messages`]: own("guest-messaging/messages.ts: VIEW_ROLES, `customer` view (D27-144)"),
  [`GET ${H}/guest-message-settings`]: see("room_config", "the guest messages' switches"),
  [`GET ${H}/email-templates`]: see("room_config", "the hotel's email wording"),
  /* D22D-11: a booking's emails, finished - the guest's name and address. */
  [`GET ${H}/stays/:id/emails`]: see("customer", "a booking's emails"),
  [`GET ${H}/report-emails`]: see("room_config", "who gets the reports by email"),
  [`GET ${H}/report-schedules`]: see("room_config", "the reports sent on a schedule"),
  [`GET ${H}/reports/:key/email`]: own("reports/emails.ts: the report's own read rule (READ_RULES)"),
  [`GET ${H}/reviews`]: own("reputation/reputation.ts: VIEW_ROLES"),
  [`GET ${H}/reviews/google`]: own("reputation/googleReviews.ts: VIEW_ROLES"),
  [`GET ${H}/reviews/google/profiles`]: own("reputation/googleReviews.ts: LINK_ROLES"),
  /* D27-383 item 10: what guests answered after check-out, for the GM. */
  [`GET ${H}/feedback`]: own("reputation/feedback.ts: FEEDBACK_ROLES"),
  /* D27-383 item 10: guests' preferences, where they help - whoever reads
     stays (the lists, the panel, Assign room, the housekeeping board) and the
     till by name, for an in-house guest's allergy on the restaurant's order. */
  [`GET ${H}/guest-preferences`]: see("reservation", "guests' preferences", ["pos", "bar"]),
  [`GET ${H}/guests/:id/preferences`]: see("reservation", "guests' preferences", ["pos", "bar"]),
  /* D27-170: whoever sees guests sees the leads app's leads, read live. */
  [`GET ${H}/leads`]: GUESTS,
  [`GET ${H}/leads/:ref`]: GUESTS,
  [`GET ${H}/leads/:ref/booking`]: GUESTS,
  /* D27-179: the Loyalty screen for whoever sees guests; the member card and
     the month by hotel answer only the owner, an administrator and the GM,
     asked in the database (app.loyalty_card, app.is_crm_manager). */
  [`GET ${H}/loyalty`]: GUESTS,
  [`GET ${H}/loyalty/guests/:id`]: GUESTS,
  [`GET ${H}/loyalty/by-hotel`]: GUESTS,
  /* D27-170 (and D22-17): spend and booked revenue by campaign and source,
     the owner, an administrator and the GM only. */
  [`GET ${H}/marketing/numbers`]: see("marketing", "marketing numbers"),

  /* ── Bills and money (D27-143) ── */
  [`GET ${H}/folios`]: BILLS,
  [`GET ${H}/stays/:id/bill`]: BILLS,
  [`GET ${H}/stays/:id/folio`]: BILLS,
  [`GET ${H}/stays/:id/folios`]: BILLS,
  /* D27-315 B: what may be refunded, and a refund's receipt. */
  [`GET ${H}/stays/:id/refunds`]: BILLS,
  [`GET ${H}/stays/:id/refunds/:postingId`]: BILLS,
  /* FIN-1: an advance's numbered receipt, printed as the refund receipt is. */
  [`GET ${H}/stays/:id/receipts/:postingId`]: BILLS,
  [`GET ${H}/stays/:id/discount`]: BILLS,
  [`GET ${H}/stays/:id/postings`]: BILLS,
  [`GET ${H}/billable`]: BILLS,
  [`GET ${H}/billing-companies`]: BILLS,
  [`GET ${H}/invoices`]: BILLS,
  [`GET ${H}/invoices/:number{.+}`]: BILLS,
  /* Save PDF (the owner, 3 December): the kept copy, else drawn as it is emailed. */
  [`GET ${H}/invoice-pdf/:number{.+}`]: BILLS,
  [`GET ${H}/vat-bills`]: BILLS,
  [`GET ${H}/vat-bills/:number{.+}`]: BILLS,
  [`GET ${H}/invoice-series`]: see(["invoice", "setting"], "the invoice numbers"),
  [`GET ${H}/pos/tickets`]: BILLS,
  [`GET ${H}/pos/outlets`]: see(["payment", "invoice", "setting"], "the restaurant's outlets", ["pos", "bar"]),
  [`GET ${H}/payments`]: MONEY,
  [`GET ${H}/cashier-shift`]: MONEY,
  /* My shift: the same five as its notes (MY_SHIFT_NOTE). */
  [`GET ${H}/my-shift`]: grant("reservation", "create", "Opening My shift"),
  /* D27-191: the owner, an administrator, the GM, the accountant and the Viewer. */
  [`GET ${H}/cash-deposits`]: own("finance/deposits.ts: owner, admin, GM, accountant, viewer"),
  /* 330: the card reconciliation, as Cash deposits; the machines, whoever takes a card. */
  [`GET ${H}/card-reconciliation`]: own("finance/cardMachines.ts: owner, admin, GM, accountant, viewer"),
  [`GET ${H}/card-machines`]: see(["payment", "invoice", "setting"], "the card machines", ["pos", "bar"]),
  /* What companies paid: whoever reads Company accounts (D27-145, `invoice`). */
  [`GET ${H}/company-payments`]: see("invoice", "what companies paid"),
  [`GET ${H}/btc`]: see("invoice", "the bills sent to companies"),
  [`GET ${H}/payment-methods`]: see("setting", "the money settings"),
  [`GET ${H}/petty-cash-rules`]: see("setting", "the money settings"),
  [`GET ${H}/discount-rules`]: see("setting", "the money settings"),
  [`GET ${H}/extra-charges`]: see("setting", "the money settings"),
  [`GET ${H}/discounts`]: see("setting", "the money settings"),
  [`GET ${H}/commission`]: see("setting", "the money settings"),
  [`GET ${H}/accounting/:file{day-book(?:\\.xlsx)?}`]: own("accounting/routes.ts: MAY_EXPORT (D27-122)"),
  [`GET ${H}/accounting/tally-ledgers`]: own("accounting/routes.ts: MAY_EXPORT (D27-382)"),
  [`GET ${H}/accounting/:file{tally-(?:prime|erp9)\\.xml}`]: own("accounting/routes.ts: MAY_EXPORT (D27-382)"),

  /* ── Reports ── */
  /* The Dashboard's Due out tile: what departing guests still owe (D27-243). */
  [`GET ${H}/due-out`]: MONEY_REPORT,
  [`GET ${H}/reports/manager`]: REPORTS,
  [`GET ${H}/reports/night-audit`]: REPORTS,
  [`GET ${H}/reports/no-show`]: REPORTS,
  [`GET ${H}/reports/day-use`]: REPORTS,  // D7-1: the no-show report's rule
  [`GET ${H}/reports/monthly-occupancy`]: REPORTS,
  [`GET ${H}/reports/monthly-statistics`]: REPORTS,
  [`GET ${H}/reports/yearly-statistics`]: REPORTS,
  [`GET ${H}/reports/lodging-tax`]: REPORTS,
  [`GET ${H}/reports/voids`]: REPORTS,  // D27-370: the night audit report's rule, which prints the same voids
  /* 16 November: the restaurant's NC bills (the night audit report prints them
     too) and each item sold (the Manager report's categories, item by item). */
  [`GET ${H}/reports/nc-bills`]: REPORTS,
  [`GET ${H}/reports/item-sales`]: REPORTS,
  [`GET ${H}/reports/business-activity`]: BUSINESS_ACTIVITY,
  [`GET ${H}/reports/stock-on-hand`]: STORE_REPORTS,
  [`GET ${H}/reports/bar-stock`]: STORE_REPORTS,  // D27-354
  [`GET ${H}/reports/flr-daily`]: STORE_REPORTS,  // D27-361
  [`GET ${H}/reports/flr-monthly`]: STORE_REPORTS,  // D27-361
  [`GET ${H}/reports/stock-movements`]: STORE_REPORTS,
  [`GET ${H}/reports/stock-consumption`]: STORE_REPORTS,
  [`GET ${H}/reports/stock-wastage`]: STORE_REPORTS,
  [`GET ${H}/reports/stock-count-differences`]: STORE_REPORTS,
  [`GET ${H}/reports/stock-dead`]: STORE_REPORTS,
  [`GET ${H}/reports/stock-cover`]: STORE_REPORTS,
  [`GET ${H}/reports/supplier-spend`]: STORE_REPORTS,
  [`GET ${H}/reports/supplier-dues`]: SUPPLIER_DUES,  // D27-370
  [`GET ${H}/reports/tds`]: SUPPLIER_DUES,  // D27-372
  [`GET ${H}/reports/supplier-statement`]: SUPPLIER_DUES,  // D27-372
  [`GET ${H}/reports/equipment`]: STORE_REPORTS,
  [`GET ${H}/reports/gst-sales`]: REPORTS,
  [`GET ${H}/reports/city-ledger`]: MONEY_REPORT,
  [`GET ${H}/reports/guest-ledger`]: MONEY_REPORT,
  [`GET ${H}/reports/cashier-shift`]: MONEY_REPORT,
  /* The petty cash book (D27-370): money paid out, read as Cashier shift is. */
  [`GET ${H}/reports/petty-cash`]: MONEY_REPORT,
  /* The cash reconciliation (the owner, 2 December): read by who reads Cash
     deposits (finance/deposits.ts SEE) - `approve` on `invoice` is the owner,
     an administrator, the GM and the accountant; the Viewer by name, as there. */
  [`GET ${H}/reports/cash-reconciliation`]: CASH_RECONCILIATION,
  [`GET ${H}/reports/balances-by-source`]: MONEY_REPORT,
  /* D27-383: money owed by age and a statement of account, read as Company
     accounts is (D27-145); GST on advances is money taken, the same. */
  [`GET ${H}/reports/dues-by-age`]: MONEY_REPORT,
  [`GET ${H}/reports/company-statement`]: MONEY_REPORT,
  [`GET ${H}/reports/gst-advances`]: MONEY_REPORT,
  /* Commission owed: whoever holds `commission` - the booking sources' own grant
     (the revenue manager keeps it, D27-145), not reception. */
  [`GET ${H}/reports/commission`]: see("commission", "commission owed"),
  /* GSTR-1, read as the GST sales register it is made from; the file is a download. */
  [`GET ${H}/reports/gstr-1`]: REPORTS,
  [`GET ${H}/reports/gstr-1.json`]: grant("report", "export", "Downloading the GSTR-1 file"),
  /* The GST on purchase bills: the readers of what is owed to suppliers (D27-370). */
  [`GET ${H}/reports/input-tax-credit`]: SUPPLIER_DUES,
  [`GET ${H}/reports/:file{[a-z0-9-]+\\.(?:pdf|xlsx|csv)}`]: own("routes/reportFiles.ts: REPORT_EXPORTERS, and `invoice` for the money reports"),
  /* Several properties in one report (D27-383 item 6): no hotel in the address,
     so the route asks each property's own report rule (READ_RULES above) itself. */
  [`GET /api/group/reports/:file{[a-z0-9-]+\\.(?:pdf|xlsx|csv)}`]: own("reports/group.ts: each property's report rule, and `report` export"),
  [`GET /api/group/reports/:key`]: own("reports/group.ts: each property's report rule"),
  /* One price change across properties (D27-383 item 6): each property's PUT pricing/base rule. */
  [`GET /api/group/rate-change`]: own("inventory/groupRates.ts: each property's price rule"),
  [`GET ${H}/statistics/daily`]: see(["report", "rate"], "occupancy and ADR"),
  [`GET ${H}/statistics/period`]: see(["report", "rate"], "occupancy and ADR"),
  [`GET ${H}/statistics/snapshot`]: see(["report", "rate"], "occupancy and ADR"),
  [`GET ${H}/revenue/pickup`]: PRICES,
  [`GET ${H}/revenue/suggestions`]: PRICES,
  [`GET ${H}/revenue/rules`]: see("room_config", "the pricing rules"),
  /* Rivals' prices beside revenue management's suggestions (D27-270): the
     people who see prices; the switch, the people who set the hotel up. */
  [`GET ${H}/market-rates`]: PRICES,
  [`GET ${H}/market-rates/switch`]: see("room_config", "the rivals' prices switch"),
  [`GET ${H}/market-rates/rivals`]: see("room_config", "the chosen rivals"),
  [`GET ${H}/market-rates/per-ota`]: PRICES,
  [`GET ${H}/market-rates/tripadvisor/hotels`]: see("room_config", "TripAdvisor's hotels in your area"),
  [`GET ${H}/market-rates/tripadvisor/five`]: see("room_config", "TripAdvisor's hotels in your area"),
  [`GET ${H}/night-audit`]: REPORTS,
  [`GET ${H}/night-audit/runs`]: REPORTS,
  [`GET ${H}/night-audit/days/:date/charges`]: REPORTS,
  [`GET ${H}/night-audit/undos`]: REPORTS,
  [`GET ${H}/night-audit/undo`]: UNDO_DAY,
  [`GET ${H}/night-audit/automatic`]: see("room_config", "the night audit's automatic steps"),

  /* ── Rooms, rates and setup ── */
  [`GET ${H}/pricing`]: PRICES,
  [`GET ${H}/plan-settings`]: PRICES,
  [`GET ${H}/rates`]: PRICES,
  [`GET ${H}/rate-grid`]: PRICES,
  [`GET ${H}/rate-plans`]: PRICES,
  [`GET ${H}/cancellation-policies`]: PRICES,
  [`GET ${H}/room-types`]: see(["room_config", "rate", "reservation"], "room types"),
  [`GET ${H}/room-setup`]: SETUP,
  [`GET ${H}/room-types/:id/photos`]: SETUP,
  [`GET ${H}/room-types/:id/photos/:photoId`]: SETUP,
  [`GET ${H}/room-types/:id/amenities`]: SETUP,
  [`GET ${H}/commissioning`]: SETUP,
  /* D27-311: the wizard is the owner's, an administrator's and the GM's - `setting`. */
  [`GET ${H}/setup`]: see("setting", "the hotel's setup steps"),
  /* Backfill data (D27-398): the owner, an administrator, the GM and the accountant. */
  [`GET ${H}/backfill`]: BACKFILL_READ,
  /* D27-383 item 7: what was brought in from an old system. */
  [`GET ${H}/imports`]: own("admin/oldSystem.ts: the owner or an administrator (app.imports_old_data)"),
  [`GET ${H}/import-templates/:kind`]: anyone("a blank template: headings and one example row, no hotel's data"),
  [`GET ${H}/till/setup`]: SETUP,
  [`GET ${H}/table-bookings/hours`]: SETUP,
  [`GET ${H}/housekeepers`]: see("inventory", "who cleans which room"),
  [`GET ${H}/housekeeping/assignments`]: see("inventory", "who cleans which room"),
  [`GET ${H}/work-orders`]: REPAIRS,
  [`GET ${H}/repairable-equipment`]: REPAIRS,
  [`GET ${H}/checklists`]: see("inventory", "the housekeeping checklists"),
  [`GET ${H}/housekeeping/checklist-runs`]: see("inventory", "a room's checklists"),
  [`GET ${H}/minibar`]: see(["reservation", "invoice"], "the minibar"),
  [`GET ${H}/room-amenities`]: own("housekeeping/amenities.ts: AMENITY_GIVERS"),
  [`GET ${H}/requests`]: own("guest-services/requests.ts: teamsFor"),
  [`GET ${H}/wake-up-calls`]: own("guest-services/wakeAndLost.ts: DESK"),
  [`GET ${H}/lost-property`]: own("guest-services/wakeAndLost.ts: LOST_LOGGERS"),

  /* ── The restaurant ── */
  [`GET ${H}/till/menu`]: MENU_READ,
  [`GET ${H}/till/menu/addon-groups`]: MENU_READ,
  [`GET ${H}/till/numbered-addons`]: MENU_READ,
  [`GET ${H}/till/custom-addons-used`]: MENU_READ,
  [`GET ${H}/till/promotions`]: MENU_READ,
  [`GET ${H}/till/orders`]: TILL_READ,
  [`GET ${H}/till/guest-orders`]: TILL_READ,  // in-room dining, D27-224
  [`GET ${H}/till/orders/:id`]: TILL_READ,
  /* An earlier day's bill, to print again (20 Oct). */
  [`GET ${H}/till/bills`]: TILL_READ,
  [`GET ${H}/till/reprints`]: TILL_READ,  // 328, the Duplicate prints report
  /* Each dish's cost and margin (D27-383 item 9): the owner, an administrator
     or the GM - `approve` on a booking is exactly those three; costs are not
     the kitchen's (D27-141). */
  [`GET ${H}/till/dish-profit`]: grant("reservation", "approve", "Reading each dish's cost and margin"),
  /* The docket and the KOT printer: the kitchen too, which prints them. */
  [`GET ${H}/till/orders/:id/kot/:no`]: KOT_READ,
  [`GET ${H}/till/kot-setup`]: KOT_READ,
  /* The owner's allowance: its setting and this month's bills; what a bill would be (D27-366). */
  [`GET ${H}/till/owner-allowance`]: TILL_READ,
  [`GET ${H}/till/orders/:id/owner-allowance`]: own("pos/ownerAllowance.ts: ALLOWANCE_SETTLERS"),
  [`GET ${H}/till/floor`]: TILL_READ,
  [`GET ${H}/table-bookings`]: TILL_READ,
  [`GET ${H}/till/rooms`]: TILL_READ,
  [`GET ${H}/till/waiters`]: TILL_READ,
  [`GET ${H}/banquet/attachable`]: TILL_READ,
  [`GET ${H}/till/day-end`]: see("payment", "the restaurant's day", ["pos", "bar", "kitchen_manager"]),
  /* A paid-out's photo (D27-370): who sees the drawer or the tin it came
     out of, and who reads the Petty cash report (MONEY_REPORT's `invoice`). */
  [`GET ${H}/till/day-end/movements/:id/photo`]:
    see(["payment", "invoice"], "a paid-out's photo", ["pos", "bar", "kitchen_manager"]),
  [`GET ${H}/cashier-shift/movements/:id/photo`]: see(["payment", "invoice"], "a paid-out's photo"),
  [`GET ${H}/kitchen`]: see("payment", "the kitchen's queue", ["chef", "kitchen_manager"]),

  /* ── Store, equipment, purchasing, places ── */
  [`GET ${H}/stores`]: own("stores/stockGrants.ts: mayStock"),
  [`GET ${H}/bar/pours`]: own("stores/stockGrants.ts: STOCK_ROLES.view + BAR_KEEPERS"),
  [`GET ${H}/bar/sheet`]: own("stores/stockGrants.ts: STOCK_ROLES.view + BAR_KEEPERS"),  // D27-354
  [`GET ${H}/bar/requests`]: own("stores/stockGrants.ts: STOCK_ROLES.view + BAR_KEEPERS"),  // D27-361
  [`GET ${H}/kitchen-stock/sheet`]: own("stores/stockGrants.ts: STOCK_ROLES.view"),  // D27-373
  [`GET ${H}/kitchen-stock/recipes`]: own("stores/stockGrants.ts: STOCK_ROLES.view"),  // D27-374
  [`GET ${H}/stores/items/:id/movements`]: own("stores/stockGrants.ts: mayStock"),
  [`GET ${H}/stores/days`]: own("stores/stockGrants.ts: mayStock"),
  [`GET ${H}/stores/deliveries/:id/photo`]: own("stores/stockGrants.ts: mayStock"),  // 5 Dec
  /* Release 43 (319, 320). */
  [`GET ${H}/stores/documents/:id`]: own("stores/documents.ts: mayStock view, or may ask"),
  [`GET ${H}/stores/asks`]: own("stores/documents.ts: mayStock view, or may ask"),
  [`GET ${H}/stores/askers`]: own("stores/documents.ts: mayStock view, or may ask"),
  [`GET ${H}/stores/register`]: own("stores/documents.ts: mayStock view"),
  [`GET ${H}/stores/items/:id/ledger`]: own("stores/documents.ts: mayStock view"),
  [`GET ${H}/stores/day-book`]: own("stores/documents.ts: mayStock view"),
  [`GET ${H}/equipment`]: own("equipment/grants.ts"),
  [`GET ${H}/equipment/items/:id`]: own("equipment/grants.ts"),
  [`GET ${H}/equipment/export`]: own("equipment/grants.ts"),
  [`GET ${H}/equipment/options`]: own("equipment/grants.ts"),
  [`GET ${H}/purchasing`]: own("purchasing/purchasingGrants.ts: VIEW_ROLES"),
  [`GET ${H}/purchasing/requests/:id`]: own("purchasing/purchasingGrants.ts: VIEW_ROLES"),
  [`GET ${H}/purchasing/requesters`]: own("purchasing/purchasingGrants.ts: VIEW_ROLES"),
  [`GET ${H}/purchasing/dues`]: own("purchasing/supplierDues.ts: DUES_ROLES"),  // D27-370
  [`GET ${H}/purchasing/bill-form`]: own("purchasing/supplierBills.ts: VIEW_ROLES"),  // release 43
  [`GET ${H}/purchasing/register`]: own("purchasing/supplierBills.ts: VIEW_ROLES"),  // release 43
  [`GET ${H}/bar/purchases`]: own("purchasing/purchasingGrants.ts: BAR_VIEW"),
  [`GET ${H}/bar/purchases/:id/photo`]: own("purchasing/purchasingGrants.ts: BAR_VIEW"),
  [`GET ${H}/bar/drinks`]: own("purchasing/purchasingGrants.ts: BAR_VIEW"),
  [`GET ${H}/purchasing/orders/:file{[0-9a-f-]+\\.pdf}`]: own("purchasing/purchasingGrants.ts: VIEW_ROLES"),
  /* D17-1: anybody rostered may read them (api/test/places.test.ts); a
     place or a supplier is neither a guest nor money. */
  [`GET ${H}/places`]: anyone("places and suppliers, which several screens pick from"),
  [`GET ${H}/approvals`]: see(["notification", "equipment", "purchasing"], "approvals"),
  [`GET ${H}/approval-rules`]: see("setting", "who approves what"),
  [`GET ${H}/attachments`]: see(["purchasing", "equipment", "room_config"], "attached files"),
  [`GET ${H}/attachments/:id/file`]: see(["purchasing", "equipment", "room_config"], "attached files"),
  /* n8n's queue of bills to copy: an integration's. */
  [`GET ${H}/attachments/awaiting-mirror`]: see("integration", "the files waiting to be copied"),

  /* ── Laundry and spa ── */
  [`GET ${H}/laundry/dockets`]: LAUNDRY,
  [`GET ${H}/laundry/dockets/:id`]: LAUNDRY,
  [`GET ${H}/laundry/price-list`]: LAUNDRY,
  [`GET ${H}/laundry/outside/laundries`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/sent`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/sent/:id`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/pending`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/report`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/unbilled`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/bills`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/laundry/outside/bills/:id`]: own("laundry/outside.ts: LINEN_ROLES - housekeeping and its managers"),
  [`GET ${H}/spa`]: own("spa/spa.ts: SPA_READ_ROLES"),
  [`GET ${H}/spa/treatments`]: own("spa/spa.ts: SPA_READ_ROLES"),
  [`GET ${H}/spa/therapists`]: own("spa/spa.ts: SPA_READ_ROLES"),

  /* ── Channel manager ── */
  [`GET /api/channel-manager/su`]: own("channel-manager/connection.ts: maySetUpSu"),
  [`GET ${H}/channel-manager/content`]: own("channel-manager/access.ts"),
  [`GET ${H}/channel-manager/availability`]: own("channel-manager/access.ts"),
  [`GET ${H}/channel-manager/bookings`]: own("channel-manager/access.ts"),

  /* ── CRS bridge: the bookings the CRS sold, read as bookings are (D27-168) ── */
  [`GET ${H}/crs/bookings`]: STAYS,
  [`GET ${H}/crs/setup`]: own("crs/setup.ts: the owner and an administrator (D27-171)"),

  /* ── Contracts (D27-184): whoever reads companies (C-6); the quote as the
     calendar's price is read, by whoever books or prices ── */
  [`GET ${H}/company-records`]: see("company", "companies"),
  [`GET ${H}/companies/:id/contracts`]: see("company", "companies"),
  [`GET ${H}/contract-price`]: see(["reservation", "rate"], "a stay's price"),
  /* An allotment (267): whoever reads companies, or books from it. */
  [`GET ${H}/allotments/:id`]: see(["company", "reservation"], "an allotment"),

  /* ── Administration ── */
  [`GET /api/admin/hotels`]: own("admin/admin.ts: a group administrator"),
  [`GET /api/admin/hotels/:code`]: own("admin/admin.ts: app.require_hotel_admin"),
  /* D27-342: whether the full reset is the signed-in person's, and its dry run - theirs only. */
  [`GET /api/admin/owner-reset`]: own("admin/ownerReset.ts: says only whether it is yours"),
  [`GET /api/admin/hotels/:code/owner-reset`]: own("admin/ownerReset.ts: only the e-mail RESET_OWNER_EMAIL names (D27-342)"),
  [`GET /api/admin/staff`]: own("admin/admin.ts: row security on staff, app.may_manage_person"),
  /* D27-243 5.4, D27-245 Q-B: the owner anybody's, an Admin their hotel's people. */
  [`GET /api/admin/staff/:id/sign-ins`]: own("admin/admin.ts: app.devices_of (195)"),
  /* 304: the person's own, or whoever manages them (and row security). */
  [`GET /api/admin/staff/:id/record`]: own("admin/staffRecord.ts: themselves or app.manages_person, and 304's row policies"),
  [`GET /api/admin/staff/:id/record/:kind`]: own("admin/staffRecord.ts: themselves or app.manages_person, and 304's row policies"),
  /* D27-245: a person's own "set a longer password" check. */
  [`GET /api/me/password`]: SELF,
  /* D27-396: where the signed-in person stands with two-step sign-in. */
  [`GET /api/me/two-step`]: SELF,
  [`GET ${H}/staff`]: see("user", "the staff list"),
  [`GET ${H}/audit-log`]: own("admin/adminLists.ts: mayRead"),
  /* D27-243 5.1, D27-245: the hotel's to owner/Admin/GM; scope=group to owner/Admin. */
  [`GET ${H}/activity`]: own("admin/activity.ts: mayRead, and maySeeGroupActivity for the group"),
  [`GET ${H}/settings`]: own("admin/adminLists.ts: mayRead"),
  /* QA AD-1: what this server has set up, for whoever holds `integration`. */
  [`GET ${H}/integrations`]: see("integration", "the integrations"),
  /* D27-91: the server's health, for the owner and an administrator. */
  [`GET ${H}/system-health`]: SYSTEM_HEALTH,
  /* D27-276: every outside connection's health, for the console's three
     (`setting`: the owner, an administrator, the GM). */
  [`GET ${H}/connections-health`]: see("setting", "the connections' health"),
};

/* ── What a read withholds (D27-143) ─────────────────────────────────
   The owner's answer for the roles that read bookings but not bills or
   guests (the revenue manager, housekeeping, the kitchen manager, the till):
   they still see bookings, rooms and dates, but a guest's phone and email
   come back blank and a group's balances are not sent. The route answers as
   it always did; the gate blanks these keys, at any depth, for a role
   without `view` on `unless`. Null, not absent: null is what these fields
   already say when there is nothing to show. */
export const WITHHELD: Readonly<Record<string, { keys: readonly string[]; unless: Resource }>> = {
  [`GET ${H}/stays`]: { keys: ["phone", "email"], unless: "customer" },
  [`GET ${H}/stays/:id`]: { keys: ["phone", "email"], unless: "customer" },
  [`GET ${H}/groups`]: { keys: ["masterBalance", "guestBalance"], unless: "invoice" },
  [`GET ${H}/groups/:id`]: { keys: ["balance", "guestBalance", "master"], unless: "invoice" },
  /* D27-383 item 8: a guest's phone on the rooming list and the waitlist;
     the organiser's email too (D14-34). */
  [`GET ${H}/groups/:id/rooming-list`]: { keys: ["phone", "email"], unless: "customer" },
  [`GET ${H}/waitlist`]: { keys: ["phone"], unless: "customer" },
  /* A function's bill (round E, BQ-1): with no folioId the page draws no
     Bill card at all (banquet/pages/BanquetEvent.tsx). */
  [`GET ${H}/banquet/events/:id`]: { keys: ["folioId", "bill", "invoice"], unless: "invoice" },
};

const blank = (value: unknown, keys: readonly string[]): unknown =>
  Array.isArray(value) ? value.map((v) => blank(v, keys))
    : value !== null && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([k, v]) =>
        [k, keys.includes(k) ? null : blank(v, keys)]))
      : value;

/** The prefixes server.ts lets through with no person behind them. */
export const DOORS = ["/api/guest", "/api/pos", "/api/channel", "/api/ota-reader", "/api/sign-in"] as const;

export const isDoor = (path: string): boolean =>
  DOORS.some((door) => path === door || path.startsWith(`${door}/`));

/* ── The sentence ──────────────────────────────────────────────────── */

/* How each role is named when a refusal says who may. The equipment
   register's words (equipment/grants.ts), which the owner has read. */
const WHO: Readonly<Record<Role, string>> = {
  owner: "the owner",
  admin: "an administrator",
  gm: "the general manager",
  hotel_manager: "the hotel manager",
  revenue_manager: "the revenue manager",
  front_desk: "reception",
  housekeeping: "housekeeping",
  kitchen_manager: "the kitchen manager",
  chef: "a chef",
  pos: "a waiter",
  bar: "a bar person",
  stores: "the Inventory Manager",
  finance: "the accountant",
  read_only: "a viewer",
  automation: "an automation account",
};

/** May this role do what the rule says? */
export function allows(rule: Rule, role: Role): boolean {
  switch (rule.kind) {
    case "grant":
      return ([] as Resource[]).concat(rule.resource).some((r) => can(role, rule.action, r))
        || rule.also.includes(role);
    case "own": case "self": case "anyone": return true;
  }
}

/** The people a rule lets in, in the matrix's order. Never the automation account. */
export const whoMay = (rule: Rule): Role[] =>
  ROLES.filter((role) => role !== "automation" && allows(rule, role));

const list = (names: string[]): string =>
  names.length <= 1 ? names.join("")
    : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

/** What a refused person reads: what they tried, and whom to ask. */
export function refusalFor(rule: Rule): string {
  if (rule.kind !== "grant") return "";
  return `${rule.doing} is for ${list(whoMay(rule).map((r) => WHO[r]))}. Ask one of them.`;
}

export const UNMAPPED =
  "Nobody has been given this yet. Ask the owner which roles may do it.";

const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/* ── The gate ──────────────────────────────────────────────────────── */

export const roleGate: MiddlewareHandler<{ Variables: { subject: string } }> = async (c, next) => {
  /* HEAD is answered by the GET route (Hono), so it is gated as the GET it is:
     otherwise a refused person could learn from the status whether a read
     would succeed (the pre-launch review, 1 October). */
  const method = c.req.method === "HEAD" ? "GET" : c.req.method;
  const write = WRITES.has(method);
  if (!write && method !== "GET") return next();

  /* The route that will answer: the first one matched for this method. Hono
     lists middleware too (method ALL), which is why the method is compared. */
  const route = matchedRoutes(c).find((r) => r.method === method);
  if (!route || isDoor(route.path)) return next();

  const key = `${route.method} ${route.path}`;
  const rule = write ? WRITE_RULES[key] : READ_RULES[key];
  /* A read nobody mapped is refused too, since 28 September (RO-1). */
  if (!rule) return c.json({ ok: false, reason: UNMAPPED }, 403);
  if (rule.kind !== "grant") return next();

  /* Every grant rule is a /api/hotels/:code route (the guard test
     holds them to it), so the fourth segment is the hotel. */
  const code = decodeURIComponent(c.req.path.split("/")[3] ?? "").toUpperCase();
  const role = await withSession(c.get("subject"), async (client, session) => {
    if (session.isGroupAdmin) return "owner";
    const { rows } = await client.query<{ role: string }>(
      `select sh.role from staff_hotels sh
         join hotels h on h.id = sh.hotel_id
        where sh.staff_id = $1 and h.code = $2`,
      [session.staffId, code]);
    return rows[0]?.role ?? null;
  });

  /* Not rostered here, or no such hotel: the route says "No such property",
     as it always has. */
  if (role === null) return next();
  if (!allows(rule, role as Role)) return c.json({ ok: false, reason: refusalFor(rule) }, 403);

  const withheld = write ? undefined : WITHHELD[key];
  if (!withheld || can(role as Role, "view", withheld.unless)) return next();
  await next();
  if (!c.res.headers.get("content-type")?.includes("application/json")) return;
  const { status } = c.res;
  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  const body = blank(await c.res.json(), withheld.keys);
  /* Undefined first: Hono copies the old response's headers onto a new
     one, and the old content-length would cut the new body short. */
  c.res = undefined;
  c.res = new Response(JSON.stringify(body), { status, headers });
};
