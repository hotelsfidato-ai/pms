import { AlarmClock, ConciergeBell, PackageSearch } from "lucide-react";
import type { ServiceNavEntry } from "@/components/app/navigation";
import { LOST_ROLES, REQUEST_ROLES, WAKE_UP_ROLES } from "@/modules/guest-services/requestRoles";

/* Guest requests and Lost property in the Guests group, Wake-up calls in
   Housekeeping (the five places, 2 December); in the working menus of reception, housekeeping,
   the kitchen and the restaurant (D27-181), the Bar's with the waiter's
   (D27-329 (3)). Assembled by `navigation.ts`. Each is a per-hotel module
   (287): `module:` takes it out of every menu where it is off. */
export const nav: ServiceNavEntry[] = [
  { section: "guests", order: 20,
    workingMenus: ["front_desk", "housekeeping", "kitchen_manager", "chef", "pos", "bar"],
    label: "Guest requests", to: "/h/:code/requests", icon: ConciergeBell, resource: "reservation", module: "guest_requests",
    canSee: (role) => REQUEST_ROLES.includes(role),
    keywords: ["requests", "towels", "room service", "something broken", "concierge", "tasks"] },
  /* D27-241: wake-up calls in reception's menu; lost property in reception's
     and housekeeping's. */
  { section: "housekeeping", order: 50, workingMenus: ["front_desk"],
    label: "Wake-up calls", to: "/h/:code/wake-up-calls", icon: AlarmClock, resource: "reservation", module: "wake_up_calls",
    canSee: (role) => WAKE_UP_ROLES.includes(role), keywords: ["wake up", "alarm", "morning call"] },
  { section: "guests", order: 30, workingMenus: ["front_desk", "housekeeping"],
    label: "Lost property", to: "/h/:code/lost-property", icon: PackageSearch, resource: "reservation", module: "lost_property",
    canSee: (role) => LOST_ROLES.includes(role), keywords: ["lost and found", "found item", "left behind"] },
];
