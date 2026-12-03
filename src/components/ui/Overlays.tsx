import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/* ══════════════════════════════════════════════════════════════════
   OVERLAYS — Radix primitives wearing Fidato clothes.
   Everything that floats gets a shadow; nothing else does.
   Motion comes from the .motion-* classes in styles/theme.css.
   ══════════════════════════════════════════════════════════════════ */

const OVERLAY = "fixed inset-0 z-50 bg-ink-950/25 backdrop-blur-[2px] motion-fade";

/* ── Dialog ────────────────────────────────────────────────────── */

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** sm 420 · md 560 · lg 760 · xl 980 */
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  /** False for a dialog that must be answered: no close button. */
  closable?: boolean;
}

const DIALOG_SIZES = {
  sm: "max-w-[420px]",
  md: "max-w-[560px]",
  lg: "max-w-[760px]",
  xl: "max-w-[980px]",
};

export function DialogContent({
  title, description, children, footer, size = "md", className, closable = true,
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={OVERLAY} />
      {/* A CLICK BESIDE A DIALOG DOES NOT CLOSE IT (PAT-03, D27-400). One
          stray tap on the desk tablet threw away a half-typed check-in, ID
          and all. The X, Cancel and Esc still close every dialog. */}
      <DialogPrimitive.Content
        onInteractOutside={(e) => e.preventDefault()}
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2",
          "bg-white rounded-lg shadow-overlay border border-grey-200",
          "flex flex-col max-h-[calc(100vh-4rem)] motion-pop",
          DIALOG_SIZES[size],
          /* A PHONE GETS A SHEET (R32, the owner's "the mobile version is not
             translating", 2 December): below 768px every dialog rises from
             the foot, full width, over the bar at the foot, with the safe
             area under its buttons. Quick booking's own sheet, made one
             dialog at a time, is now every dialog's. */
          "max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0",
          "max-md:w-full max-md:max-w-none max-md:rounded-b-none max-md:max-h-[92dvh]",
          "max-md:pb-[env(safe-area-inset-bottom)]",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-grey-200 shrink-0">
          <div className="min-w-0">
            <DialogPrimitive.Title className="text-md font-semibold text-ink-900">
              {title}
            </DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="text-sm text-grey-500 mt-1">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          {closable && <DialogPrimitive.Close
            className="text-grey-500 hover:text-ink-900 hover:bg-grey-100 rounded-sm p-1 -m-1 pointer-coarse:p-3.5 pointer-coarse:-m-3.5 transition-colors duration-150"
            aria-label="Close"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>}
        </div>

        <div className="px-5 py-4 overflow-y-auto scrollbar-quiet">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-grey-200 bg-grey-50 rounded-b-lg max-md:rounded-b-none shrink-0">
            {footer}
          </div>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ── Drawer — a Dialog that slides from the right ──────────────── */

export const Drawer = DialogPrimitive.Root;
export const DrawerTrigger = DialogPrimitive.Trigger;
export const DrawerClose = DialogPrimitive.Close;

const DRAWER_WIDTHS = {
  md: "max-w-[420px]",
  lg: "max-w-[620px]",
  /* A stay with a group beside it: the booking and the group's rooms
     side by side, the way a front desk reads a wedding block. */
  xl: "max-w-[980px]",
};

export function DrawerContent({
  title, description, children, footer, width = "md", padded = true, className,
}: Omit<DialogContentProps, "size"> & {
  width?: "md" | "lg" | "xl";
  /** ⚠ ON BY DEFAULT. The body had no padding at all, so the stay panel's
      pill, every row and the Check in button sat flush against the left
      edge — the owner's screenshot of 14 September, "looks terrible and is
      not very readable". Only a list whose rows run edge to edge on
      purpose (notifications) turns it off. */
  padded?: boolean;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={OVERLAY} />
      <DialogPrimitive.Content
        className={cn(
          "fixed right-0 top-0 z-50 h-full w-full bg-white border-l border-grey-200 shadow-overlay",
          "flex flex-col motion-drawer",
          DRAWER_WIDTHS[width],
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-4 sm:px-6 py-4 border-b border-grey-200 shrink-0">
          <div className="min-w-0">
            <DialogPrimitive.Title className="text-md font-semibold text-ink-900">
              {title}
            </DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="text-sm text-grey-500 mt-1">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close
            className="text-grey-500 hover:text-ink-900 hover:bg-grey-100 rounded-sm p-1 -m-1 pointer-coarse:p-3.5 pointer-coarse:-m-3.5 transition-colors duration-150"
            aria-label="Close"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>

        <div
          className={cn(
            "flex-1 overflow-y-auto scrollbar-quiet",
            padded && "px-4 py-5 sm:px-6",
          )}
        >
          {children}
        </div>

        {footer && (
          <div className="flex items-center justify-end gap-2 px-4 sm:px-6 py-3.5 border-t border-grey-200 bg-grey-50 shrink-0">
            {footer}
          </div>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ── Dropdown menu ─────────────────────────────────────────────── */

export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;

export const MENU_SURFACE =
  "z-50 min-w-[180px] bg-white border border-grey-200 rounded-md shadow-popover p-1 motion-menu";

export function DropdownMenuContent({
  children, align = "end", className, sideOffset = 6,
}: {
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
  sideOffset?: number;
}) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(MENU_SURFACE, className)}
      >
        {children}
      </DropdownPrimitive.Content>
    </DropdownPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  children, onSelect, disabled, danger, icon, className,
}: {
  children: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <DropdownPrimitive.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex items-center gap-2.5 px-2.5 py-1.5 rounded-sm text-base cursor-pointer select-none outline-none",
        "transition-colors duration-150",
        "data-[highlighted]:bg-grey-100 data-[highlighted]:text-ink-900",
        "data-[disabled]:text-grey-500 data-[disabled]:cursor-not-allowed data-[disabled]:bg-transparent",
        danger
          ? "text-brand-red data-[highlighted]:bg-brand-red-50 data-[highlighted]:text-brand-red"
          : "text-grey-700",
        "[&>svg]:size-4 [&>svg]:shrink-0",
        className,
      )}
    >
      {icon}
      {children}
    </DropdownPrimitive.Item>
  );
}

export function DropdownMenuSeparator() {
  return <DropdownPrimitive.Separator className="h-px bg-grey-200 my-1 -mx-1" />;
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownPrimitive.Label className="px-2.5 py-1.5 text-xs font-semibold text-grey-600">
      {children}
    </DropdownPrimitive.Label>
  );
}

/* ── Popover ───────────────────────────────────────────────────── */

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

export function PopoverContent({
  children, align = "start", className, sideOffset = 6,
}: {
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
  sideOffset?: number;
}) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 bg-white border border-grey-200 rounded-md shadow-popover motion-menu",
          className,
        )}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

