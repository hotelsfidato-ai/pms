import { Globe } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";
import { seesComingSoon } from "@/lib/permissions";

/* Settings → Modules and connections → Channel manager (R30): moved in
   from its link; /h/:code/channels comes here (`replaces`, routes.tsx).
   The owner, an Admin and the GM, as its menu entry. */
export const settingsPages: SettingsPage[] = [
  { group: "connections", slug: "channels", section: "revenue-setup", label: "Channel manager", icon: Globe, order: 20,
    resource: "integration", canSee: seesComingSoon, replaces: "/h/:code/channels",
    keywords: ["su", "ota", "channels", "booking sites"],
    load: () => import("./pages/ChannelManager") },
];
