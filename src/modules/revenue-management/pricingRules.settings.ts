import { SlidersHorizontal } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Pricing rules (D22D-4): the switch, off, and the hotel's rules. In
   Revenue's Setup, where a module's own settings are (the owner's modules, 9 December). */
export const settingsPages: SettingsPage[] = [
  { group: "rates", slug: "pricing-rules", section: "revenue-setup", label: "Pricing rules", icon: SlidersHorizontal, order: 40,
    resource: "room_config",
    keywords: ["dynamic pricing", "weekend price", "season", "last minute", "early booking", "occupancy", "suggested rates", "yield"],
    load: () => import("./pages/PricingRules") },
];
