import ExcelJS from "exceljs";

/* ══════════════════════════════════════════════════════════════════
   A HOTEL'S DATA FROM EXCEL: ONE TEMPLATE PER KIND (the owner, 5 December)

   The template the owner downloads and the reader that takes it back are
   made from the SAME list of columns, here, on the server - so the file
   cannot teach a shape the import refuses. The website never holds a
   spreadsheet library (its bundle is near the PWA's precache limit): it
   sends the file as it is, and the import route reads it with this.

   THE TEMPLATE: the first sheet is the one filled in (an import reads the
   first sheet), its headings, then ONE example row whose first cell starts
   "Example:" - never imported, whether deleted or left. Every cell is text,
   so Excel keeps an HSN's or a phone's leading zero and does not turn 18%
   into 0.18. The second sheet, Instructions, says what each column is.

   Required headings carry a "*" (the owner's own notation). A heading is
   matched by its letters and digits only, so "Item*", "item" and "ITEM *"
   are one heading, and an older template's words ("Counted in") still read.
   ══════════════════════════════════════════════════════════════════ */

export interface ImportColumn {
  header: string;
  field: string;
  required?: true;
  note: string;
  /** Older headings that still read as this column. */
  also?: string[];
}
export interface ImportSpec {
  /** The first sheet's name. */
  sheet: string;
  /** What one row is, in the plural: "stock items". */
  what: string;
  filename: string;
  columns: ImportColumn[];
  /** The one example row, by field. */
  example: Record<string, string>;
}

const key = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

/** The example row (its first cell starts "Example:") and a "#" notes row
    (the old CSV templates' second line) are never imported. */
