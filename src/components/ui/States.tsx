import type { ReactNode } from "react";
import { AlertCircle, RotateCw, SearchX, Inbox } from "lucide-react";
import { cn } from "@/lib/cn";
import { Link } from "react-router";
import { Button } from "./Button";

/* ══════════════════════════════════════════════════════════════════
   EMPTY / LOADING / ERROR
   Every list screen ships all four states. They live here so they
   read identically everywhere.
   ══════════════════════════════════════════════════════════════════ */

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  /** The next step as a link (PAT-08, VIS-08): where the words already
      name a screen, the button goes there. Ignored when `action` is given.
      Pass it only to someone who may open that screen. */
  to?: string;
  actionLabel?: string;
  className?: string;
  /** Compact variant for inside cards and table bodies. */
  compact?: boolean;
}

export function EmptyState({
  icon, title, description, action, to, actionLabel, className, compact,
}: EmptyStateProps) {
  const next = action ?? (to && actionLabel ? (
    <Button size="sm" variant="secondary" asChild><Link to={to}>{actionLabel}</Link></Button>
  ) : null);
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "py-10 px-6" : "py-16 px-6",
        className,
      )}
    >
      <div className="flex items-center justify-center size-11 rounded-full bg-grey-100 text-grey-400 mb-4 [&>svg]:size-5">
        {icon ?? <Inbox />}
      </div>
      <p className="text-md font-semibold text-ink-900">{title}</p>
      {description && (
        <p className="text-base text-grey-500 mt-1.5 max-w-sm leading-relaxed">{description}</p>
      )}
      {next && <div className="mt-5">{next}</div>}
    </div>
  );
}

/** Distinct from EmptyState: there IS data, the filters just exclude it all. */
export function NoResultsState({
  onClear, className,
}: {
  onClear?: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      compact
      className={className}
      icon={<SearchX />}
      title="No matches"
      description="Nothing matches the current search and filters. Try widening them."
      action={
        onClear && (
          <Button size="sm" variant="secondary" onClick={onClear}>
            Clear filters
          </Button>
        )
      }
    />
  );
}

/**
 * ⚠️ Shows the real error, not a reassuring sentence.
 *
 * "This is usually temporary" was actively misleading: it hid
 * permanent failures behind a retry button.
 *
 * This is an internal back office. The people who see an error are the
 * people who report it, so the message they can read is worth more
 * than a tidy one they cannot act on.
 */
export function ErrorState({
  title,
  description,
  error,
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const detail = describeError(error);
  const body =
    description ?? detail.message ?? "The data could not be loaded.";

  return (
    <div className={cn("flex flex-col items-center justify-center text-center py-14 px-6", className)}>
      <div className="flex items-center justify-center size-11 rounded-full bg-brand-red-50 text-brand-red mb-4">
        <AlertCircle className="size-5" />
      </div>
      <p className="text-md font-semibold text-ink-900">{/* The screen's own title wins ("The rooms did not load"); the
          kind of failure names it only where the screen gave none. */}
        {title ?? detail.title ?? "Something went wrong"}</p>
      <p className="text-base text-grey-500 mt-1.5 max-w-md leading-relaxed">{body}</p>

      {onRetry && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-5"
          onClick={onRetry}
          leadingIcon={<RotateCw className="size-4" />}
        >
          Try again
        </Button>
      )}
    </div>
  );
}

/* ── Skeletons ─────────────────────────────────────────────────── */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      /* motion-skeleton (theme.css): shows only after 150ms, so a fast read
         never flashes grey; it breathes (a filter) while it waits. */
      className={cn("motion-skeleton rounded-sm bg-grey-200/70", className)}
      aria-hidden
    />
  );
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          className={cn("h-3.5", i === lines - 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

/** Matches the DataTable's row rhythm so the swap doesn't jump: a row is
    py-3 around a 21px line plus its hairline, 46px (MOT-06; was 52). */
export function SkeletonTable({ rows = 8, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div role="status" aria-label="Loading">
      <div className="flex items-center gap-4 px-4 h-10 border-b border-grey-200 bg-grey-50">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-2.5 flex-1 max-w-[120px]" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 h-[46px] border-b border-grey-100">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton
              key={c}
              className={cn("h-3.5 flex-1", c === 0 ? "max-w-[180px]" : "max-w-[110px]")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonCards({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)} role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-white border border-grey-200 rounded-lg px-4 py-3.5">
          <Skeleton className="h-4 w-1/2 mb-3" />
          <Skeleton className="h-3 w-1/3 mb-5" />
          <SkeletonText lines={2} />
        </div>
      ))}
    </div>
  );
}

/* ── Inline spinner ────────────────────────────────────────────── */

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn("animate-spin size-4 text-grey-400", className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.2" />
      <path
        d="M12 2a10 10 0 0 1 10 10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ── Error interpretation ──────────────────────────────────────────
   Every read and write goes through the API (src/lib/api.ts), which
   throws an ApiError carrying the HTTP status and the server's own
   sentence. The status decides the title; the sentence stays, because
   the server's reason ("Refunds are for the GM. Ask one of them.") is
   the one thing a clerk can act on. (PAT-21, 25 November: the old
   Firestore branches never fired after the move to the API.)         */

interface ErrorDetail {
  title?: string;
  message?: string;
}

const GENERIC = /^Request failed \(\d+\)\.$/;

export function describeError(error: unknown): ErrorDetail {
  if (!error) return {};
  const raw = error instanceof Error ? error.message : String(error);
  /* Read by shape, not instanceof: under vitest an ApiError keeps its
     status but not its body (MEMORY: ApiError has two shapes). */
  const status = (error as { status?: unknown }).status;
  const said = GENERIC.test(raw) ? undefined : raw;

  if (status === 0) {
    return {
      title: "No connection",
      message: said ?? "Could not reach the server. Showing the last data received.",
    };
  }
  if (status === 401) {
    return { title: "Signed out", message: "Sign in again to carry on." };
  }
  if (status === 403) {
    return {
      title: "Your role cannot do this",
      message: said ?? "The owner or an administrator can change your role in People.",
    };
  }
  if (status === 409) {
    return { title: "Not done", message: said ?? "Nothing was changed." };
  }

  return { message: raw };
}
