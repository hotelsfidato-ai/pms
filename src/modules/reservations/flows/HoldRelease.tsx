import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, Field, fieldProps, Input, toast } from "@/components/ui";
import type { Stay } from "@/data/repositories";
import { dateCompact } from "@/lib/format";
import { setHold } from "@/modules/reservations/data/groups";

/* ══════════════════════════════════════════════════════════════════
   A WAITING BOOKING'S RELEASE (D22D-6, migration 347)

   Shown only where the hotel has release dates on: the server sends a
   stay's `hold` nowhere else, so with the switch off nothing here draws.
   The words, once, for the lists, the calendar bar and the panel.
   ══════════════════════════════════════════════════════════════════ */

/** "Release 24 Dec, 14:00", or "Past its release, 24 Dec, 14:00". */
export function holdWords(hold: NonNullable<Stay["hold"]>): string {
  const when = `${dateCompact(hold.releaseAt.slice(0, 10))}, ${hold.releaseAt.slice(11, 16)}`;
  return hold.past ? `Past its release, ${when}` : `Release ${when}`;
}

export function HoldMark({ stay }: { stay: Pick<Stay, "hold"> }) {
  if (!stay.hold) return null;
  return (
    <span data-hold-mark className={`block text-sm ${stay.hold.past ? "text-danger font-medium" : "text-grey-600"}`}>
      {holdWords(stay.hold)}
    </span>
  );
}

/** Set, change or clear the release on a Waiting booking: every waiting room
    of its group, as Confirm and Cancel take them. */
export function HoldReleaseFlow({ hotelId, stay, open, onOpenChange }: {
  hotelId: string; stay: Pick<Stay, "id" | "reference" | "arrival" | "hold">;
  open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const [at, setAt] = useState(stay.hold?.releaseAt ?? "");
  const [days, setDays] = useState(stay.hold?.remindDays ? String(stay.hold.remindDays) : "");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();

  const save = async (clear: boolean) => {
    setBusy(true);
    const r = await setHold(hotelId, stay.id, clear ? {} : {
      holdReleaseAt: at, ...(days.trim() ? { holdRemindDays: Number(days) } : {}),
    });
    setBusy(false);
    if (!r.ok) return toast.error("Not saved", r.reason);
    onOpenChange(false);
    toast.success(clear ? "Release cleared" : "Release saved", stay.reference);
    void qc.invalidateQueries();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Release date"
        description="When this Waiting booking is let go if nobody confirms it, and the guest's reminder."
        size="sm"
        footer={
          <div className="flex gap-2 w-full justify-end">
            {stay.hold && (
              <Button variant="secondary" size="lg" loading={busy} onClick={() => void save(true)}>
                Clear the release
              </Button>
            )}
            <Button variant="primary" size="lg" loading={busy} disabled={!at} onClick={() => void save(false)}>
              Save the release
            </Button>
          </div>
        }
      >
        <Field label="Release on" required>
          {(f) => (
            <Input {...fieldProps(f)} type="datetime-local" value={at} max={`${stay.arrival}T23:59`} autoFocus
              onChange={(e) => setAt(e.target.value)} className="h-11" />
          )}
        </Field>
        <Field label="Remind the guest, days before" hint="Blank: no reminder.">
          {(f) => (
            <Input {...fieldProps(f)} inputMode="numeric" value={days}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 2))} className="h-11 tabular" />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
