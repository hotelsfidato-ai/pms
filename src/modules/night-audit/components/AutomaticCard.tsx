import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import {
  Card, Button, Dialog, DialogContent, DialogClose, Field, fieldProps, Input, NativeSelect,
  Switch, Skeleton, toast,
} from "@/components/ui";
import { getAutomatic, saveAutomatic, type AutomaticSettings, type AutomaticSetup } from "../data/nightAudit";

/* ══════════════════════════════════════════════════════════════════
   THE NIGHT AUDIT'S AUTOMATIC STEPS, PER HOTEL (the owner's D22D-8)

   Four switches, every one off until somebody here puts it on: the audit
   at a set time, what happens to arrivals that never came, a guest still
   in on their departure day kept on, a paid guest due out checked out.
   Off, the audit is the one a person always ran. Shown on Settings ›
   Times and rules; changed by the owner, an Admin or the GM (the server
   asks the same).
   ══════════════════════════════════════════════════════════════════ */

const KEY = (hotelId: string) => ["night-audit-automatic", hotelId];

export function AutomaticCard({ hotelId }: { hotelId: string }) {
  const q = useQuery({ queryKey: KEY(hotelId), queryFn: () => getAutomatic(hotelId), enabled: Boolean(hotelId) });
  const [editing, setEditing] = useState(false);
  if (q.isLoading) return <Skeleton className="h-20 w-full" />;
  const s = q.data;
  if (!s) return null;

  return (
    <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5" data-night-audit-automatic>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3 flex-1 min-w-0">
        <Figure label="Night audit by itself" value={s.auto && s.at ? `At ${s.at}` : "Off"} />
        <Figure label="Arrivals that never came"
          value={s.unarrived === "cancel" ? `Cancelled: ${s.cancelReason ?? "-"}` : "Marked no-show"} />
        <Figure label="Guest still in, due out" value={s.extend ? "Kept one more night" : "Off"} />
        <Figure label="Paid guest due out" value={s.checkOut ? "Checked out" : "Off"} />
      </dl>
      {s.mayChange && <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>}
      {editing && <AutomaticDialog hotelId={hotelId} current={s} onClose={() => setEditing(false)} />}
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-grey-500">{label}</dt>
      <dd className={cn("text-md font-semibold", value === "Off" ? "text-grey-500" : "text-ink-900")}>{value}</dd>
    </div>
  );
}

function AutomaticDialog({ hotelId, current, onClose }: {
  hotelId: string; current: AutomaticSetup; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [s, setS] = useState<AutomaticSettings>({
    auto: current.auto, at: current.at, unarrived: current.unarrived,
    cancelReason: current.cancelReason, extend: current.extend, checkOut: current.checkOut,
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<AutomaticSettings>) => setS((was) => ({ ...was, ...patch }));

  const submit = async () => {
    setBusy(true);
    const res = await saveAutomatic(hotelId, s);
    setBusy(false);
    if (!res.ok) return toast.error("Not saved", res.reason);
    await qc.invalidateQueries({ queryKey: KEY(hotelId) });
    await qc.invalidateQueries({ queryKey: ["night-audit", hotelId] });
    toast.success("Saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Night audit: automatic steps"
        description="Each is off until you put it on. Off, the night audit is run by a person, as always."
        footer={
          <>
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button variant="primary" disabled={busy} onClick={() => void submit()}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Switch checked={s.auto} onCheckedChange={(v) => set({ auto: v })}
            label="Run the night audit by itself"
            description="At the time below, by the hotel's clock, as the Automatic night audit. Anything a person must settle first - a drawer, the till, a guest due out - stops it before anything changes, and the bell tells the GM. A day already behind is closed by a person." />
          {s.auto && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="At" required hint="The first time it comes after the night audit opens. A time after midnight works best, such as 03:00. Before midnight, a paid guest due out is past their check-out time, and only a person can check them out.">
                {(f) => (
                  <Input {...fieldProps(f)} type="time" value={s.at ?? ""}
                    onChange={(e) => set({ at: e.target.value || null })} />
                )}
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Arrivals that never came">
              {(f) => (
                <NativeSelect {...fieldProps(f)} value={s.unarrived}
                  onChange={(e) => set({ unarrived: e.target.value as AutomaticSettings["unarrived"] })}>
                  <option value="no_show">Marked no-show</option>
                  <option value="cancel">Cancelled</option>
                </NativeSelect>
              )}
            </Field>
            {s.unarrived === "cancel" && (
              <Field label="Reason they carry" required hint="Any charge is the booking's own terms.">
                {(f) => (
                  <>
                    <Input {...fieldProps(f)} list="night-audit-cancel-reasons" maxLength={200}
                      value={s.cancelReason ?? ""} onChange={(e) => set({ cancelReason: e.target.value })} />
                    <datalist id="night-audit-cancel-reasons">
                      {current.cancelReasons.map((r) => <option key={r} value={r} />)}
                    </datalist>
                  </>
                )}
              </Field>
            )}
          </div>
          <Switch checked={s.extend} onCheckedChange={(v) => set({ extend: v })}
            label="Keep a guest still in one more night"
            description="A guest due out today and not checked out stays to tomorrow at the stay's rate. No rate for the night, no extension: the audit stops and names the room." />
          <Switch checked={s.checkOut} onCheckedChange={(v) => set({ checkOut: v })}
            label="Check out a paid guest due out"
            description="Only a bill with nothing owed, the tax invoice issued as your check-out issues it. Owing, past the check-out time or foreign: the audit stops and names the room." />
        </div>
      </DialogContent>
    </Dialog>
  );
}
