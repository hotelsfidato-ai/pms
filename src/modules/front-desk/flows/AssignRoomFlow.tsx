import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { dateLong } from "@/lib/format";
import {
  Button, Dialog, DialogTrigger, DialogContent,
  StatusPill, toast,
} from "@/components/ui";
import { fetchStays } from "@/modules/front-desk/data/stays";
import { BUSINESS_DATE, type Stay } from "@/data/repositories";
import { assignRoom, assignableRooms } from "@/modules/front-desk/data/operations";
import { RoomTiles } from "./RoomTiles";
import { GuestPreferences, PreferenceMark } from "@/modules/guests";

/* ══════════════════════════════════════════════════════════════════
   ASSIGN A ROOM

   The tape chart's "Assign room" button had no onClick. Not a stub, not
   a placeholder — a button that looked live and did nothing, in the
   header of the screen a clerk reads most.

   WHAT IT DOES THAT CHECK-IN DOES NOT

   CheckInFlow gives a guest a room AT arrival. This gives one the night
   before: a confirmed booking that has a room TYPE and no room number.
   A property that pre-allocates its arrivals could not, because the
   only path to a room assignment ran through checking somebody in.

   THE REFUSALS ARE THE POINT

   A room taken for part of the stay, a room out of service, a guest who
   already has one — each comes back with its reason and the clerk picks
   again. The EXCLUDE constraint on room_assignments is what actually
   guarantees no double-booking; this turns its error into a sentence.
   ══════════════════════════════════════════════════════════════════ */

