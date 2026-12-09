import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Checkbox, Dialog, DialogContent, Field, Input, ReadFailed, fieldProps, toast } from "@/components/ui";
import { money } from "@/lib/format";
import {
  addRival, findAreaHotels, getFive, setTripAdvisor, type AreaHotel, type RivalsSetup,
} from "../data";

/* ══════════════════════════════════════════════════════════════════
   TRIPADVISOR ON RIVAL PRICES (the owner, 9 December 2026, release 40)

   "I don't want to paste links": a rival is added by typing part of its
   name and tapping it in TripAdvisor's list for the hotel's area. The area
   is said once (a TripAdvisor link of the town or the hotel, or the
   g-code; the server keeps only the g-number). "Find my five" (the owner:
   "I just add the hotel and it gives me the five closest hotels similar to
   mine"): the GM picks this hotel from the same list once, and the PMS
   proposes the five nearest of the same kind and rating; the GM ticks the
   ones to keep. Nothing is added unticked; proposing again is a button.
   ══════════════════════════════════════════════════════════════════ */

const SETUP = (hotel: string) => ["rivals-per-ota-setup", hotel];

export const describeHotel = (h: Pick<AreaHotel, "kind" | "rating" | "reviews">) =>
  [h.kind, h.rating !== null ? `rated ${h.rating}` : null,
   h.reviews !== null ? `${h.reviews.toLocaleString("en-IN")} ${h.reviews === 1 ? "review" : "reviews"}` : null]
    .filter(Boolean).join(" · ");

/** "Where your hotel is on TripAdvisor": the area, said once. */
export function AreaStep({ hotel, onSaved }: { hotel: string; onSaved: () => void }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState("");
  const save = useMutation({
    mutationFn: () => setTripAdvisor(hotel, { area: typed }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: SETUP(hotel) }); onSaved(); },
  });
  return (
    <div className="flex flex-col gap-3">
      {save.error instanceof Error && <p role="alert" className="text-sm text-brand-red">{save.error.message}</p>}
      <Field label="Where your hotel is on TripAdvisor"
        hint="Paste the TripAdvisor link of your town or of your hotel, or its code (like g1010180). Only the code is kept.">
        {(p) => <Input {...fieldProps(p)} value={typed} placeholder="https://www.tripadvisor.in/..."
          onChange={(e) => setTyped(e.target.value)} />}
      </Field>
      <div>
        <Button size="sm" loading={save.isPending} disabled={!typed.trim()} onClick={() => save.mutate()}>Save the area</Button>
      </div>
    </div>
  );
}

