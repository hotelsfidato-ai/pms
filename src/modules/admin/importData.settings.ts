import { FileSpreadsheet } from "lucide-react";
import type { SettingsPage } from "@/components/app/settingsConsole";

/* "Import data" in the Settings console (the owner, 5 December): a standard
   Excel template per kind, filled in and brought in. In Property, just
   after "Bring in old data", which it links to for guests and bookings.
   Everyone with the console sees it; each import asks the server who may. */
export const settingsPages: SettingsPage[] = [
  { group: "property", slug: "import-data", label: "Import data", icon: FileSpreadsheet, order: 19,
    keywords: ["import", "Excel", "xlsx", "CSV", "template", "upload", "inventory", "stock items", "opening stock",
               "suppliers", "menu", "guests", "bookings", "past stays", "onboard"],
    load: () => import("./importData/ImportDataPage") },
];
