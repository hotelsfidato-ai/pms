import { ShieldCheck } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → People and security → Data protection contact (the owner's
   D14-30, K-12): one for the group, shown on the guest's page beside the
   privacy notice. The owner and an Admin; the server asks again. The GM
   sees it too: the hotel's "New guest ID rules" switch is on the same page
   (D18-2), and the GM may change that one. */
export const settingsPages: SettingsPage[] = [
  { group: "people", slug: "data-protection", label: "Data protection", icon: ShieldCheck, order: 90,
    canSee: (role) => role === "owner" || role === "admin" || role === "gm",
    keywords: ["privacy", "grievance officer", "dpdp", "personal data", "guest's page", "data protection contact",
      "new guest id rules", "aadhaar qr", "digilocker"],
    load: () => import("./pages/DataContact") },
];
