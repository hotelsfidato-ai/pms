import { ClipboardList, GlassWater, ListChecks, SoapDispenserDroplet, Wrench } from "lucide-react";
import { canAccess } from "@/lib/permissions";
import type { ServiceNavEntry } from "@/components/app/navigation";
import type { Role } from "@/lib/permissions";

/* Who gives room amenities: api/src/modules/housekeeping/amenities.ts AMENITY_GIVERS. */
const AMENITY_GIVERS: readonly Role[] = ["owner", "admin", "gm", "hotel_manager", "housekeeping", "stores"];

/* Housekeeping's menu entries — assembled into the one menu by
   `navigation.ts`. The Front office's Housekeeping group (the five places, 2
   December), in the owner's order: the board, work orders, checklists, minibar. */
/* Minibar, Checklists and Work orders are each a per-hotel module (283):
   `module:` takes the entry out of every menu where it is off. */
export const nav: ServiceNavEntry[] = [
  { section: "housekeeping", order: 10, workingMenus: ["housekeeping"],
    label: "Housekeeping", to: "/h/:code/housekeeping", icon: ClipboardList, resource: "inventory",
    keywords: ["clean", "dirty", "needs cleaning", "rooms to clean"],
    /* The board shows who is in each room and who leaves today, which the
       server gives only to those who read bookings (D27-142): not the chef
       and not the Inventory Manager. */
    canSee: (role) => canAccess(role, "reservation") },
  /* D27-383 item 10 (D27-396): not in any working menu - the owner's lists
     are unchanged - so a search away for housekeeping and reception; the
     board's room card opens the minibar and the checklists itself. The
     minibar names the guest, so it asks what the board asks, or a bill. */
  { section: "housekeeping", order: 40,
    label: "Minibar", to: "/h/:code/minibar", icon: GlassWater, resource: "inventory", module: "minibar",
    keywords: ["minibar", "mini bar", "taken from the room", "found after check-out"],
    canSee: (role) => canAccess(role, "reservation") || canAccess(role, "invoice") },
  /* Release 44 (the master's decision 1): amenities given free to a room on
     a stay. Like the minibar, in no working menu (the owner's lists are
     unchanged): a search away. Who gives them is the server's AMENITY_GIVERS. */
  { section: "housekeeping", order: 45,
    label: "Room amenities", to: "/h/:code/room-amenities", icon: SoapDispenserDroplet, resource: "inventory",
    keywords: ["amenities", "complimentary", "soap", "shampoo", "toiletries", "given to a room"],
    canSee: (role) => AMENITY_GIVERS.includes(role) },
  { section: "housekeeping", order: 30,
    label: "Checklists", to: "/h/:code/checklists", icon: ListChecks, resource: "inventory", module: "checklists",
    keywords: ["checklist", "inspection", "deep clean", "stay-over", "housekeeping checklist"] },
  /* Beside housekeeping, because that is who finds most of it — and
     separate from a room block, because most work orders take no room
     out of service. */
  { section: "housekeeping", order: 20, workingMenus: ["housekeeping"],
    label: "Work orders", to: "/h/:code/work-orders", icon: Wrench, resource: "room_config", module: "work_orders",
    keywords: ["repair", "maintenance", "broken", "out of order"],
    /* Housekeeping held no room_config grant, so the people this entry
       is placed beside could not see it. The API has no role gate on
       work orders — only the hotel's own row-level isolation. */
    canSee: (role) => canAccess(role, "room_config") || role === "housekeeping" },
];
