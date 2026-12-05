/* The front door of the Store service — the only file another service
   may import (src/test/boundaries.test.ts). It grows as the service's files
   move in; see MODULE.md. */
/* The supplier's bill on a delivery (5 December): Purchasing's received
   order shows and takes it through the Store's door. */
export { DeliveryPhoto } from "./components/DeliveryPhoto";
export { attachDeliveryPhoto } from "./data/stores";
