import { Network } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";
import { switchesModules } from "@/modules/admin/moduleSwitchRoles";

/* Settings → Modules and connections → CRS connection (R30): the card that
   sat on CRS bookings, for the owner and an Admin as there. The bookings
   themselves stay the desk's, in the Front office. */
export const settingsPages: SettingsPage[] = [
  { group: "connections", slug: "crs", label: "CRS connection", icon: Network, order: 30,
    canSee: switchesModules,
    keywords: ["crs", "central reservations", "crs room types"],
    load: () => import("./pages/CrsConnection") },
];
