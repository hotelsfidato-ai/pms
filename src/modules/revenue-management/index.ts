/* The front door of the Revenue management service - the only file another
   service may import (src/test/boundaries.test.ts).

   It shows and it suggests, and since D7-4 it changes a price in ONE way:
   a person's Approve, through its own approve route, inside the floor and
   ceiling. `neverWritesARate.test.ts` reads this whole folder and refuses
   any other write.

   Its screens and its menu entry are registered by `nav.ts` and
   `routes.tsx`, which the core reads directly. The door carries the words
   it puts on a date and the figures behind them, and (lane RD) the
   suggestions and the approve the Rates calendar shows. */
export {
  suggest, temperOf, softestFirst, datesAhead, aheadBy, comparable,
  THRESHOLDS,
} from "./logic/outlook";
export type { OutlookDay, DateAhead, Suggestion, Temper, Pace } from "./logic/outlook";
/* Pickup and the week-ago column of pace (RM-1, built 19 September once
   the reports door exported the `stay_nights` rule). `counted` and
   `whyNoPickup` travel with the figures on purpose: a reader who takes
   the numbers without the rule that says when they are a dash would
   print a nought where this service refuses to. */
export {
  pickupOn, counted, windowOpens, onTheBooksAWeekAgo, whyNoPickup, WINDOWS,
} from "./logic/pickup";
export type { Pickup, PickupNight, Picked, Window } from "./logic/pickup";
export { getOutlook, getPace, getPickup, WINDOW_NIGHTS } from "./data/outlook";
export type { Outlook } from "./data/outlook";
/* Suggested rates live inside the Rates calendar (lane RD, 11 December, the
   owner's yes): the inventory service reads them, and the one approve, through
   here. The write is still this service's own route and nobody else's. */
export { getSuggestions, setBounds, approveRate, approveNights } from "./data/suggestions";
export type { Suggestions, SuggestedNight } from "./data/suggestions";
export { NearbyHotelsThatCount, ApprovedRates } from "./pages/SuggestedRates";
