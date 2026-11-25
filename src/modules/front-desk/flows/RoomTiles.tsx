import { BedDouble } from "lucide-react";
import { cn } from "@/lib/cn";
import { StatusPill, Tooltip } from "@/components/ui";
import type { assignableRooms } from "@/modules/front-desk/data/operations";

/* ══════════════════════════════════════════════════════════════════
   THE ROOMS AS TILES - check-in's grid, for Assign room and Move too
   (UXF-10, UXF-11, D27-400)

   `assignableRooms` decides: the booked type first, each room with its
   housekeeping state, and a room that cannot take the guest shown greyed
   with its reason - hiding it would teach nobody why. Another type is said
   under the number: the booked rate stays (D27-328).
   ══════════════════════════════════════════════════════════════════ */

export type AssignableRoom = Awaited<ReturnType<typeof assignableRooms>>[number];

export function RoomTiles({ rooms, value, onPick, bookedType, allowDirty = false }: {
  rooms: AssignableRoom[];
  value: string;
  onPick: (number: string) => void;
  bookedType: string;
  /** A booking that arrives on a later day: a room dirty now is cleaned by
      then, so it may be picked; it still says "dirty". */
  allowDirty?: boolean;
}) {
  return (
    /* One column on a phone: two cut "inspected" off at 390 px. */
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[240px] overflow-y-auto scrollbar-quiet" data-room-tiles>
      {rooms.map((room) => {
        const allowed = room.allowed || (allowDirty && room.housekeeping === "dirty"
          && room.reason === "Not cleaned yet.");
        const reason = allowed && room.housekeeping === "dirty" ? undefined : room.reason;
        const selected = room.number === value;
        const body = (
          <button
            type="button"
            /* aria-disabled, not disabled (UXF-20): a disabled button takes
               no tap, so its reason could not open on a touch screen. */
            aria-disabled={allowed ? undefined : true}
            onClick={() => { if (allowed) onPick(room.number); }}
            aria-pressed={selected}
            data-room-tile={room.number}
            className={cn(
              "w-full flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 min-h-11 py-1.5 rounded-lg border text-left transition-colors duration-150",
              selected
                ? "border-brand-orange bg-brand-orange-50"
                : allowed
                  ? "border-grey-200 hover:border-grey-300 bg-white"
                  : "border-grey-200 bg-grey-50 cursor-not-allowed opacity-60",
            )}
          >
            <BedDouble className="size-4 text-grey-400 shrink-0" />
            <span className="tabular font-medium text-ink-900">{room.number}</span>
            {room.type !== bookedType && (
              /* On its own line, not cut: every type is listed now (D27-330),
                 and beside a status pill it read "Deluxe ...". */
              <span className="basis-full order-last pl-6 text-2xs text-warning-dark leading-tight">{room.type} (different type)</span>
            )}
            <span className="ml-auto shrink-0">
              <StatusPill
                tone={
                  room.label ? "warning"
                    : room.housekeeping === "inspected" ? "success"
                    : room.housekeeping === "clean" ? "info"
                    : room.housekeeping === "dirty" ? "warning"
                    : "neutral"
                }
              >
                {room.label ?? room.housekeeping}
              </StatusPill>
            </span>
          </button>
        );
        return (
          <li key={room.number}>
            {reason ? <Tooltip content={reason}>{body}</Tooltip> : body}
          </li>
        );
      })}
    </ul>
  );
}
