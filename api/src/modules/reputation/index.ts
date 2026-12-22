import type { Mount } from "../../mount.ts";
import { reputation } from "./reputation.ts";
import { feedback } from "./feedback.ts";
import { googleReviews } from "./googleReviews.ts";

/* Guest feedback (D27-383 item 10): who reads it, and what a low answer is -
   for the bell (routes/notifications.ts). */
export { FEEDBACK_ROLES, lowScore } from "./feedback.ts";

/* The front door of this service on the server - the only file the core or
   another service may import (src/test/boundaries.test.ts).

   Reviews - ask after check-out, and record who was asked (D18-14).

   The master made it and mounted it in `server.ts` on 18 September, empty, so
   that the chat which builds this service adds its routers HERE and never has
   to touch `server.ts` - the file every service shares, and the one a chat
   reached into that same day because its door did not exist yet. */
export const mounts: readonly Mount[] = [
  ["/api/hotels", reputation],
  ["/api/hotels", feedback],
  /* D22D-9: Google reviews, behind the hotel's switch. */
  ["/api/hotels", googleReviews],
];
