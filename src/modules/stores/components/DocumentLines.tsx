import { useState, type ReactNode } from "react";
import { Plus, ScanLine, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Combobox, Input, NativeSelect, toast } from "@/components/ui";
import { itemByBarcode, type StockItem } from "@/modules/stores/data/stores";

/* ══════════════════════════════════════════════════════════════════
   THE MANY-LINE EDITOR (release 43)

   One editor for every store document: a note's item and quantity, a
   supplier bill's store, free quantity, rate, discount, GST % and use-by.
   A line is picked by name or by a scanned code. On a phone each line
   stacks, every box with its own label; from `sm` the labels sit once,
   over the columns. Values stay as typed (strings): the page reads them
   when it saves, and a blank is a blank, never a zero.

   It lives here until the owner says it moves to the shared kit.
   ══════════════════════════════════════════════════════════════════ */

export type LineField = "store" | "free" | "rate" | "discount" | "gst" | "useBy";

export interface EditLine {
  key: number;
  itemId: string;
  quantity: string;
  storeId: string;
  free: string;
  rate: string;
  discount: string;
  gst: string;
  useBy: string;
}

let nextKey = 1;
export const blankLine = (over: Partial<EditLine> = {}): EditLine => ({
  key: nextKey++, itemId: "", quantity: "", storeId: "", free: "", rate: "", discount: "", gst: "", useBy: "", ...over,
});

/** A typed figure as a number; blank is null, never 0. */
export const typed = (s: string): number | null => (s.trim() === "" ? null : Number(s));

const LABELS: Record<LineField | "item" | "quantity", string> = {
  item: "Item", quantity: "How many", store: "Store", free: "Free", rate: "Rate", discount: "Discount ₹",
  gst: "GST %", useBy: "Use by",
};
/* The columns from `sm`: the item wide, each figure narrow, the remove button. */
const WIDTH: Record<LineField | "quantity", string> = {
  quantity: "minmax(84px,1fr)", store: "minmax(120px,1.4fr)", free: "minmax(64px,0.8fr)", rate: "minmax(84px,1fr)",
  discount: "minmax(84px,1fr)", gst: "minmax(64px,0.8fr)", useBy: "minmax(132px,1.2fr)",
};

export function DocumentLines({
  items, lines, onChange, fields = [], stores = [], note, startStoreId = "",
}: {
  items: StockItem[];
  lines: EditLine[];
  onChange: (lines: EditLine[]) => void;
  fields?: LineField[];
  stores?: { id: string; name: string }[];
  /** Under each line: what it shows (held in the store, the line's amount). */
  note?: (line: EditLine, item: StockItem | undefined) => ReactNode;
  /** A new line's store. */
  startStoreId?: string;
}) {
  const [scan, setScan] = useState("");
  const cols = ["quantity", ...fields] as const;
  const template = `minmax(180px,2.4fr) ${cols.map((c) => WIDTH[c]).join(" ")} 40px`;
  const byId = new Map(items.map((i) => [i.id, i]));
  const options = items.filter((i) => i.isActive).map((i) => ({
    value: i.id, label: i.name, description: [i.unit, i.code].filter(Boolean).join(" · "),
  }));
  const set = (key: number, patch: Partial<EditLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  /* A new item's line starts with the item's own GST % (297), as the bill prints it. */
  const pick = (key: number, itemId: string) =>
    set(key, { itemId, ...(fields.includes("gst") ? { gst: byId.get(itemId)?.gstRate?.toString() ?? "" } : {}) });
  const add = () => onChange([...lines, blankLine({ storeId: startStoreId })]);

  const scanned = () => {
    const found = itemByBarcode(items, scan.trim());
    if (!found) { toast.error("No item has that code", "Pick it by name, or put the code on the item first."); return; }
    const open = lines.find((l) => l.itemId === "");
    const line = open ?? blankLine({ storeId: startStoreId });
    const patch = { itemId: found.id, ...(fields.includes("gst") ? { gst: found.gstRate?.toString() ?? "" } : {}) };
    onChange(open ? lines.map((l) => (l.key === open.key ? { ...l, ...patch } : l)) : [...lines, { ...line, ...patch }]);
    setScan("");
  };

  const label = (f: keyof typeof LABELS) => (
    <span className="text-xs font-medium text-grey-500 sm:hidden">{LABELS[f]}</span>
  );

  return (
    <div className="space-y-3" data-document-lines style={{ ["--cols" as string]: template }}>
      <div className="hidden sm:grid gap-3 text-xs font-medium text-grey-500 [grid-template-columns:var(--cols)]">
        <span>{LABELS.item}</span>
        {cols.map((c) => <span key={c} className={c === "store" || c === "useBy" ? "" : "text-right"}>{LABELS[c]}</span>)}
        <span />
      </div>
      {lines.map((l) => {
        const item = byId.get(l.itemId);
        return (
          <div key={l.key} className="border-b border-grey-100 pb-3 sm:pb-2" data-line>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:gap-3 sm:items-center sm:[grid-template-columns:var(--cols)]">
              <div className="col-span-2 sm:col-span-1 flex items-start gap-2 sm:block">
                <label className="flex-1 min-w-0 space-y-1 sm:space-y-0">
                  {label("item")}
                  <Combobox value={l.itemId || undefined} onChange={(v) => pick(l.key, v)} options={options}
                    placeholder="Pick an item" searchPlaceholder="Name or code" emptyMessage="No such item." />
                </label>
                <button type="button" aria-label="Remove this line" onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                  className="sm:hidden mt-6 size-11 shrink-0 grid place-items-center rounded-md text-grey-500 hover:bg-grey-100">
                  <X className="size-4" />
                </button>
              </div>
              <Cell label={label("quantity")}>
                <Input numeric inputMode="decimal" value={l.quantity} placeholder={item?.unit ?? ""}
                  aria-label={`How many${item ? `, in ${item.unit}` : ""}`}
                  onChange={(e) => set(l.key, { quantity: e.target.value })} />
              </Cell>
              {fields.includes("store") && (
                <Cell label={label("store")}>
                  <NativeSelect value={l.storeId} aria-label="Store" onChange={(e) => set(l.key, { storeId: e.target.value })}>
                    <option value="">Which store</option>
                    {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </NativeSelect>
                </Cell>
              )}
              {(["free", "rate", "discount", "gst"] as const).filter((f) => fields.includes(f)).map((f) => (
                <Cell key={f} label={label(f)}>
                  <Input numeric inputMode="decimal" value={l[f]} aria-label={LABELS[f]}
                    onChange={(e) => set(l.key, { [f]: e.target.value })} />
                </Cell>
              ))}
              {fields.includes("useBy") && (
                <Cell label={label("useBy")}>
                  <Input type="date" value={l.useBy} aria-label="Use by" onChange={(e) => set(l.key, { useBy: e.target.value })} />
                </Cell>
              )}
              <button type="button" aria-label="Remove this line" onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                className="hidden sm:grid size-9 place-items-center rounded-md text-grey-500 hover:bg-grey-100">
                <X className="size-4" />
              </button>
            </div>
            {note && <div className="mt-1.5 text-xs text-grey-500 tabular">{note(l, item)}</div>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" size="sm" onClick={add}><Plus className="size-4" />Add a line</Button>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (scan.trim()) scanned(); }}>
          <Input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan a code"
            aria-label="Scan a code" leadingIcon={<ScanLine />} className="w-44" />
        </form>
      </div>
    </div>
  );
}

function Cell({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cn("space-y-1 sm:space-y-0 min-w-0", className)}>{label}{children}</label>;
}
