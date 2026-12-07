import { useEffect, useRef, useState } from "react";
import { Button, Combobox, Dialog, DialogContent, Field, fieldProps, Input, toast } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { addBarcode, removeBarcode, itemByBarcode, type StockItem } from "@/modules/stores/data/stores";

/* ── An item's barcodes, shown and changed (305) ──────────────────── */

/* Each code with who added it and when; Take off for a wrong one; a scan (or
   typing) into the field and Enter adds one. Changing them is `edit`, as
   changing an item is: the screen offers this only to those people. */
export function BarcodesDialog({ code, item, onChanged, onClose }: {
  code: string; item: StockItem; onChanged: () => void; onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const codes = item.barcodes ?? [];
  /* THE CURSOR IN THE BOX, for a scan. Opened from More, the closing menu
     hands focus back to its button after autoFocus has run; focused a frame
     later, the window's focus trap knows the box and brings the cursor back. */
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const f = requestAnimationFrame(() => box.current?.focus());
    return () => cancelAnimationFrame(f);
  }, []);

  const run = async (act: () => Promise<{ ok: true } | { ok: false; reason: string }>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    const res = await act();
    setBusy(false);
    if (!res.ok) return toast.error("Not changed", res.reason);
    after?.();
    onChanged();
  };
  const add = () => {
    const c = typed.trim();
    if (c) void run(() => addBarcode(code, item.id, c), () => setTyped(""));
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`Barcodes - ${item.name}`}
                     description={codes.length === 0 ? "No barcode yet." : undefined}
                     footer={<Button variant="secondary" onClick={onClose}>Done</Button>}>
        <div className="space-y-3">
          {codes.length > 0 && (
            <ul className="divide-y divide-grey-100" data-barcodes="">
              {codes.map((b) => (
                <li key={b.code} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink-900 tabular break-all">{b.code}</p>
                    <p className="text-xs text-grey-500">
                      Added {b.addedBy ? `by ${b.addedBy} ` : ""}on {dateShort(b.addedAt)}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" disabled={busy}
                          onClick={() => void run(() => removeBarcode(code, item.id, b.code))}>
                    Take off
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Field label="Add a barcode" hint="Scan it, or type it and press Enter.">
            {(f) => (
              <div className="flex gap-2">
                <Input {...fieldProps(f)} ref={box} value={typed} autoComplete="off"
                       onChange={(e) => setTyped(e.target.value)}
                       onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
                <Button variant="secondary" disabled={busy || !typed.trim()} onClick={add}>Add</Button>
              </div>
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ══════════════════════════════════════════════════════════════════
   A SCAN PICKS THE ITEM (305, the owner, 6 December)

   A USB scanner types the code and Enter, like a keyboard. The field keeps
   the cursor, so the scan always lands here and never in a quantity.
   A code no item has asks "Which item is this?"; choosing one links the code
   to it (whoever may change an item: the Inventory Manager, hotel manager or
   GM) and carries on with that item. Anyone else carries on unlinked.
   ══════════════════════════════════════════════════════════════════ */

export function ScanItemDialog({ code, items, title, mayLink, unknown: startUnknown, onPick, onLinked, onClose }: {
  code: string;
  items: StockItem[];
  title: string;
  mayLink: boolean;
  /** Start at "Which item is this?" for a code already scanned elsewhere. */
  unknown?: string;
  onPick: (item: StockItem) => void;
  /** A code was linked: the list should be read again. */
  onLinked: () => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [unknown, setUnknown] = useState<string | null>(startUnknown ?? null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);

  const scanned = () => {
    const c = typed.trim();
    if (!c) return;
    const hit = itemByBarcode(items, c);
    if (hit) onPick(hit);
    else { setUnknown(c); setTyped(""); }
  };

  const carryOn = async () => {
    const item = items.find((i) => i.id === chosen);
    if (!item || !unknown || busy) return;
    if (mayLink) {
      setBusy(true);
      const res = await addBarcode(code, item.id, unknown);
      setBusy(false);
      if (!res.ok) return toast.error("Not linked", res.reason);
      toast.success(`Barcode linked to ${item.name}`);
      onLinked();
    }
    onPick(item);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        title={title}
        description={unknown ? `No item has the barcode ${unknown}.` : "Scan the item's barcode."}
        footer={unknown ? (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!chosen || busy} onClick={() => void carryOn()}>
              {busy ? "Linking…" : mayLink ? "Link it and carry on" : "Carry on"}
            </Button>
          </>
        ) : <Button variant="secondary" onClick={onClose}>Cancel</Button>}
      >
        {unknown ? (
          <div className="space-y-3">
            <Field label="Which item is this?" required
                   hint={mayLink
                     ? "The barcode is kept on the item, so the next scan finds it."
                     : "Linking a barcode to an item is for the Inventory Manager, hotel manager or GM, so this one is not kept."}>
              {(f) => (
                <Combobox id={f.id} value={chosen} onChange={setChosen} placeholder="Choose the item"
                          searchPlaceholder="Search the items"
                          options={items.map((i) => ({ value: i.id, label: i.name, description: i.unit }))} />
              )}
            </Field>
          </div>
        ) : (
          <Field label="Barcode" hint="Or close this and use the item's own buttons.">
            {(f) => (
              <Input {...fieldProps(f)} value={typed} autoFocus autoComplete="off"
                     onChange={(e) => setTyped(e.target.value)}
                     onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scanned(); } }} />
            )}
          </Field>
        )}
      </DialogContent>
    </Dialog>
  );
}
