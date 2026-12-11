import {
  LayoutDashboard, FileText, BarChart3, Building2, CalendarCheck, ScrollText, ShieldCheck,
  BookOpen, Banknote, Boxes, ArrowLeftRight, PackageOpen, Trash2, ClipboardCheck, Hourglass,
  Gauge, Truck, Refrigerator, Warehouse, Hotel, Wine, HandCoins, Ban, Wallet, Percent, Files, Scale,
} from "lucide-react";
import type { ServiceNavEntry } from "@/components/app/navigation";
import { can, type Role } from "@/lib/permissions";
import { hotelsWhere } from "@/modules/reports/groupHotels";

/* Money owed and money taken: the server asks `invoice` view of these
   three reports (roleGate MONEY_REPORT), and so does the menu - the owner's
   D27-147: not the revenue manager, who keeps every other report. */
const seesMoney = (role: Role): boolean => can(role, "view", "invoice");

/* The Store and equipment reports (phase 3A; the owner's D27-240 R-1): whoever
   holds the Store's export, and the hotel manager and the Viewer - the
   server's rule (roleGate STORE_REPORTS), asked the same way. */
/* What we owe suppliers (the owner's D27-370): the accountant, the GM, the
   owner and an Admin - who hold `approve` on `invoice`, which the server asks
   (roleGate SUPPLIER_DUES). Not the Inventory Manager. */
const seesSupplierDues = (role: Role): boolean => can(role, "approve", "invoice");

export const mayReadStockReports = (role: Role): boolean =>
  can(role, "export", "stock") || role === "hotel_manager" || role === "read_only";

/* Where the Store page's "Reports" button lands (D27-240; the master's T-1):
   the nine on one page, for the Inventory Manager too, who cannot open
   All reports (no `report`, D27-141). */
export const STOCK_REPORTS_PATH = "/reports/store";

/* Reports' menu entries: the Dashboard at the top of the Front office, and
   every report in the Reports place's groups (the five places, 2 December):
   listed there, a search away everywhere else (owner, 15 September). The
   Store reports page stays off the menu: its ten are the group itself. */
