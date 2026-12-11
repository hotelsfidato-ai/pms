import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Plus, SoapDispenserDroplet, X } from "lucide-react";
import { dateShort, moneyPrecise } from "@/lib/format";
import { can } from "@/lib/permissions";
import { useRole } from "@/lib/session";
import {
  Page, PageHeader, Button, Card, CardBody, EmptyState, ErrorState, Skeleton,
  Dialog, DialogContent, Field, fieldProps, Input, NativeSelect, toast,
} from "@/components/ui";
import {
  getRoomAmenities, giveRoomAmenities, type AmenityLine, type RoomAmenities,
} from "@/modules/housekeeping/data/housekeeping";
import { ExportButtons, type ExportColumn } from "@/modules/reports";

/* ══════════════════════════════════════════════════════════════════
   ROOM AMENITIES (release 44, the master's decision 1) - /h/:code/room-amenities

   Give to a room: soap, shampoo, water, from a store (the housekeeping store
   first), on the stay checked in there. One numbered store document
   (AM-2627-0001), printed and undone from the Store. Never charged: a priced
   minibar item goes on the Minibar.
   The report: what was given in a From-To, by day, room and item, at what
   it cost then; a dash when the item has no cost.
   ══════════════════════════════════════════════════════════════════ */

const COLUMNS: ExportColumn<AmenityLine>[] = [
  { label: "Day", value: (r) => r.day, kind: "date" }, { label: "Room", value: (r) => r.room },
  { label: "Booking", value: (r) => r.reference }, { label: "Item", value: (r) => r.item },
  { label: "How many", value: (r) => r.quantity, kind: "count" }, { label: "Unit", value: (r) => r.unit },
  { label: "Cost", value: (r) => r.value, kind: "money" }, { label: "Document", value: (r) => r.number },
  { label: "Given by", value: (r) => r.who },
];
const rupees = (n: number | null) => (n === null ? "-" : moneyPrecise(n));

