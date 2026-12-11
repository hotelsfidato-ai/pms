import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/* ══════════════════════════════════════════════════════════════════
   BOTTOM SHEET — a small panel that rises from the foot of a phone
   (lane RD, 11 December, the owner's yes: the Rates calendar's night).

   A Radix dialog, so focus is held inside it, Esc and the X close it, and
   a tap on the dimmed page closes it too: unlike a Dialog it holds no
   half-typed form worth keeping, only one night's figures and one price.
   A grab bar on top, the title beside the X, the safe area under the
   content. 16px top corners, the shadow of a thing that floats. The
   theme's reduced-motion rule stops its rise.
   ══════════════════════════════════════════════════════════════════ */

export function BottomSheet({ open, onOpenChange, title, description, children, className }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Read out with the title; shown under it. */
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink-950/30 motion-fade" />
        <DialogPrimitive.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 bg-white rounded-t-xl shadow-overlay motion-pop",
            "px-5 pt-2 pb-[calc(24px+env(safe-area-inset-bottom))] max-h-[92dvh] overflow-y-auto",
            className,
          )}
        >
          <span aria-hidden className="block w-9 h-1 rounded-full bg-grey-300 mx-auto mb-2.5" />
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <DialogPrimitive.Title className="text-md font-semibold tracking-normal text-ink-900">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label="Close"
              className="-mr-2.5 grid place-items-center size-11 rounded-md text-grey-500 hover:text-ink-900 hover:bg-grey-100">
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          {description && (
            <DialogPrimitive.Description className="text-sm text-grey-500 mb-2">{description}</DialogPrimitive.Description>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
