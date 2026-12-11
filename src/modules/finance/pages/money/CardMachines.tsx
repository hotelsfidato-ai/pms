import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useUi } from "@/lib/ui";
import {
  Page, PageHeader, Button, Card, Skeleton, Switch, toast, Dialog, DialogContent, Field, fieldProps, Input,
} from "@/components/ui";
import {
  getCardMachines, cardMachineList, setCardMachineRequired, type CardMachine, type Result,
} from "@/modules/finance/data/money";
import { MoneyList, Explained } from "./MoneyList";

/* ══════════════════════════════════════════════════════════════════
   CARD MACHINES (release 44 FIN2, migration 330): the hotel's card machines -
   a name the desk knows it by, its bank, and the commission % the bank keeps.
   A card payment at the desk or the restaurant may name one; the switch
   makes that compulsory. Accounts › Card reconciliation checks each day's
   card money against the bank's credit. The owner, an administrator and the
   GM change it (the server's rule); a machine that took money is switched
   Off, never deleted.
   ══════════════════════════════════════════════════════════════════ */

export default function CardMachinesPage() {
  const hotelId = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ["card-machines", hotelId], queryFn: () => getCardMachines(hotelId) });
  const [editing, setEditing] = useState<CardMachine | "new" | null>(null);
  const list = cardMachineList(hotelId);

  const done = async (res: Result, said: string) => {
    if (!res.ok) { toast.error("Not saved", res.reason); return false; }
    toast.success(said);
    await qc.invalidateQueries({ queryKey: ["card-machines", hotelId] });
    return true;
  };

  const data = view.data;
  return (
    <Page>
      <PageHeader title="Card machines"
        description="The bank's card machines at the desk and the restaurant, for the card reconciliation." />
      {view.isError ? <p className="text-sm text-brand-red-700">The card machines could not be read. Try again.</p>
        : !data ? <Skeleton className="h-64" /> : (
        <div className="space-y-4">
          <Card className="p-4" data-card-machine-rules>
            <Switch checked={data.required}
              onCheckedChange={(v) => void setCardMachineRequired(hotelId, v)
                .then((r) => done(r, v ? "The machine is now compulsory for card" : "The machine is now optional"))}
              label="The machine is compulsory for card"
              description="On: a card payment at the desk or the restaurant is not taken until it says which machine took it. Off: it may be left out." />
          </Card>
          <MoneyList
            rows={data.machines}
            name={(m) => m.name}
            detail={(m) => [m.bank ?? "No bank named",
              m.commissionPct === null ? "commission -" : `commission ${m.commissionPct}%`].join(" · ")}
            addLabel="Add a machine"
            onAdd={() => setEditing("new")}
            onToggle={(m, on) => void list.change(m.id, { isActive: on })
              .then((r) => done(r, on ? `${m.name} is On` : `${m.name} is Off`))}
            onEdit={(m) => setEditing(m)}
            onDelete={(m) => void list.remove(m.id).then((r) => done(r, `${m.name} deleted`))}
            empty="No card machines yet."
          />
          {editing && (
            <MachineDialog row={editing === "new" ? null : editing} onClose={() => setEditing(null)}
              onSave={async (body) => {
                const res = editing === "new" ? await list.add(body) : await list.change(editing.id, body);
                if (await done(res, "Saved")) setEditing(null);
              }} />
          )}
        </div>
      )}
    </Page>
  );
}

function MachineDialog({ row, onClose, onSave }: {
  row: CardMachine | null;
  onClose: () => void;
  onSave: (body: { name: string; bank: string | null; commissionPct: number | null }) => Promise<void>;
}) {
  const [name, setName] = useState(row?.name ?? "");
  const [bank, setBank] = useState(row?.bank ?? "");
  const [pct, setPct] = useState(row?.commissionPct === null || !row ? "" : String(row.commissionPct));
  const [busy, setBusy] = useState(false);
  const pctValue = pct.trim() === "" ? null : Number(pct);
  const pctWrong = pctValue !== null && !(Number.isFinite(pctValue) && pctValue >= 0 && pctValue < 100);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={row ? `Edit ${row.name}` : "Add a card machine"}
        footer={
          <>
            <Button variant="secondary" className="h-11" onClick={onClose}>Cancel</Button>
            <Button variant="primary" className="h-11" disabled={busy || !name.trim() || pctWrong}
              onClick={() => { setBusy(true); void onSave({ name: name.trim(), bank: bank.trim() || null, commissionPct: pctValue })
                .finally(() => setBusy(false)); }}>
              Save
            </Button>
          </>
        }>
        <Explained why={
          <>
            <p><b>The name</b> is how the desk knows it: "HDFC counter", "ICICI restaurant".</p>
            <p><b>Commission</b> is the % the bank keeps of each day's card money. On ₹10,000 at 1.8% the bank
              credits ₹9,820. Left blank, it is not agreed: the reconciliation asks for the figure from the statement.</p>
          </>
        }>
          <Field label="Name">
            {(f) => <Input {...fieldProps(f)} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field label="Bank">
            {(f) => <Input {...fieldProps(f)} value={bank} maxLength={60} placeholder="-" onChange={(e) => setBank(e.target.value)} />}
          </Field>
          <Field label="Commission %" error={pctWrong ? "A % from 0 to 99.99, or blank." : undefined}>
            {(f) => <Input {...fieldProps(f)} numeric inputMode="decimal" value={pct} placeholder="-"
              onChange={(e) => setPct(e.target.value)} />}
          </Field>
        </Explained>
      </DialogContent>
    </Dialog>
  );
}
