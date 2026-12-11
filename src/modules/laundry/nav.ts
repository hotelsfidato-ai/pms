import { IndianRupee, Receipt, Shirt, Truck, ListChecks } from "lucide-react";
import type { ServiceNavEntry } from "@/components/app/navigation";
import type { Role } from "@/lib/permissions";

/* Laundry — BUILT. Its entry left the Coming soon section and took its
   place in the "Laundry" section the master added on 18 September for
   D17-54's two per-hotel services.

   THE SECTION CARRIES THE SWITCH, not these entries. `module: "laundry"`
   sits on the section in `navigation.ts`, which is the only place a whole
   service hides at a property that has not switched it on — absent, not
   greyed, the rule the point of sale and the banquet already follow. And
   it is the tidy half only: every route asks `app.module_enabled` on its
   own, because a hidden menu entry is still a URL anybody can type.

   WHO SEES IT is `resource: "laundry"` in src/lib/permissions.ts, which
   D18-8 already decided — reception and housekeeping, and no new roles.

   WORKING MENUS: the owner's D22-22, 22 September - housekeeping,
   reception, the GM and the hotel manager, where the hotel has laundry on
   (the section's switch sees to that). The GM and the hotel manager have
   no working menu - they see every section they may open - so only
   housekeeping and reception are named. Dockets only: the price list stays
   in the full menu and one search away. */
export const nav: ServiceNavEntry[] = [
  { section: "laundry", order: 10, workingMenus: ["front_desk", "housekeeping"],
    label: "Dockets", to: "/h/:code/laundry", icon: Shirt, resource: "laundry",
    matchPrefix: true,
    keywords: ["laundry", "docket", "linen", "bag", "dry cleaning", "valet", "ironing", "wash"] },
  { section: "laundry", order: 20,
    label: "Price list", to: "/h/:code/laundry/price-list", icon: IndianRupee,
    resource: "laundry",
    keywords: ["laundry price", "wash rate", "press rate", "dry-clean price", "tariff"] },
];

/* LINEN TO AN OUTSIDE LAUNDRY (release 44): housekeeping and its managers
   only - not reception, who hold `laundry` for a guest's bag. The list is
   the server's LINEN_ROLES (api/src/modules/laundry/outside.ts); the server
   refuses everyone else on its own, this only keeps the menu honest. */
const LINEN_ROLES: readonly Role[] = ["owner", "admin", "gm", "hotel_manager", "housekeeping"];
const linen = (role: Role) => LINEN_ROLES.includes(role);

nav.push(
  { section: "laundry", order: 30, workingMenus: ["housekeeping"],
    label: "Sent to laundry", to: "/h/:code/laundry/outside/sent", icon: Truck, resource: "laundry",
    matchPrefix: true, canSee: linen,
    keywords: ["outside laundry", "linen out", "sheets", "towels", "bundle", "slip", "back from laundry"] },
  { section: "laundry", order: 40,
    label: "Outside laundries", to: "/h/:code/laundry/outside/laundries", icon: IndianRupee, resource: "laundry",
    canSee: linen, keywords: ["laundry rate", "dhobi", "vendor rate", "linen rate"] },
  { section: "laundry", order: 50,
    label: "Laundry bills", to: "/h/:code/laundry/outside/bills", icon: Receipt, resource: "laundry",
    canSee: linen, keywords: ["laundry bill", "vendor bill", "linen bill"] },
  { section: "laundry", order: 60,
    label: "Linen pending and report", to: "/h/:code/laundry/outside/pending", icon: ListChecks, resource: "laundry",
    canSee: linen, keywords: ["pending linen", "laundry report", "still at the laundry"] },
);
