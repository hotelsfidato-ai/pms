/* ══════════════════════════════════════════════════════════════════
   THE MODULES A HOTEL SWITCHES ON OR OFF - their names, what each does,
   and where each sits on Settings → Modules (the owner, 2 December;
   regrouped by module in r40)

   One list for the screen: the Modules page draws it, and a page whose
   module is off names it from here ("This hotel does not use Minibar").
   The server's list of what may be switched is `SWITCHABLE` (api/src/
   modules/admin/moduleSwitches.ts); `api/test/modules/admin/
   modulesPerHotel.test.ts` imports this file and fails if one of those
   has no place here, or if the server names one differently.

   The notes of the modules switched before 2 December are their old words,
   which the manual quotes. Relative imports only (none yet): the API's
   test reads this file.
   `onlineCheckIn` is not a module row: it is a guest message's switch
   (guest_message_settings, 282) and saves through its own route.
   ══════════════════════════════════════════════════════════════════ */

export interface ModuleLine {
  /** The module's key, as SWITCHABLE has it; "online_checkin" is the message switch. */
  module: string;
  label: string;
  /** One line: what it does, and what off means. */
  note: string;
}

export const ONLINE_CHECKIN = "online_checkin";

/* Grouped by the modules of the menu (r40, 9 December); Booking page is New booking's own sections. */
export const MODULE_GROUPS: readonly { title: string; line: string; modules: readonly ModuleLine[] }[] = [
  {
    title: "Front office",
    line: "The desk's extras.",
    modules: [
      { module: ONLINE_CHECKIN, label: "Online check-in",
        note: "Guests fill in their details and ID before they arrive. Off, no check-in link goes and the desk shows none." },
      { module: "lost_property", label: "Lost property",
        note: "What was found, where it is kept, and to whom it went back. Off, the screen goes and the API refuses it." },
      { module: "guest_requests", label: "Guest requests",
        note: "Towels, room service, something broken - each to the team that does it. Off, the screen goes and the API refuses it." },
    ],
  },
  {
    title: "Housekeeping",
    line: "Rooms, repairs and laundry.",
    modules: [
      { module: "minibar", label: "Minibar",
        note: "What was taken from a room's minibar, charged to the stay. Off, the screen and the board's Minibar go." },
      { module: "wake_up_calls", label: "Wake-up calls",
        note: "The desk sets them; guests ask from their own page. Off, the screen goes and the guest's page offers none." },
      { module: "work_orders", label: "Work orders",
        note: "Repairs and maintenance, from reported to done. Off, the screen goes and the API refuses it." },
      { module: "checklists", label: "Checklists",
        note: "A room's cleaning and inspection ticked item by item. Off, rooms are marked by a tap again." },
      { module: "laundry", label: "Laundry",
        note: "A guest's laundry, charged to their room, and the hotel's own linen " +
          "going out and coming back. Off means the screens go and the API refuses them." },
    ],
  },
  {
    title: "Restaurant and bar",
    line: "The till, the bar and who may use them.",
    modules: [
      { module: "pos", label: "Point of sale",
        note: "The till, the kitchen pass and the menu. Turning it off also " +
          "stops an outside till posting bills to this property." },
      { module: "alcohol", label: "Serves alcohol",
        note: "Alcohol on the menu, taxed as VAT rather than GST: its own rate on " +
          "the tax card, and one VAT line on the bill. Off means no menu section " +
          "can sell it and the till refuses it." },
      { module: "bar_stock", label: "Bar stock",
        note: "The bar's store and counter, their counts, the counter's requests, the bar bills and the FLR " +
          "registers; every KOT takes its drinks off the counter and the night audit waits for the count. " +
          "Off means those screens go, the API refuses them, KOTs take nothing and the night audit does not wait." },
      { module: "reception_pos", label: "Reception can use the POS",
        note: "Reception staff take, bill and settle orders at the till. Off " +
          "hides the point of sale from Reception and the API refuses them; " +
          "every other role is unaffected." },
    ],
  },
  {
    title: "Revenue",
    line: "Selling rooms on other sites.",
    modules: [
      { module: "channel_manager", label: "Channel manager",
        note: "Rooms, rates and bookings shared with Booking.com, Agoda and the " +
          "other sites through SU. Off means this property sends them nothing " +
          "and takes no booking from them." },
    ],
  },
  {
    title: "Sales and guests",
    line: "Bringing guests back.",
    modules: [
      { module: "loyalty", label: "Loyalty",
        note: "Members earn points on their stays here and use them on their room " +
          "charges. Off means nobody joins, earns or uses points at this property." },
      { module: "feedback_survey", label: "Feedback survey",
        note: "After check-out the guest's own page asks for scores out of 5 and a comment, once a stay, " +
          "and a review request carries the link. Off means nobody is asked." },
      { module: "google_reviews", label: "Google reviews",
        note: "Off until you turn it on. On, Reviews shows this hotel's Google reviews as Google sends them, and the " +
          "owner, an Admin or the GM can reply. Off, Reviews is as before and nothing is read from Google." },
    ],
  },
  {
    title: "Banquet",
    line: "Halls and events.",
    modules: [
      { module: "banquet", label: "Banquet hall",
        note: "The diary, the halls and their packages. A hall cannot be sold " +
          "twice for the same session. Off means those screens go and the API " +
          "refuses them." },
    ],
  },
  {
    title: "Spa",
    line: "Treatments.",
    modules: [
      { module: "spa", label: "Spa",
        note: "Treatments, the day's diary, and each one charged to the guest's " +
          "room. Off means the screens go and the API refuses them." },
    ],
  },
  {
    title: "Booking page",
    line: "The sections that fold open on New booking.",
    modules: [
      { module: "booking_company", label: "Company section",
        note: "Bill a booking to a company, with its GSTIN; and the guest's own company name, GSTIN and address. " +
          "Off, every new booking is billed to the guest and those three fields are not shown." },
      { module: "booking_notes", label: "Notes section",
        note: "A note kept on the booking. Off, New booking does not show the section." },
      { module: "group_bookings", label: "Group bookings",
        note: "Off until you turn it on. On, New booking offers Group booking: many rooms held without " +
          "guests' names, named, given rooms and checked in on the group's own page. Off, New booking is as before." },
    ],
  },
];

/** A module's name, for "This hotel does not use …". */
export const moduleName = (module: string): string | undefined =>
  MODULE_GROUPS.flatMap((g) => g.modules).find((m) => m.module === module)?.label;