export default function RoomAmenitiesPage() {
  const { code = "" } = useParams<{ code: string }>();
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null);
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const [giving, setGiving] = useState(false);
  /* The file is the Store's export (screen "store"): shown to those who may take it. */
  const mayExport = can(useRole(), "export", "stock");
  const q = useQuery({
    queryKey: ["room-amenities", code, period?.from, period?.to],
    queryFn: () => getRoomAmenities(code, period?.from, period?.to), enabled: !!code,
  });
  const data = q.data;
  const shown = draft ?? { from: data?.from ?? "", to: data?.to ?? "" };
  const apply = (e: FormEvent) => { e.preventDefault(); setPeriod(shown); setDraft(null); };

  /* Totals by item, for the period: what the rooms used. */
  const byItem = new Map<string, { unit: string; quantity: number; value: number | null }>();
  for (const l of data?.given ?? []) {
    const t = byItem.get(l.item) ?? { unit: l.unit, quantity: 0, value: 0 };
    t.quantity = Math.round((t.quantity + l.quantity) * 1000) / 1000;
    t.value = t.value === null || l.value === null ? null : Math.round((t.value + l.value) * 100) / 100;
    byItem.set(l.item, t);
  }

  return (
    <Page className="max-w-5xl">
      <PageHeader
        title="Room amenities"
        description="Given free to a room, on the stay checked in there. Never on the bill: the minibar charges its own."
        primary={data && (
          <Button variant="primary" onClick={() => setGiving(true)}><SoapDispenserDroplet className="size-4" />Give to a room</Button>
        )}
        exports={mayExport && <ExportButtons screen="store" rows={data?.given} columns={COLUMNS}
          facts={[["Register", "Room amenities"], ["From", shown.from], ["To", shown.to]]} />}
      />
      {q.isLoading ? <Skeleton className="h-48" />
        : q.error && !data ? <Card><ErrorState title="Room amenities did not load" error={q.error} onRetry={() => void q.refetch()} /></Card>
        : data ? (
          <div className="space-y-5">
            <Card>
              <CardBody>
                <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
                  <Field label="From" className="w-40">
                    {(f) => <Input {...fieldProps(f)} type="date" value={shown.from} onChange={(e) => setDraft({ ...shown, from: e.target.value })} />}
                  </Field>
                  <Field label="To" className="w-40">
                    {(f) => <Input {...fieldProps(f)} type="date" value={shown.to} onChange={(e) => setDraft({ ...shown, to: e.target.value })} />}
                  </Field>
                  <Button type="submit" variant="secondary">Show</Button>
                </form>
              </CardBody>
            </Card>
            {data.given.length === 0 ? (
              <Card><EmptyState title="Nothing given in these days" description="What is given to a room shows here, by day, room and item." /></Card>
            ) : (
              <Card>
                <div className="overflow-x-auto" data-amenities>
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="text-xs text-grey-500 text-left">
                        <th className="font-medium px-4 py-2.5">Day</th><th className="font-medium px-3 py-2.5">Room</th>
                        <th className="font-medium px-3 py-2.5">Item</th><th className="font-medium px-3 py-2.5 text-right">How many</th>
                        <th className="font-medium px-3 py-2.5 text-right">Cost</th><th className="font-medium px-4 py-2.5">Document</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.given.map((l, i) => (
                        <tr key={i} className="border-t border-grey-100">
                          <td className="px-4 py-2.5">{dateShort(l.day)}</td>
                          <td className="px-3 py-2.5 tabular">{l.room}<span className="block text-xs text-grey-500">{l.reference ?? "-"}</span></td>
                          <td className="px-3 py-2.5">{l.item}</td>
                          <td className="px-3 py-2.5 text-right tabular">{l.quantity} {l.unit}</td>
                          <td className="px-3 py-2.5 text-right tabular">{rupees(l.value)}</td>
                          <td className="px-4 py-2.5">
                            <Link className="underline" to={`/h/${code}/stores/doc/${l.documentId}`}>{l.number}</Link>
                            <span className="block text-xs text-grey-500">{l.who ?? "-"}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      {[...byItem].map(([item, t]) => (
                        <tr key={item} className="border-t border-grey-200 font-medium">
                          <td className="px-4 py-2" colSpan={2}>All rooms</td><td className="px-3 py-2">{item}</td>
                          <td className="px-3 py-2 text-right tabular">{t.quantity} {t.unit}</td>
                          <td className="px-3 py-2 text-right tabular">{rupees(t.value)}</td><td />
                        </tr>
                      ))}
                    </tfoot>
                  </table>
                </div>
              </Card>
            )}
            {giving && <GiveDialog code={code} data={data} onClose={() => setGiving(false)} />}
          </div>
        ) : null}
    </Page>
  );
}

function GiveDialog({ code, data, onClose }: { code: string; data: RoomAmenities; onClose: () => void }) {
  const qc = useQueryClient();
  const occupied = data.rooms.filter((r) => r.occupied);
  const [room, setRoom] = useState(occupied[0]?.number ?? "");
  const [storeId, setStoreId] = useState(data.stores[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState([{ itemId: "", quantity: "" }]);
  const [busy, setBusy] = useState(false);
  const inStore = data.held.filter((h) => h.storeId === storeId);
  const set = (n: number, patch: Partial<{ itemId: string; quantity: string }>) =>
    setLines((all) => all.map((l, i) => (i === n ? { ...l, ...patch } : l)));

  const save = async () => {
    const filled = lines.filter((l) => l.itemId || l.quantity.trim());
    if (!room) return toast.error("Not given", "Which room? Only a room with a stay checked in.");
    if (filled.length === 0 || filled.some((l) => !l.itemId || !(Number(l.quantity) > 0))) {
      return toast.error("Not given", "Every line: the item and how many, more than zero.");
    }
    setBusy(true);
    const res = await giveRoomAmenities(code, { room, storeId, note: note.trim() || null,
      lines: filled.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })) });
    setBusy(false);
    if (!res.ok) return toast.error("Not given", res.reason);
    toast.success(`Given to room ${room}`, `${res.data?.number ?? ""}: not on the bill.`);
    void qc.invalidateQueries({ queryKey: ["room-amenities", code] });
    void qc.invalidateQueries({ queryKey: ["stores", code] });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="Give to a room" description="From the store, free. The stay checked in to the room is noted."
        footer={<>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>Give</Button>
        </>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Room">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={room} onChange={(e) => setRoom(e.target.value)}>
                  {occupied.length === 0 && <option value="">No room has a stay checked in</option>}
                  {occupied.map((r) => <option key={r.number} value={r.number}>{r.number}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field label="From">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={storeId} onChange={(e) => { setStoreId(e.target.value); setLines([{ itemId: "", quantity: "" }]); }}>
                  {data.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </Field>
          </div>
          {lines.map((l, n) => {
            const held = inStore.find((h) => h.itemId === l.itemId);
            return (
              <div key={n} className="flex flex-wrap items-center gap-2">
                <NativeSelect className="flex-1 min-w-40" aria-label={`Item ${n + 1}`} value={l.itemId}
                  onChange={(e) => set(n, { itemId: e.target.value })}>
                  <option value="">Pick an item</option>
                  {inStore.map((h) => <option key={h.itemId} value={h.itemId}>{h.name} ({h.held} {h.unit} held)</option>)}
                </NativeSelect>
                <Input className="w-24 text-right tabular" inputMode="decimal" aria-label={`How many, item ${n + 1}`}
                  value={l.quantity} onChange={(e) => set(n, { quantity: e.target.value })} />
                <span className="w-12 text-sm text-grey-600">{held?.unit ?? ""}</span>
                <Button size="sm" variant="ghost" aria-label={`Remove item ${n + 1}`}
                  onClick={() => setLines((all) => all.filter((_, i) => i !== n))}><X /></Button>
              </div>
            );
          })}
          <Button variant="secondary" leadingIcon={<Plus />}
            onClick={() => setLines((all) => [...all, { itemId: "", quantity: "" }])}>Add an item</Button>
          {inStore.length === 0 && <p className="text-sm text-grey-600">This store holds nothing now.</p>}
          <Field label="Note, if any">
            {(f) => <Input {...fieldProps(f)} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