/* ── Tooltip ───────────────────────────────────────────────────── */

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({
  content, children, side = "top",
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}) {
  /* A FINGER OPENS IT TOO (UXF-20, D27-400). Radix opens a tooltip on
     hover and focus only, so on the terminal and a phone a greyed control
     never said why. A touch or pen press toggles it; Radix's own close on
     that same press (pointerdown, then click) is ignored for a moment;
     a tap elsewhere closes it as before.
     ponytail: a 600 ms window, not a per-gesture state machine. */
  const [open, setOpen] = useState(false);
  const tappedAt = useRef(0);
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root delayDuration={400} open={open}
      onOpenChange={(next) => { if (next || performance.now() - tappedAt.current > 600) setOpen(next); }}>
      <TooltipPrimitive.Trigger asChild
        onPointerDown={(e) => {
          if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
          tappedAt.current = performance.now();
          setOpen((o) => !o);
        }}>
        {children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            "z-50 max-w-[260px] px-2.5 py-1.5 rounded-sm motion-menu",
            "bg-ink-900 text-white text-xs leading-snug",
          )}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-ink-900" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/* ── Tabs ──────────────────────────────────────────────────────── */

export const Tabs = TabsPrimitive.Root;

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  /* THE ACTIVE LINE SLIDES (the owner, 2 December: smooth, the Apple way).
     One orange bar under the list, moved to the active tab with transform
     only, so it travels from tab to tab instead of blinking off one and
     on under the next. Measured on every change of the tabs' data-state
     and every resize; the first placing does not animate. */
  const listRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current, bar = barRef.current;
    if (!list || !bar) return;
    const place = () => {
      const tab = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      bar.style.opacity = tab ? "1" : "0";
      if (tab) bar.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`;
    };
    place();
    const raf = requestAnimationFrame(() => bar.setAttribute("data-ready", ""));
    const watch = new MutationObserver(place);
    watch.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-state"] });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    resize?.observe(list);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); resize?.disconnect(); };
  }, []);

  return (
    <TabsPrimitive.List
      ref={listRef}
      className={cn(
        "relative",
        /* overflow-y-hidden: `overflow-x-auto` makes the other axis auto
           as well, and the triggers' -mb-px overlap is one pixel of
           vertical overflow — so Windows drew a small scrollbar beside
           every tab strip. Sideways scrolling on a phone is kept. */
        "flex items-center gap-1 border-b border-grey-200 -mb-px overflow-x-auto overflow-y-hidden scrollbar-quiet",
        className,
      )}
    >
      {children}
      <span
        ref={barRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-brand-orange opacity-0",
          "data-[ready]:transition-transform data-[ready]:duration-[var(--duration-base)] data-[ready]:ease-out",
        )}
      />
    </TabsPrimitive.List>
  );
}

export function TabsTrigger({
  value, children, count,
}: {
  value: string;
  children: ReactNode;
  count?: number;
}) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className={cn(
        "relative px-3 py-2.5 text-base font-medium whitespace-nowrap",
        "text-grey-500 hover:text-ink-900 transition-colors duration-150",
        /* The orange line is TabsList's sliding bar; the border keeps the place. */
        "border-b-2 border-transparent -mb-px",
        "data-[state=active]:text-ink-900",
      )}
    >
      {children}
      {count !== undefined && (
        <span className="ml-1.5 text-2xs text-grey-500 tabular">{count}</span>
      )}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({
  value, children, className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    /* motion-enter: the new tab's content fades in, no movement. */
    <TabsPrimitive.Content value={value} className={cn("pt-5 outline-none motion-enter", className)}>
      {children}
    </TabsPrimitive.Content>
  );
}