/** One box: type part of a name, tap the hotel in the area's list. */
export function HotelSearch({ hotel, label, onPick, onType, start = "" }: {
  hotel: string; label: string; onPick: (h: AreaHotel) => void; onType?: (typed: string) => void; start?: string;
}) {
  const [typed, setTyped] = useState(start);
  const asked = typed.trim().length >= 2;
  const q = useQuery({
    queryKey: ["tripadvisor-hotels", hotel, typed.trim().toLowerCase()],
    queryFn: () => findAreaHotels(hotel, typed.trim()),
    enabled: asked,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return (
    <div className="flex flex-col gap-2">
      <Field label={label} hint="Type part of the name, then tap the hotel.">
        {(p) => <Input {...fieldProps(p)} value={typed} maxLength={80} autoComplete="off"
          onChange={(e) => { setTyped(e.target.value); onType?.(e.target.value); }} />}
      </Field>
      {asked && q.isError && <ReadFailed error={q.error} what="TripAdvisor's list for your area" onRetry={() => void q.refetch()} />}
      {asked && q.isFetching && !q.data && <p className="text-sm text-grey-500">Reading TripAdvisor's list for your area...</p>}
      {asked && q.data && q.data.hotels.length === 0 && (
        <p className="text-sm text-grey-600">
          No hotel of TripAdvisor's {q.data.total} in your area has that in its name.
        </p>
      )}
      {asked && q.data && q.data.hotels.length > 0 && (
        <ul className="rounded-lg border border-grey-200 divide-y divide-grey-100 max-h-72 overflow-y-auto">
          {q.data.hotels.map((h) => (
            <li key={h.key}>
              <button type="button" onClick={() => onPick(h)}
                className="w-full text-left px-4 py-3 min-h-14 hover:bg-grey-50 focus-visible:bg-grey-50 focus-visible:outline-none">
                <span className="block text-base text-ink-900">{h.name}</span>
                <span className="block text-sm text-grey-500">{describeHotel(h) || "No rating on TripAdvisor"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "This is my hotel": this hotel picked from the area's list. */
function SelfStep({ hotel, onSaved }: { hotel: string; onSaved: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (key: string) => setTripAdvisor(hotel, { self: key }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: SETUP(hotel) }); onSaved(); },
    onError: (e) => toast.error("Not saved", e instanceof Error ? e.message : undefined),
  });
  return <HotelSearch hotel={hotel} label="This is my hotel" onPick={(h) => save.mutate(h.key)} />;
}

/** Changing the area, then this hotel. */
export function SetUpDialog({ hotel, onClose }: { hotel: string; onClose: () => void }) {
  const [step, setStep] = useState<"area" | "self">("area");
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="Your hotel on TripAdvisor"
        description="Where it is, and which hotel in TripAdvisor's list is yours."
        footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
        {step === "area"
          ? <AreaStep hotel={hotel} onSaved={() => setStep("self")} />
          : <SelfStep hotel={hotel} onSaved={() => { toast.success("Saved"); onClose(); }} />}
      </DialogContent>
    </Dialog>
  );
}

/** "Find my five": proposals, ticked by the GM, nothing added unticked. */
export function FindFiveDialog({ hotel, setup, onClose, onAdded }: {
  hotel: string; setup: RivalsSetup; onClose: () => void; onAdded: () => void;
}) {
  const ready = !!setup.tripadvisorArea && !!setup.tripadvisorSelf;
  const five = useQuery({ queryKey: ["tripadvisor-five", hotel], queryFn: () => getFive(hotel), enabled: ready });
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const add = useMutation({
    mutationFn: async () => {
      for (const h of five.data?.five.filter((x) => ticked.has(x.key)) ?? []) {
        await addRival(hotel, { name: h.name, tripadvisorKey: h.key, googleToken: null, links: {} });
      }
    },
    onSuccess: onAdded,
  });
  const tick = (key: string, on: boolean) => {
    const next = new Set(ticked);
    if (on) next.add(key); else next.delete(key);
    setTicked(next);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title="Find my five"
        description="The nearest hotels of the same kind and rating as yours, from TripAdvisor. Tick the ones to keep."
        footer={<>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {ready && (
            <Button variant="primary" loading={add.isPending} disabled={ticked.size === 0} onClick={() => add.mutate()}>
              {ticked.size === 0 ? "Add the ticked" : `Add ${ticked.size} ticked`}
            </Button>
          )}
        </>}>
        <div className="flex flex-col gap-4">
          {add.error instanceof Error && <p role="alert" className="text-sm text-brand-red">{add.error.message}</p>}
          {!setup.tripadvisorArea && <AreaStep hotel={hotel} onSaved={() => undefined} />}
          {setup.tripadvisorArea && !setup.tripadvisorSelf && <SelfStep hotel={hotel} onSaved={() => undefined} />}
          {ready && five.isError && <ReadFailed error={five.error} what="the five nearest hotels" onRetry={() => void five.refetch()} />}
          {ready && five.isFetching && !five.data && <p className="text-sm text-grey-500">Reading TripAdvisor's list for your area...</p>}
          {ready && five.data && (
            <>
              <p className="text-sm text-grey-600">
                Yours: {five.data.self.name}
                {describeHotel({ ...five.data.self, reviews: null }) ? ` (${describeHotel({ ...five.data.self, reviews: null })})` : ""}.
                {five.data.ownRate !== null
                  ? ` A hotel whose price is known is kept only within 40% of your ${money(five.data.ownRate)} tonight.` : ""}
              </p>
              {five.data.five.length === 0 && (
                <p className="text-sm text-grey-600">
                  TripAdvisor lists no other hotel of the same kind and rating near yours that is not already a rival.
                </p>
              )}
              {five.data.five.length > 0 && (
                <ul className="rounded-lg border border-grey-200 divide-y divide-grey-100">
                  {five.data.five.map((h) => (
                    <li key={h.key} className="px-4 py-3 min-h-14 flex items-center">
                      <Checkbox checked={ticked.has(h.key)} onCheckedChange={(on) => tick(h.key, on)}
                        label={<span className="block">
                          <span className="block">{h.name}</span>
                          <span className="block text-sm text-grey-500">
                            {[`${h.km.toFixed(1)} km`, describeHotel(h)].filter(Boolean).join(" · ")}
                          </span>
                        </span>} />
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <Button size="sm" variant="ghost" loading={five.isFetching}
                  onClick={() => { setTicked(new Set()); void five.refetch(); }}>Propose again</Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
