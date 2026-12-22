import { BellRing, FileText, Mail, Smartphone } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* Settings → Messages (Settings phase 6; D27-252, D27-261, D27-280). The owner, an
   administrator and the GM (the console's default `setting`); the server asks
   again on every call. */
export const settingsPages: SettingsPage[] = [
  {
    /* The owner, 2 December: online check-in a switch per hotel, off unless
       switched on (migration 281) - found where the hotel is set up, and
       still on Guest messages on/off below. */
    group: "property", slug: "online-checkin", section: "front-setup", label: "Online check-in setup", icon: Smartphone, order: 55,
    keywords: ["web check-in", "pre check-in", "check-in link", "guest page", "qr"],
    load: () => import("./pages/MessageSwitches").then((m) => ({ default: m.OnlineCheckIn })),
  },
  {
    group: "messages", slug: "switches", label: "Guest messages on/off", icon: BellRing, order: 40,
    keywords: ["whatsapp", "email", "reminder", "invoice", "voucher", "review", "confirmation"],
    load: () => import("./pages/MessageSwitches"),
  },
  {
    /* D22D-11 (350): the hotel's own words for its guest emails, off until switched on. */
    group: "messages", slug: "email-wording", label: "Email wording", icon: Mail, order: 45,
    keywords: ["email", "template", "wording", "confirmation", "cancellation", "hold", "thank you", "subject"],
    load: () => import("./pages/EmailWording"),
  },
  {
    /* D27-280: each report On/Off and its own typed addresses, after the
       night audit. Replaced "Night audit reports" (D27-261), never released. */
    group: "messages", slug: "daily-report-emails", label: "Daily report emails", icon: FileText, order: 50,
    keywords: ["report", "email", "night audit", "manager report", "money owed", "ledger", "restaurant", "stock"],
    load: () => import("./pages/DailyReportEmails"),
  },
];
