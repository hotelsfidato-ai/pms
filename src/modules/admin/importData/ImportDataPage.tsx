import { useState } from "react";
import { Link } from "react-router";
import { Download, FileUp } from "lucide-react";
import { useUi } from "@/lib/ui";
import { useRole } from "@/lib/session";
import { Page, PageHeader, Card, Button, toast } from "@/components/ui";
import { ImportDialog, type ServerImport } from "@/components/flows/ImportDialog";
import { downloadImportTemplate, type ImportKind } from "@/data/repositories";
import { switchesModules } from "@/modules/admin/moduleSwitchRoles";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → IMPORT DATA (the owner, 5 December)

   A hotel's data from Excel, one STANDARD TEMPLATE per kind, which the
   owner fills before uploading. Each template is an .xlsx made on the
   server from the same columns its import reads, with an Instructions
   sheet and one example row that is never imported.

   In the order a hotel brings them in: suppliers before the items that
   name them, the items before their opening stock. Every import is
   checked first (nothing saved, every wrong row listed with its line),
   then saved. Each route asks its own question about who may: the Store's
   for items and opening stock, Places and suppliers' for suppliers, the
   menu's for the menu, and for companies with their opening bills (release
   42) the owner, an administrator or the GM - finance's route.

   Guests and bookings are the old-system importer's (Bring in old data):
   its column matching, its keep/merge/skip and its Undo. Past stays stay
   history only - never a bill, revenue or tax.
   ══════════════════════════════════════════════════════════════════ */

type Kind = {
  kind: ImportKind;
  title: string;
  says: string;
  /** Its import, in the dialog; or the old-system page. */
  what?: string;
};

const KINDS: Kind[] = [
  { kind: "suppliers", what: "suppliers", title: "Suppliers",
    says: "Name, contact, phone, email, GSTIN and address. One already here by name is updated." },
  { kind: "items", what: "stock items", title: "Inventory items",
    says: "Item, unit, category and sub-category, the store's par and warning levels, default cost, GST, HSN and supplier. Nothing gets a quantity from this." },
  { kind: "opening-stock", what: "opening stock lines", title: "Opening stock",
    says: "What is on each shelf on the day you start: one delivery each, marked Opening stock, at its cost where you know it." },
  { kind: "menu", what: "menu items", title: "Menu",
    says: "Sections, dishes, variations and prices, the tax heading, the kitchen station and the course." },
  { kind: "companies", what: "companies and their opening bills", title: "Companies",
    says: "Name, GSTIN, address, contact, credit allowed and its limit, and each unpaid bill from before Fidato: its old number, date and amount. A company already on the list is kept as it is; its bills are added." },
  { kind: "guests", title: "Guests",
    says: "The old system's guest list. Someone already on file waits for your choice: keep, merge or skip." },
  { kind: "bookings", title: "Bookings and past stays",
    says: "Bookings to come become ordinary bookings. Past stays are history only, with their amount kept as a record - never revenue or tax." },
];

export default function ImportDataPage() {
  const hotelId = useUi((s) => s.hotelId);
  const role = useRole();
  const [open, setOpen] = useState<ServerImport | null>(null);

  const template = (kind: ImportKind) => {
    downloadImportTemplate(hotelId, kind)
      .catch((e: unknown) => toast.error("The template did not download", e instanceof Error ? e.message : undefined));
  };

  return (
    <Page>
      <PageHeader title="Import data"
        description="Download the template for what you are bringing in, fill it in Excel, then check it and import it." />

      <Card>
        <ul className="divide-y divide-grey-100">
          {KINDS.map((k) => (
            <li key={k.kind} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 min-h-14">
              <div className="min-w-0 flex-1 basis-80">
                <p className="text-base font-semibold text-ink-900">{k.title}</p>
                <p className="text-sm text-grey-600 mt-0.5">{k.says}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" leadingIcon={<Download />} onClick={() => template(k.kind)}
                        aria-label={`Download the ${k.title.toLowerCase()} template`}>
                  Download template
                </Button>
                {k.what ? (
                  <Button variant="primary" leadingIcon={<FileUp />}
                          onClick={() => setOpen({ hotelId, kind: k.kind as ServerImport["kind"], what: k.what! })}>
                    Import
                  </Button>
                ) : switchesModules(role) ? (
                  <Button variant="primary" leadingIcon={<FileUp />} asChild>
                    <Link to="/settings/property/old-data">Bring in</Link>
                  </Button>
                ) : (
                  <p className="text-sm text-grey-600 self-center">The owner or an administrator brings these in.</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {open && (
        <ImportDialog key={open.kind} server={open} open
                      onOpenChange={(o) => { if (!o) setOpen(null); }}
                      onImported={() => undefined} />
      )}
    </Page>
  );
}
