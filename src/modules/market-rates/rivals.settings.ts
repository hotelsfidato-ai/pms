import { Store } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → Modules and connections → Rivals' prices (D27-270). The owner,
   an administrator and the GM (the console's default `setting`); the server
   asks again on every call. In "connections" because it switches on an
   outside connection that spends paid searches, beside the channel manager.

   Rivals' prices per OTA (D7-5): what the chosen rivals cost on each OTA,
   beside it. The prices themselves are the people who see prices (the
   server's `rate` view); the owner, an Admin and the GM are all of them. */
export const settingsPages: SettingsPage[] = [
  {
    group: "connections", slug: "rivals-prices", label: "Rivals' prices", icon: Store, order: 35,
    keywords: ["competitors", "competitor rates", "rate shopping", "nearby hotels", "Google Hotels", "SerpApi",
      "chosen rivals", "OTA reader"],
    load: () => import("./pages/RivalsPrices"),
  },
  {
    group: "connections", slug: "rivals-per-ota", label: "Rivals' prices per OTA", icon: Store, order: 36,
    keywords: ["competitors", "OTA", "MakeMyTrip", "Goibibo", "Booking.com", "Agoda", "Expedia", "rate shopping"],
    load: () => import("./pages/RivalsPerOta"),
  },
];
