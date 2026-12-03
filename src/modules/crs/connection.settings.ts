import { Network } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → Modules and connections → CRS connection (R30): the card that
   sat on CRS bookings, for the owner and an Admin as there. The bookings
   themselves stay the desk's, in the Front office. */
export const settingsPages: SettingsPage[] = [
  { group: "connections", slug: "crs", label: "CRS connection", icon: Network, order: 30,
    /* Owner and Admin, as the card had on CRS bookings (the module switches' two;
       admin/moduleSwitchRoles.ts is not crs's to import - boundaries.test). */
    canSee: (role) => role === "owner" || role === "admin",
    keywords: ["crs", "central reservations", "crs room types"],
    load: () => import("./pages/CrsConnection") },
];
