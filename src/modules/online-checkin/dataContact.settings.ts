import { ShieldCheck } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → People and security → Data protection contact (the owner's
   D14-30, K-12): one for the group, shown on the guest's page beside the
   privacy notice. The owner and an Admin; the server asks again. */
export const settingsPages: SettingsPage[] = [
  { group: "people", slug: "data-protection", label: "Data protection", icon: ShieldCheck, order: 90,
    canSee: (role) => role === "owner" || role === "admin",
    keywords: ["privacy", "grievance officer", "dpdp", "personal data", "guest's page", "data protection contact"],
    load: () => import("./pages/DataContact") },
];