export function AssignRoomFlow({ hotelId, stay, open: openProp, onOpenChange }: {
  hotelId: string;
  /** FROM THE GUEST'S PANEL (UXF-10, D27-400): this booking, so the list of
      every unplaced booking is skipped; opened by the panel's menu. */
  stay?: Stay;
  open?: boolean; onOpenChange?: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = (o: boolean) => (onOpenChange ? onOpenChange(o) : setOwnOpen(o));
  const [stayId, setStayId] = useState("");
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState(false);

  const stays = useQuery({
    queryKey: ["stays", hotelId, "assign"],
    /* Who is checked in, and every booking still to arrive: all this window
       lists. No end date, as a booking far ahead can be given its room too
       (D27-387, the load test). */
    queryFn: () => fetchStays(hotelId, BUSINESS_DATE, "9999-12-31"),
    enabled: open && !stay,
  });

  /* A booking with no room number is one nobody has placed yet. The
     API answers `roomNumber: ""` for exactly that. */
  const unassigned = (stays.data ?? []).filter(
    (s: Stay) =>
      /* "due-in" is the status for a booking that has not arrived. The
         first version also tested "confirmed", which is not in this
         union at all — the API maps it before the interface sees it. */
      !s.roomNumber && s.status === "due-in",
  );

  const chosen = stay ?? unassigned.find((s) => s.id === stayId) ?? null;

  /* THE ROOMS AS TILES, check-in's (UXF-10): the booked type first, each
     with its housekeeping state, and a room that cannot take this guest on
     the stay's nights - out of service, blocked, somebody in it then -
     greyed with why. Asked from the arrival, so the nights are the stay's
     own (D27-339). The server refuses a real clash anyway. */
  const rooms = useQuery({
    queryKey: ["assignable", hotelId, chosen?.roomType, chosen?.arrival, chosen?.roomNumber, chosen?.departure],
    queryFn: () => assignableRooms(hotelId, chosen!.roomType,
      chosen!.arrival < BUSINESS_DATE ? BUSINESS_DATE : chosen!.arrival, chosen!.roomNumber, chosen!.departure),
    enabled: open && !!chosen,
  });

  const reset = () => { setStayId(""); setRoom(""); };

  const submit = async () => {
    if (!chosen || !room) return;
    setBusy(true);
    const res = await assignRoom(hotelId, chosen.id, room);
    setBusy(false);

    if (!res.ok) return toast.error("Not assigned", res.reason);

    toast.success(
      `${res.guest} is in room ${res.room}`,
      /* Said out loud, because an upgrade nobody mentioned is an
         upgrade nobody charged for. */
      res.typeChanged
        ? `Note: ${res.typeName} is not the room type they booked.`
        : undefined,
    );
    void qc.invalidateQueries();
    reset();
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}
    >
      {!stay && (
        <DialogTrigger asChild>
          <Button variant="secondary" size="sm">
            <Plus className="size-4" />
            Assign room
          </Button>
        </DialogTrigger>
      )}

      <DialogContent
        title={stay ? `Assign a room · ${stay.guest}` : "Assign a room"}
        description={stay
          ? `${stay.roomType}, ${dateLong(stay.arrival)} → ${dateLong(stay.departure)}${stay.roomNumber ? `. Now room ${stay.roomNumber}.` : "."}`
          : `Give an arriving booking a room before they get here. As of ${dateLong(BUSINESS_DATE)}.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary"
              loading={busy}
              disabled={!chosen || !room}
              onClick={() => void submit()}
            >
              <BedDouble className="size-4" />
              Assign the room
            </Button>
          </>
        }
      >
        {stays.isLoading ? (
          <p className="text-base text-grey-500 py-6 text-center">Loading…</p>
        ) : !stay && unassigned.length === 0 ? (
          <div className="text-center py-8">
            <BedDouble className="size-6 text-grey-300 mx-auto mb-3" />
            <p className="text-md font-semibold text-ink-900">
              Every arrival has a room
            </p>
            <p className="text-base text-grey-500 mt-1.5 max-w-sm mx-auto">
              Nothing is waiting to be placed. A booking appears here when it
              is confirmed and has a room type but no room number.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {!stay && <div>
              <p className="text-2xs uppercase tracking-wide text-grey-500 mb-2">
                Waiting for a room · {unassigned.length}
              </p>
              <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                {unassigned.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setStayId(s.id)}
                      className={cn(
                        "w-full text-left rounded-md border p-3 min-h-14",
                        "transition-colors duration-150",
                        s.id === stayId
                          ? "border-brand-orange bg-brand-orange-50"
                          : "border-grey-200 bg-white hover:border-grey-300",
                      )}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base font-medium text-ink-900">
                          {s.guest}
                        </span>
                        <StatusPill tone="neutral">{s.roomType}</StatusPill>
                        <PreferenceMark hotelId={hotelId} guestId={s.guestId} />
                      </div>
                      <p className="text-2xs text-grey-500 tabular mt-0.5">
                        {dateLong(s.arrival)} → {dateLong(s.departure)}
                        {s.reference && ` · ${s.reference}`}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>}

            {/* D27-383 item 10: what the guest likes, before the room is chosen. */}
            {chosen && <GuestPreferences hotelId={hotelId} guestId={chosen.guestId} editable={false} />}
            {chosen && (
              <div>
                <p className="text-2xs uppercase tracking-wide text-grey-500 mb-2">Room</p>
                {rooms.isLoading ? (
                  <p className="text-base text-grey-500 py-3">Reading the rooms…</p>
                ) : rooms.isError ? (
                  <p className="text-base text-brand-red-700 py-3">The rooms could not be read. Try again.</p>
                ) : (
                  /* A booking arriving on a later day may be given a room
                     dirty now: it is cleaned before they come. */
                  <RoomTiles rooms={rooms.data ?? []} value={room} onPick={setRoom}
                    bookedType={chosen.roomType} allowDirty={chosen.arrival > BUSINESS_DATE} />
                )}
                {/* The guest booked a type. Putting them in another one is
                    allowed and worth saying before it happens, not after. */}
                <span className="block text-2xs text-grey-500 mt-1 leading-relaxed">
                  {chosen.guest} booked a {chosen.roomType}. Another type is
                  allowed - it will be noted on the assignment.
                </span>
              </div>
            )}
          </div>
        )}

      </DialogContent>
    </Dialog>
  );
}
