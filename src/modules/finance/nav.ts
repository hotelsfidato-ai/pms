import { Receipt, FileText, Wallet, Building2, PiggyBank, ReceiptIndianRupee, CreditCard } from "lucide-react";
import type { ServiceNavEntry } from "@/components/app/navigation";
import { can } from "@/lib/permissions";

/* Finance's menu entries. What the desk uses all day is the Front office's
   Cashiering group; Cash deposits stays in the Back office's Finance (2 December). "Folio" is finance's word;
   the desk says "bill" (owner, 15 September). Assembled by `navigation.ts`. */
export const nav: ServiceNavEntry[] = [
  { section: "cashiering", order: 10,
    label: "Folios", to: "/h/:code/folios", icon: Receipt, resource: "invoice",
    keywords: ["bill", "bills", "folio"], matchPrefix: true },
  { section: "cashiering", order: 20,
    label: "Invoices", to: "/h/:code/invoices", icon: FileText, resource: "invoice",
    keywords: ["tax invoice", "gst invoice"], matchPrefix: true },
  { section: "cashiering", order: 30,
    label: "Payments", to: "/h/:code/payments", icon: Wallet, resource: "payment",
    keywords: ["receipts", "money in"] },
  /* The drawer somebody is holding right now. Beside the folios and
     payments it reconciles against, not under reports — a report is
     read afterwards, this is used during the shift. */
  { section: "cashiering", order: 40, workingMenus: ["front_desk"],
    label: "Cashiering", to: "/h/:code/cashiering", icon: Wallet, resource: "payment",
    /* Only for whoever may run a drawer: the server's rule (roleGate.ts
       DRAWER, `payment` create). The Viewer reads payments but was offered
       the drawer (QA RO-4). */
    canSee: (role) => can(role, "create", "payment"),
    keywords: ["cash drawer", "drawer", "shift", "hand over"] },
  /* Each morning the GM banks the days before (D27-190). Who sees it is the
     server's list (D27-191, finance/deposits.ts): the owner, an
     administrator, the GM, the accountant and the Viewer - not reception. */
  { section: "finance", order: 45,
    label: "Cash deposits", to: "/h/:code/cash-deposits", icon: PiggyBank, resource: "payment",
    canSee: (role) => ["owner", "admin", "gm", "finance", "read_only"].includes(role),
    keywords: ["bank deposit", "deposit slip", "cash to bank"] },
  /* Release 44 FIN2 (330): each day's card money per machine against the
     bank's credit - the same people as Cash deposits (finance/cardMachines.ts). */
  { section: "finance", order: 46,
    label: "Card reconciliation", to: "/h/:code/card-reconciliation", icon: CreditCard, resource: "payment",
    canSee: (role) => ["owner", "admin", "gm", "finance", "read_only"].includes(role),
    keywords: ["card machine", "card settlement", "bank credit", "MDR", "commission", "EDC"] },
  { section: "cashiering", order: 50,
    label: "Company accounts", to: "/h/:code/city-ledger", icon: Building2, resource: "invoice",
    /* Money owed (D27-145): the server asks `invoice` view of it, so the
       revenue manager, who holds `commission` for Booking sources, does not
       see it. Round A reads the City ledger report here; the same rule. */
    canSee: (role) => can(role, "view", "invoice"),
    keywords: ["city ledger", "receivables"] },
  /* BTC (BT-1, 10 Dec): each bill sent to a company, paid bill by bill.
     Beside Company accounts, for the same people (`invoice` view). */
  { section: "cashiering", order: 51,
    label: "BTC bills", to: "/h/:code/btc", icon: ReceiptIndianRupee, resource: "invoice",
    canSee: (role) => can(role, "view", "invoice"),
    keywords: ["bill to company", "btc", "company bills", "tds", "settle company bill"] },
];