export const isExampleRow = (cells: unknown[]) => /^\s*(example\s*:|#)/i.test(String(cells[0] ?? ""));

/* ── The kinds whose import routes take rows ──────────────────────── */

export const ITEMS_SPEC: ImportSpec = {
  sheet: "Items", what: "stock items", filename: "stock-items-template",
  columns: [
    { header: "Item code", field: "code", note: "Your own code for it, if you use one. Two items cannot share a code." },
    { header: "Item", field: "name", required: true, also: ["Name"],
      note: "Basmati rice, Toilet soap, LPG cylinder. An item already in the store by this name is updated, never added twice." },
    { header: "Category", field: "category", also: ["Where it belongs"],
      note: "Kitchen, Bar, Housekeeping, Maintenance. Groups the Store's list." },
    { header: "Sub-category", field: "subCategory", note: "Grains, Spices, Cleaning. Sorted under its category." },
    { header: "Unit", field: "unit", required: true, also: ["Counted in"],
      note: "kg, litre, piece, cylinder. Without a unit a quantity means nothing." },
    { header: "Store", field: "store",
      note: "Which store the par level and the warning are for, by its name under Places and suppliers. Blank: the Main store." },
    { header: "Par level", field: "parLevel", note: "What that store should hold when full. Blank: none." },
    { header: "Warn below", field: "reorderLevel",
      note: "Warn when it falls to this. Blank: no warning. Blank is not zero - zero would warn only once it has run out." },
    { header: "Default cost", field: "defaultCost",
      note: "What one unit usually costs, in rupees. Blank when not known - never 0. What is on the shelf is valued from its deliveries." },
    { header: "GST %", field: "gstRate", note: "5, 12, 18. Blank when not known." },
    { header: "HSN", field: "hsn", note: "Its HSN code, 4 to 8 digits." },
    { header: "Supplier", field: "supplier", note: "Its usual supplier, by name. Bring the suppliers in first." },
    { header: "Crockery", field: "crockery", note: "yes for crockery and cutlery, which is counted where it is used. Blank: no." },
  ],
  example: { code: "RICE-01", name: "Basmati rice", category: "Kitchen", subCategory: "Grains", unit: "kg",
             store: "Main store", parLevel: "50", reorderLevel: "20", defaultCost: "95", gstRate: "5",
             hsn: "1006", supplier: "Sharma Traders", crockery: "no" },
};

export const OPENING_STOCK_SPEC: ImportSpec = {
  sheet: "Opening stock", what: "opening stock lines", filename: "opening-stock-template",
  columns: [
    { header: "Item", field: "item", required: true, note: "As it is named in the Store. Bring the items in first." },
    { header: "Store", field: "store", required: true, note: "Which store holds it, by its name under Places and suppliers." },
    { header: "Quantity", field: "quantity", required: true, note: "How much is on the shelf, in the item's unit." },
    { header: "Unit cost", field: "unitCost",
      note: "What one unit cost, in rupees. Blank when not known - it then has no value, a dash, never 0." },
    { header: "Date", field: "date", note: "The day it was counted, as 30/11/2026. Blank: today's business date. Never after it." },
    { header: "Expiry", field: "expiry", note: "Its use-by, if it has one, as 31/05/2027." },
  ],
  example: { item: "Basmati rice", store: "Main store", quantity: "40", unitCost: "92", date: "30/11/2026", expiry: "31/05/2027" },
};

export const SUPPLIERS_SPEC: ImportSpec = {
  sheet: "Suppliers", what: "suppliers", filename: "suppliers-template",
  columns: [
    { header: "Name", field: "name", required: true,
      note: "As it is on their bill. A supplier already here by this name is updated, never added twice." },
    { header: "Contact person", field: "contact", also: ["Contact"], note: "The person to ring." },
    { header: "Phone", field: "phone", note: "" },
    { header: "Email", field: "email", note: "" },
    { header: "GSTIN", field: "gstin", note: "15 characters, as printed on their tax invoice. Blank if they have none." },
    { header: "Address", field: "address", note: "" },
    { header: "Note", field: "note", also: ["Notes"], note: "Anything the store keeper should know." },
  ],
  example: { name: "Sharma Traders", contact: "Ravi Sharma", phone: "9876543210", email: "orders@sharmatraders.in",
             gstin: "09AAACS1234F1Z5", address: "12 Mandi Road, Agra", note: "Rice and pulses, delivers on Tuesdays" },
};

export const MENU_SPEC: ImportSpec = {
  sheet: "Menu", what: "menu items", filename: "menu-template",
  columns: [
    { header: "Section", field: "category", required: true, note: "Starters, Main course, Spirits. Made if it does not exist." },
    { header: "Dish", field: "name", required: true, note: "The name a guest reads on the bill." },
    { header: "Variation", field: "variation",
      note: "Half, Full, 250 ml. One row for each, with its own price. Blank for a dish sold at one price." },
    { header: "Price", field: "price", required: true, note: "Rupees. A blank is refused - it is not zero." },
    { header: "Tax heading", field: "taxKind",
      note: "restaurant, bar, banquet or other - or alcohol, where the property serves it. Sets it for the whole section. Blank keeps what the section has." },
    { header: "GST %", field: "taxRate",
      note: "Only for an exception, such as bottled water on a food bill. Blank follows the section's heading." },
    { header: "Veg", field: "veg", note: "yes or no. Blank leaves it unsaid." },
    { header: "Short code", field: "shortCode", note: "What a waiter types instead of the name." },
    { header: "Add-on groups", field: "addonGroups",
      note: "The groups this dish offers, separated by ; - they come from the add-ons file, imported first." },
    { header: "Kitchen station", field: "kitchenStation", also: ["KOT", "Station"],
      note: "Which KOT the section prints on: Kitchen, Bar, or one made under KOT setup. Sets it for the whole section. Blank keeps what it has." },
    { header: "Course", field: "course",
      note: "1 to 9: the order dishes go to the table (1 first). Blank: the section's course." },
    { header: "Home delivery price", field: "deliveryPrice", also: ["Delivery price", "Home delivery"],
      note: "Rupees, above 0. Last column, so older files still read. Blank keeps what the dish has; a dish with none is refused on a Home delivery table." },
  ],
  example: { category: "Starters", name: "Paneer Tikka", variation: "", price: "300", deliveryPrice: "340", taxKind: "restaurant",
             taxRate: "", veg: "yes", shortCode: "PT", addonGroups: "", kitchenStation: "Kitchen", course: "1" },
};

/* Companies and what each owed before Fidato (release 42, FIN-3): one row
   per opening bill; a company with none has one row, its bill cells blank. */
export const COMPANIES_SPEC: ImportSpec = {
  sheet: "Companies", what: "companies and their opening bills", filename: "companies-template",
  columns: [
    { header: "Company", field: "name", required: true, also: ["Name", "Company name"],
      note: "As it is on its GST certificate. A company already on the list is kept as it is; its opening bills are added. Repeat the name on a row for each of its bills." },
    { header: "GSTIN", field: "gstin", note: "15 characters. Blank if it has none." },
    { header: "Address", field: "addressLine", note: "" },
    { header: "City", field: "city", note: "" },
    { header: "Contact person", field: "contactName", also: ["Contact"], note: "The person accounts rings." },
    { header: "Phone", field: "phone", note: "" },
    { header: "Credit allowed", field: "creditAllowed",
      note: "yes when its bills may be sent to it (Bill to company). Blank: no." },
    { header: "Credit limit", field: "creditLimit",
      note: "Rupees. Only with credit allowed. Blank: none set, a dash - never 0." },
    { header: "Old bill no.", field: "reference", also: ["Bill no", "Reference", "Old reference"],
      note: "An unpaid bill from the old system: its number. Leave the three bill cells blank for a company that owes nothing." },
    { header: "Bill date", field: "billDate", note: "The old bill's date, as 30/11/2026: before the hotel's first day on Fidato." },
    { header: "Amount", field: "amount", also: ["Bill amount", "Balance"],
      note: "What is still unpaid on that bill, in rupees. An opening balance: never revenue or tax here." },
  ],
  example: { name: "Sharma Engineering Pvt Ltd", gstin: "27AAACS1234F1ZS", addressLine: "12 Station Road",
             city: "Kolhapur", contactName: "Anil Sharma", phone: "9876543210", creditAllowed: "yes",
             creditLimit: "50000", reference: "HM/1042", billDate: "15/10/2026", amount: "8400" },
};

export const TEMPLATE_SPECS: Readonly<Record<string, ImportSpec>> = {
  items: ITEMS_SPEC, "opening-stock": OPENING_STOCK_SPEC, suppliers: SUPPLIERS_SPEC, menu: MENU_SPEC,
  companies: COMPANIES_SPEC,
};

/* ── The template ─────────────────────────────────────────────────── */

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function templateXlsx(spec: ImportSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet(spec.sheet, { views: [{ state: "frozen", ySplit: 1 }] });
  data.columns = spec.columns.map((c) => ({
    header: c.header + (c.required ? "*" : ""), key: c.field,
    width: Math.max(14, c.header.length + 4, (spec.example[c.field] ?? "").length + 12),
    style: { numFmt: "@" },
  }));
  data.getRow(1).font = { bold: true };
  const example = spec.columns.map((c) => spec.example[c.field] ?? "");
  example[0] = `Example: ${example[0]}`;
  data.addRow(example).font = { color: { argb: "FF6B7280" } };

  const help = wb.addWorksheet("Instructions");
  help.columns = [{ width: 20 }, { width: 10 }, { width: 100 }];
  const first = spec.columns[0]!.header;
  [
    [`How to fill the ${spec.sheet} template`],
    [],
    [`One row for each of your ${spec.what}, on the first sheet (${spec.sheet}). Keep its headings as they are.`],
    ["A heading with * must be filled on every row. Leave any other cell blank when you do not know it: a blank is never read as 0."],
    [`Row 2 is an example - its ${first} starts "Example:". It is never imported: delete it or leave it.`],
    ["Write dates as 30/11/2026 (day first). Save as Excel (.xlsx) or CSV."],
    ["Then upload it in Settings, Import data: Check lists every row that is wrong before anything is saved; Import saves."],
    [],
    ["Column", "Needed", "What goes in it"],
    ...spec.columns.map((c) => [c.header, c.required ? "Yes" : "", c.note]),
  ].forEach((r) => help.addRow(r));
  help.getRow(1).font = { bold: true, size: 13 };
  help.getRow(9).font = { bold: true };
  help.getColumn(3).alignment = { wrapText: true, vertical: "top" };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ── Reading one back ─────────────────────────────────────────────── */

export interface ReadFile {
  rows: Record<string, string>[];
  /** Each row's line in the file, for the person to find it. */
  lines: number[];
  /** Headings this does not use: said, never an error. */
  unknown: string[];
}

const cell = (v: unknown): string =>
  v instanceof Date ? (Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10)) : String(v ?? "").trim();

/** A file sent as { name, data: base64 }, read against a spec. A sentence
    when it cannot be: not a file this reads, or a required column missing. */
export async function readImportFile(spec: ImportSpec, file: unknown): Promise<ReadFile | { reason: string }> {
  const f = file as { name?: unknown; data?: unknown } | null;
  const name = typeof f?.name === "string" ? f.name.trim() : "";
  const bytes = Buffer.from(typeof f?.data === "string" ? f.data : "", "base64");
  if (!name || bytes.length === 0) return { reason: "Choose the file." };
  if (bytes.length > 5_000_000) return { reason: "That file is over 5 MB. Split it into smaller files." };
  /* Loaded when a file is read, not with this module: the reservations
     service carries the server's configuration, which the script that makes
     docs/templates does not have. */
  const { fileRows } = await import("./modules/reservations/index.ts");
  const cells = await fileRows(name, bytes);
  if (!Array.isArray(cells)) return cells;

  const headers = (cells[0] ?? []).map(cell);
  const byKey = new Map<string, string>();
  for (const c of spec.columns) for (const h of [c.header, ...(c.also ?? [])]) byKey.set(key(h), c.field);
  const fieldAt = headers.map((h) => byKey.get(key(h)) ?? null);
  const missing = spec.columns.filter((c) => c.required && !fieldAt.includes(c.field)).map((c) => c.header);
  if (missing.length) {
    return { reason: `That file has no ${missing.join(" or ")} column. Start from the template - its headings have to match.` };
  }

  const rows: Record<string, string>[] = [];
  const lines: number[] = [];
  cells.slice(1).forEach((r, i) => {
    if (isExampleRow(r)) return;
    const row: Record<string, string> = {};
    fieldAt.forEach((field, col) => { if (field) row[field] = cell(r[col]); });
    if (Object.values(row).some((v) => v !== "")) { rows.push(row); lines.push(i + 2); }
  });
  return { rows, lines, unknown: headers.filter((h, i) => h && !fieldAt[i]) };
}

/** An import route's rows: the file, read here, or the rows a screen
    already read (the CSV path the room and equipment imports still use). */
export async function importRows(
  spec: ImportSpec, input: { rows?: unknown; file?: unknown },
): Promise<ReadFile | { reason: string }> {
  if (input.file !== undefined) return readImportFile(spec, input.file);
  const rows = Array.isArray(input.rows) ? input.rows as Record<string, string>[] : [];
  return { rows, lines: rows.map((_, i) => i + 2), unknown: [] };
}
