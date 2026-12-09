import { Store } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → Modules and connections → Rivals' prices (D27-270). The owner,
   an administrator and the GM (the console's default `setting`); the server
   asks again on every call. In "connections" because it switches on an
   outside connection that spends paid searches, beside the channel manager.

   Rival prices by site (D7-5) is on the same page since 9 December (the
   owner: "combine both of them into one"). The prices themselves are the people who see prices (the
   server's `rate` view); the owner, an Admin and the GM are all of them. */
export const settingsPages: SettingsPage[] = [
  {
    group: "connections", slug: "rivals-prices", section: "revenue-setup", label: "Rival prices", icon: Store, order: 35,
    keywords: ["competitors", "competitor rates", "rate shopping", "nearby hotels", "Google Hotels", "SerpApi",
      "chosen rivals", "OTA reader", "OTA", "MakeMyTrip", "Goibibo", "Booking.com", "Agoda", "Expedia",
      "rival prices by site", "rivals' prices"],
    load: () => import("./pages/RivalsPrices"),
  },
];
