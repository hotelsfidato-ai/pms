import { useState } from "react";
import { Button, Dialog, DialogClose, DialogContent } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   TYPED COUNTS ARE NOT WIPED WITHOUT A QUESTION (UXO-27, 25 November)

   The Day, the place and Closing / Morning each emptied every count typed
   on the sheet at one touch - forty bottles in, a tap on Morning count and
   they were gone. With counts typed, the change now asks first.
   ══════════════════════════════════════════════════════════════════ */
export function useDiscardCounts() {
  const [pending, setPending] = useState<{ n: number; go: () => void } | null>(null);

  /** Run `go` at once when nothing is typed; otherwise ask. */
  const guard = (typed: number, go: () => void) =>
    typed > 0 ? setPending({ n: typed, go }) : go();

  const dialog = (
    <Dialog open={pending !== null} onOpenChange={(o) => { if (!o) setPending(null); }}>
      {pending && (
        <DialogContent size="sm"
          title={`Discard ${pending.n === 1 ? "the typed count" : `${pending.n} typed counts`}?`}>
          <div className="space-y-4">
            <p className="text-base text-grey-700">They are not saved. Save the count first to keep them.</p>
            <div className="flex gap-2">
              <DialogClose asChild>
                <Button variant="secondary" className="h-12 flex-1">Keep them</Button>
              </DialogClose>
              <Button variant="danger" className="h-12 flex-1"
                onClick={() => { pending.go(); setPending(null); }}>
                Discard
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );

  return { guard, dialog };
}
