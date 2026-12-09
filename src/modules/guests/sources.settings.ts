import { Plug } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → Lists → Booking sources (R30): the screen moved in from its
   Front office link. Whoever may read commissions and has Settings opens it
   here; the others (the Revenue Manager, the Accountant) keep
   /h/:code/booking-sources (`replaces`, routes.tsx). */
export const settingsPages: SettingsPage[] = [
  { group: "lists", slug: "booking-sources", section: "front-setup", label: "Booking sources", icon: Plug, order: 10,
    resource: "commission", replaces: "/h/:code/booking-sources",
    keywords: ["channel", "ota", "commission", "source"],
    load: () => import("./pages/BookingSources") },
];