export const nav: ServiceNavEntry[] = [
  { section: "home", order: 10, workingMenus: ["front_desk"],
    label: "Dashboard", to: "/", icon: LayoutDashboard, resource: "dashboard" },
  /* Every property on one page, for the owner (D27-243): who adds properties. */
  { section: "across-properties", order: 5, label: "All properties", to: "/all-properties", icon: Hotel, resource: "report", canSee: (role) => can(role, "create", "hotel"), keywords: ["group", "every property", "every hotel"] },
  /* Several properties in one report (D27-383 item 6): for whoever reads
     reports at more than one real property - the owner, or a manager over two. */
  { section: "across-properties", order: 7, label: "Group reports", to: "/group-reports", icon: Files, resource: "report",
    canSee: (role) => can(role, "view", "report") && hotelsWhere((r) => can(r, "view", "report")).length > 1,
    keywords: ["consolidated", "every property", "group manager report", "all hotels", "group total"] },
  /* The index first — it is the taxonomy, and the seven below are
     the shortcuts a manager pins for themselves. */
  { section: "reports", order: 20,
    label: "All reports", to: "/reports", icon: FileText, resource: "report" },
  { section: "reports-front-office", order: 30,
    label: "Manager report", to: "/reports/manager", icon: BarChart3, resource: "report",
    keywords: ["flash", "daily report"] },
  /* Business, settlement and collection over any days (release 42, build 9): the
     owner, an Admin and the GM - who hold `setting`, as the server asks (roleGate). */
  { section: "reports-front-office", order: 32,
    label: "Business activity", to: "/reports/business-activity", icon: BarChart3, resource: "report",
    canSee: (role) => can(role, "view", "setting"),
    keywords: ["business summary", "settlement", "collection", "day wise", "month wise", "hotelmate"] },
  /* The printed night audit, the owner's decision of 17 September: in
     All reports, not on the screen that runs the audit. */
  { section: "reports-front-office", order: 35,
    label: "Night audit report", to: "/reports/night-audit", icon: ScrollText, resource: "report",
    keywords: ["audit", "close of day", "day end"] },
  { section: "reports-money", order: 40,
    label: "City ledger", to: "/reports/city-ledger", icon: Building2, resource: "report",
    canSee: seesMoney,
    keywords: ["company accounts", "receivables"] },
  /* The restaurant's voided bills, orders closed unpaid and struck dishes (D27-370):
     the server's rule is the night audit report's (roleGate), which prints the same voids. */
  { section: "reports-restaurant", order: 55,
    label: "Voids", to: "/reports/voids", icon: Ban, resource: "report",
    keywords: ["voided bill", "struck dish", "closed unpaid", "restaurant", "cancelled"] },
  /* The restaurant's NC bills and each item sold, over any days (16 November):
     the server's rule is the voids report's (roleGate). */
  { section: "reports-restaurant", order: 56,
    label: "NC bills", to: "/reports/nc-bills", icon: Ban, resource: "report",
    keywords: ["no charge", "nc", "free bill", "complimentary", "approval", "restaurant"] },
  { section: "reports-restaurant", order: 57,
    label: "Item sales", to: "/reports/item-sales", icon: BarChart3, resource: "report",
    keywords: ["item wise", "itemised", "dish sales", "sold", "menu", "restaurant", "bar"] },
  { section: "reports-front-office", order: 50,
    label: "No show", to: "/reports/no-show", icon: CalendarCheck, resource: "report" },
  /* Every day use, its hours and price (D7-1): the no-show report's rule (roleGate). */
  { section: "reports-front-office", order: 51,
    label: "Day use", to: "/reports/day-use", icon: CalendarCheck, resource: "report",
    keywords: ["day use", "hourly", "hours", "day room"] },
  { section: "reports-front-office", order: 60,
    label: "Monthly occupancy", to: "/reports/monthly-occupancy", icon: BarChart3, resource: "report" },
  { section: "reports-statistics", order: 70,
    label: "Monthly statistics", to: "/reports/monthly-stats", icon: BarChart3, resource: "report" },
  { section: "reports-statistics", order: 80,
    label: "Yearly statistics", to: "/reports/yearly-stats", icon: BarChart3, resource: "report" },
  { section: "reports-tax", order: 90,
    label: "Lodging tax", to: "/reports/lodging-tax", icon: FileText, resource: "report",
    keywords: ["gst", "tax return"] },
  /* FOUR THAT WERE BUILT AND NOT LISTED. The index says "11 of 11
     built" and this menu offered seven — so the GST Sales Register,
     the one an accountant needs every month to file GSTR-1, was
     reachable only by somebody who thought to open All reports
     first and read down it.

     A screen that exists and cannot be found from the navigation is
     a screen that does not exist to the person looking for it. */
  { section: "reports-tax", order: 100,
    label: "GST sales register", to: "/reports/gst-sales", icon: ScrollText, resource: "report" },
  /* D25-38: passports and visas - the check-in roles only, as the server. */
  { section: "reports-tax", order: 110,
    label: "Form III register", to: "/reports/c-form", icon: ShieldCheck, resource: "report",
    canSee: (role) => can(role, "edit", "customer"),
    keywords: ["foreign", "frro", "form c"] },
  { section: "reports-money", order: 120,
    label: "Guest ledger", to: "/reports/guest-ledger", icon: BookOpen, resource: "report",
    canSee: seesMoney },
  { section: "reports-money", order: 130,
    label: "Cashier shift", to: "/reports/cashier-shift", icon: Banknote, resource: "report",
    canSee: seesMoney,
    keywords: ["drawer", "takings"] },
  /* The petty cash book (D27-370): money paid out, read as Cashier shift is. */
  { section: "reports-money", order: 135,
    label: "Petty cash", to: "/reports/petty-cash", icon: Wallet, resource: "report",
    canSee: seesMoney,
    keywords: ["expenses", "paid out", "petty cash book", "bills"] },
  /* The cash and the deposits, day by day (the owner, 2 December): read by who
     reads Cash deposits - the server's CASH_RECONCILIATION (roleGate.ts). */
  { section: "reports-money", order: 136,
    label: "Cash reconciliation", to: "/reports/cash-reconciliation", icon: Scale, resource: "invoice",
    canSee: (role) => can(role, "approve", "invoice") || role === "read_only",
    keywords: ["cash deposits", "bank deposit", "deposit slip", "not yet banked", "short", "over"] },
  /* The Store and equipment (phase 3A): one search away, and in All reports. */
  { section: "reports-store", order: 145,
    label: "Store reports", to: STOCK_REPORTS_PATH, icon: Warehouse, resource: "stock",
    canSee: mayReadStockReports, keywords: ["stock reports", "store", "equipment"], listed: false },
  { section: "reports-store", order: 150,
    label: "Closing stock", to: "/reports/stock-on-hand", icon: Boxes, resource: "stock",
    canSee: mayReadStockReports, keywords: ["stock value", "store value", "inventory value"] },
  { section: "reports-store", order: 160,
    label: "Stock movement by day", to: "/reports/stock-movements", icon: ArrowLeftRight, resource: "stock",
    canSee: mayReadStockReports, keywords: ["received", "issued", "store"] },
  { section: "reports-store", order: 170,
    label: "Consumption", to: "/reports/stock-consumption", icon: PackageOpen, resource: "stock",
    canSee: mayReadStockReports, keywords: ["usage", "issued", "outlet", "store"] },
  { section: "reports-store", order: 180,
    label: "Wastage and breakage", to: "/reports/stock-wastage", icon: Trash2, resource: "stock",
    canSee: mayReadStockReports, keywords: ["waste", "spoilage", "store"] },
  { section: "reports-store", order: 190,
    label: "Count differences", to: "/reports/stock-count-differences", icon: ClipboardCheck, resource: "stock",
    canSee: mayReadStockReports, keywords: ["stock count", "variance", "store"] },
  { section: "reports-store", order: 200,
    label: "Dead stock", to: "/reports/stock-dead", icon: Hourglass, resource: "stock",
    canSee: mayReadStockReports, keywords: ["slow moving", "unused", "store"] },
  { section: "reports-store", order: 210,
    label: "Days of cover", to: "/reports/stock-cover", icon: Gauge, resource: "stock",
    canSee: mayReadStockReports, keywords: ["stock cover", "how long", "store"] },
  { section: "reports-store", order: 220,
    label: "Supplier spend", to: "/reports/supplier-spend", icon: Truck, resource: "stock",
    canSee: mayReadStockReports, keywords: ["purchases", "suppliers", "prices"] },
  { section: "reports-housekeeping", order: 10,
    label: "Equipment report", to: "/reports/equipment", icon: Refrigerator, resource: "stock",
    canSee: mayReadStockReports, keywords: ["warranty", "amc", "under repair", "out of store"] },
  { section: "reports-money", order: 235,
    label: "Supplier dues report", to: "/reports/supplier-dues", icon: HandCoins, resource: "invoice",
    canSee: seesSupplierDues, keywords: ["owed to suppliers", "credit", "payables", "creditors", "supplier bills"] },
  { section: "reports-money", order: 236,
    label: "TDS on suppliers", to: "/reports/tds", icon: HandCoins, resource: "invoice",
    canSee: seesSupplierDues, keywords: ["tds", "26q", "194c", "194q", "194j", "194i", "tax deducted"] },
  { section: "reports-money", order: 237,
    label: "Supplier statement", to: "/reports/supplier-statement", icon: HandCoins, resource: "invoice",
    canSee: seesSupplierDues, keywords: ["supplier ledger", "statement", "creditor ledger", "account"] },
  /* D27-383: what companies, agents and booking sites owe by age, and one
     account's statement - read as Company accounts is (`invoice` view, D27-145). */
  { section: "reports-money", order: 41,
    label: "Money owed by age", to: "/reports/dues-by-age", icon: Building2, resource: "invoice",
    canSee: seesMoney, keywords: ["ageing", "aging", "receivables", "debtors", "0-30", "overdue", "city ledger"] },
  { section: "reports-money", order: 42,
    label: "Statement of account", to: "/reports/company-statement", icon: Building2, resource: "invoice",
    canSee: seesMoney, keywords: ["company statement", "soa", "company ledger", "agent statement", "debtor ledger"] },
  /* Commission owed to booking sites and agents: whoever holds `commission`
     (the revenue manager keeps it, D27-145; not reception). */
  { section: "reports-money", order: 43,
    label: "Commission owed", to: "/reports/commission", icon: Percent, resource: "commission",
    canSee: (role) => can(role, "view", "commission"),
    keywords: ["ota commission", "agent commission", "booking.com", "makemytrip", "agoda", "commission"] },
  /* GST, a month at a time (D27-383 item 4). GSTR-1 as the GST sales register;
     input tax credit as what is owed to suppliers (D27-370); advances are money taken. */
  { section: "reports-tax", order: 101,
    label: "GSTR-1", to: "/reports/gstr-1", icon: ScrollText, resource: "report",
    keywords: ["gst return", "gstr1", "json", "offline tool", "b2b", "b2cs", "hsn summary", "gst portal"] },
  { section: "reports-tax", order: 102,
    label: "Input tax credit", to: "/reports/input-tax-credit", icon: ScrollText, resource: "invoice",
    canSee: seesSupplierDues, keywords: ["itc", "gst on purchases", "gstr-3b", "gstr-2b", "claimable gst"] },
  { section: "reports-tax", order: 103,
    label: "GST on advances", to: "/reports/gst-advances", icon: ScrollText, resource: "invoice",
    canSee: seesMoney, keywords: ["advance", "deposit", "table 11", "11a", "11b", "receipt voucher"] },
  /* The bar's day (D27-354). */
  { section: "reports-restaurant", order: 240,
    label: "Bar stock report", to: "/reports/bar-stock", icon: Wine, resource: "stock",
    canSee: mayReadStockReports, keywords: ["bar", "liquor", "drinks", "pegs", "inventory"],
    module: "bar_stock" },
  /* The excise registers (D27-361). */
  { section: "reports-restaurant", order: 241,
    label: "FLR-1A/2A/3A register", to: "/reports/flr-daily", icon: Wine, resource: "stock",
    canSee: mayReadStockReports, keywords: ["excise", "flr", "liquor register", "daily register", "bar"],
    module: "bar_stock" },
  { section: "reports-restaurant", order: 242,
    label: "FLR-3 register", to: "/reports/flr-monthly", icon: Wine, resource: "stock",
    canSee: mayReadStockReports, keywords: ["excise", "flr", "liquor register", "monthly register", "bar"],
    module: "bar_stock" },
];

/** The Store and equipment reports (ten with Bar stock, D27-354), by the menu's own words (one name
    everywhere, HANDOVER § 6): the Store's Reports menu lists these. */
export const STOCK_REPORT_LINKS: { path: string; label: string }[] = nav
  .filter((e) => e.canSee === mayReadStockReports && e.to !== STOCK_REPORTS_PATH)
  .map((e) => ({ path: e.to, label: e.label }));
