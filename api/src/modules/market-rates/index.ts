import type { Mount } from "../../mount.ts";
import { otaReaderDoor } from "./door.ts";
import { rivals } from "./rivals.ts";
import { marketRates } from "./routes.ts";

/* The front door of Market rates on the server - the only file the core or
   another service may import (src/test/boundaries.test.ts).

   Rivals' prices (D27-270): each nearby hotel's lowest public price per
   night, checked twice a week through SerpApi, read beside revenue
   management's suggestions. Revenue management reads it through the GET
   below and nothing else. `jobs` is the check's timer, started by server.ts.

   Rivals' prices per OTA (D7-5): the chosen rivals and what each OTA asks
   for them (rivals.ts), from Google (perOta.ts, on the same timer) and from
   the OTA reader (services/ota-rates), which posts through its own door at
   /api/ota-reader (door.ts) - a machine's door with its own key, let past
   the sign-in gate by server.ts as SU's is. */
export const mounts: readonly Mount[] = [
  ["/api/hotels", marketRates],
  ["/api/hotels", rivals],
  ["/api/ota-reader", otaReaderDoor],
];

export { jobs } from "./sweep.ts";
export { otaReaderDoor } from "./door.ts";
