import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { CheckCircle2, AlertCircle, Info, X, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

/* ══════════════════════════════════════════════════════════════════
   TOASTS
   In Phase 1 these also stand in for the side effects the platform
   will really have — sending email, generating a PDF, calling n8n.
   ══════════════════════════════════════════════════════════════════ */

export type ToastTone = "success" | "error" | "info" | "warning";

/** One thing to do from the message: "Undo", "Open the bill" (UXF-21). */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** At most this many on screen; a new one lets the oldest go (UXF-21). */
export const MAX_TOASTS = 3;

export interface Toast {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  action?: ToastAction;
  /** Milliseconds, or Infinity: stays until closed (an error, UXF-21). */
  duration: number;
  /** When it was last raised. A repeat of the same message moves this
      forward instead of adding a second card. */
  shownAt: number;
}

interface ToastStore {
  toasts: Toast[];
  push: (
    toast: Omit<Toast, "id" | "duration" | "shownAt"> & { duration?: number },
  ) => string;
  dismiss: (id: string) => void;
}

let counter = 0;

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  push: ({ duration = 4500, ...toast }) => {
    /* THE SAME MESSAGE TWICE IS NOT TWO PIECES OF NEWS.
       A refusal that cannot be satisfied gets pressed again, and again,
       and the screen fills with identical cards — the owner sent a
       screenshot of five stacked "Could not check out". Stacking makes
       a wall look like five walls, and it buries whatever else the
       screen was trying to say underneath them.

       An identical message still on screen is REFRESHED rather than
       repeated: it moves back to the top of its timer, so pressing
       again feels like the same answer rather than a new one. The id
       is returned as if it were new, because to the caller it is. */
    const key = `${toast.tone}|${toast.title}|${toast.description ?? ""}`;
    const existing = get().toasts.find(
      (t) => `${t.tone}|${t.title}|${t.description ?? ""}` === key);

    if (existing) {
      set((state) => ({
        toasts: state.toasts.map((t) =>
          /* The newer message's action: "Undo" on a second "Roti is
             ready" must undo the second roti, not the first. */
          t.id === existing.id ? { ...t, action: toast.action, duration, shownAt: Date.now() } : t),
      }));
      return existing.id;
    }

    const id = `toast-${++counter}`;
    /* AT MOST THREE (UXF-21). An error now stays until it is closed, so a
       busy hour would otherwise stack them up the screen; the oldest goes. */
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id, duration, shownAt: Date.now() }].slice(-MAX_TOASTS),
    }));
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

type ToastOptions = { action?: ToastAction; duration?: number };

/** Imperative helper so any handler can fire one without a hook. */
export const toast = {
  success: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ tone: "success", title, description, ...options }),
  /* AN ERROR STAYS UNTIL IT IS CLOSED (UXF-21, UXO-08). It carries the
     server's "how to put it right", and at six seconds it was often gone
     before a clerk with a guest in front of them had read it. */
  error: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ tone: "error", title, description, duration: Infinity, ...options }),
  info: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ tone: "info", title, description, ...options }),
  warning: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ tone: "warning", title, description, ...options }),
};

const TONE_STYLES: Record<ToastTone, { icon: typeof Info; className: string }> = {
  success: { icon: CheckCircle2, className: "text-success" },
  error: { icon: AlertCircle, className: "text-brand-red" },
  warning: { icon: TriangleAlert, className: "text-brand-yellow" },
  info: { icon: Info, className: "text-info" },
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div
      /* Never on paper: the Fidato Printer app says "Printing…" while it prints (src/lib/printPage.ts). */
      /* Below 768px, above the bar at the foot (h-14) and the safe area. */
      className="fixed bottom-4 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-[100] flex flex-col gap-2 w-[min(380px,calc(100vw-2rem))] pointer-events-none print:hidden"
      role="region"
      aria-label="Notifications"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}

function ToastItem({ toast: t }: { toast: Toast }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const { icon: Icon, className } = TONE_STYLES[t.tone];

  /* `shownAt` is in the dependencies deliberately. A repeated message
     refreshes it rather than adding a second card, and this is what
     makes the timer restart — without it the toast would vanish on the
     first press's clock while the reader was still reading it. */
  /* It LEAVES the way it came (2 December): marked leaving, it slides back
     into its corner (`motion-toast[data-leaving]`, 200ms) and only then is
     removed. A repeat while it leaves brings it back. */
  const [leaving, setLeaving] = useState(false);
  const gone = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leave = () => {
    setLeaving(true);
    clearTimeout(gone.current);
    gone.current = setTimeout(() => dismiss(t.id), 200);
  };
  useEffect(() => {
    setLeaving(false);
    clearTimeout(gone.current);
    /* Infinity is "until closed": setTimeout would read it as 0. */
    if (!Number.isFinite(t.duration)) return;
    const timer = setTimeout(leave, t.duration);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, t.duration, t.shownAt]);
  useEffect(() => () => clearTimeout(gone.current), []);

  return (
    <div
      data-leaving={leaving ? "" : undefined}
      role="status"
      className={cn(
        /* Leaving, it takes no more presses: an Undo cannot run twice. */
        "pointer-events-auto data-[leaving]:pointer-events-none flex items-start gap-3 p-3.5",
        "bg-white border border-grey-200 rounded-md shadow-overlay",
        "motion-toast",
      )}
    >
      <Icon className={cn("size-4 shrink-0 mt-0.5", className)} />
      <div className="min-w-0 flex-1">
        <p className="text-base font-medium text-ink-900 leading-snug">{t.title}</p>
        {t.description && (
          <p className="text-sm text-grey-500 mt-0.5 leading-snug">{t.description}</p>
        )}
      </div>
      {/* The message's one act (UXF-21): a text button, finger-sized on a
          phone (44px, UXO-08), that closes the message as it acts. */}
      {t.action && (
        <button
          type="button"
          onClick={() => { leave(); t.action!.onClick(); }}
          className="shrink-0 -my-1 px-2 h-7 pointer-coarse:h-11 rounded-sm text-sm font-semibold text-brand-orange-700 hover:text-brand-orange-800 hover:underline underline-offset-4 transition-colors duration-150 ease-out cursor-pointer"
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={leave}
        aria-label="Dismiss"
        className="p-1 -m-1 pointer-coarse:p-3.5 pointer-coarse:-m-3.5 rounded-sm text-grey-500 hover:text-ink-900 transition-colors duration-150 shrink-0"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
