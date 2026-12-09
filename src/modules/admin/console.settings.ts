import {
  Building2, Image, ScrollText, Network, Percent, Landmark, ConciergeBell, KeyRound, ToggleRight,
} from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";
import { switchesModules } from "./moduleSwitchRoles";

/* ══════════════════════════════════════════════════════════════════
   PHASE 1'S STAND-INS (D27-249, D27-256): what the console holds today

   Settings' five tabs, re-homed unchanged: each card on a page of its group.
   A phase that builds a page registers the SAME group and slug in its own
   *.settings.ts and the stand-in goes by itself - nobody edits this list to
   take one over. The links (↗) to other screens left in R30: each setup
   screen is a console page of its owner's (`replaces`), and a screen of the
   day's work (Guest messages, Reviews, CRS bookings) is its own place's.
   ══════════════════════════════════════════════════════════════════ */

const page = (name: keyof typeof import("./pages/ConsolePages")) =>
  () => import("./pages/ConsolePages").then((m) => ({ default: m[name] }));

export const settingsPages: SettingsPage[] = [
  { group: "property", slug: "profile", label: "Profile", icon: Building2, order: 10, standIn: true,
    keywords: ["property profile", "address", "GSTIN", "PAN", "FSSAI", "office details", "Instagram",
               "reservations contact", "map point", "property type", "stars"],
    load: page("ProfileSettings") },
  { group: "property", slug: "photos", label: "Logo and photos", icon: Image, order: 20, standIn: true,
    keywords: ["logo", "gallery", "pictures"], load: page("PhotosSettings") },
  { group: "property", slug: "policies", label: "Policies", icon: ScrollText, order: 30, standIn: true,
    keywords: ["house policies", "rules for guests"], load: page("PoliciesSettings") },
  { group: "property", slug: "group", label: "Group", icon: Network, order: 50, standIn: true,
    keywords: ["group name", "group logo"], load: page("GroupSettings") },

  { group: "rates", slug: "taxes", section: "accounts-setup", label: "Taxes", icon: Percent, order: 20, standIn: true,
    keywords: ["GST", "VAT", "tax", "tax rules", "rates and taxes"], load: page("TaxesSettings") },

  { group: "money", slug: "bank", section: "accounts-setup", label: "Bank details", icon: Landmark, order: 10, standIn: true,
    keywords: ["bank", "IFSC", "UPI", "account number"], load: page("BankSettings") },

  { group: "front-desk", slug: "times-and-rules", section: "front-setup", label: "Times and rules", icon: ConciergeBell, order: 10,
    standIn: true,
    keywords: ["check-in time", "check-out time", "front desk hours", "front desk rules", "overbooking",
               "advance", "way of paying", "weekend"],
    load: page("FrontDeskSettings") },

  { group: "people", slug: "signing-in", label: "Signing in", icon: KeyRound, order: 60, standIn: true,
    keywords: ["password", "sign in", "minimum password"], load: page("SigningInSettings") },

  /* D17-36: the switches are the owner's and an Admin's. */
  { group: "connections", slug: "modules", label: "Modules", icon: ToggleRight, order: 10, standIn: true,
    canSee: switchesModules,
    keywords: ["modules", "switch on", "point of sale", "banquet", "reception can use the POS",
               "new booking sections", "minibar", "wake-up calls", "lost property", "work orders",
               "checklists", "guest requests", "online check-in", "spa", "laundry", "loyalty"],
    load: page("ModulesSettings") },
];
