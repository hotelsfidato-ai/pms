import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Card, Dialog, DialogContent, Field, Input, Page, PageHeader, ReadFailed, Switch, fieldProps, toast,
} from "@/components/ui";
import { addDays, dateShort, dateTime, isoDate } from "@/lib/format";
import { useUi } from "@/lib/ui";
import {
  OTA_KEYS, OTA_LABELS, addRival, getPerOta, getRivals, getRivalsSwitch, removeRival, saveRival, setRivalSwitches,
  setRivalsSwitch, type AreaHotel, type ChosenRival, type RivalInput, type RivalNight, type RivalsSetup,
} from "../data";
import { NIGHTS, RivalWeek } from "./RivalWeek";
import { NearbyHotelsThatCount } from "@/modules/revenue-management";
import { AreaStep, FindFiveDialog, HotelSearch, SetUpDialog, describeHotel } from "./TripAdvisor";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → MODULES AND CONNECTIONS → RIVAL PRICES (D27-270, D7-5,
   release 40)

   ONE PAGE (the owner, 9 December: "combine both of them into one"): a line
   saying which sources are on and when they last ran; your rivals, each
   with a compact week (lowest price, its site, against your own rate) and
   every site under it; then where the prices come from - four switches,
   each off until turned on:
   - prices from TripAdvisor (free, release 40): each rival picked from
     TripAdvisor's list, the next 14 nights, through Xotelo (no key);
   - nearby hotels' lowest price on Google Hotels (SerpApi), the next 30
     nights, Mondays and Thursdays from 06:00: what Suggested rates and the
     Revenue outlook compare with (TripAdvisor's lowest joins them);
   - each chosen rival's price at each OTA, as Google shows it (a rival with
     a Google property);
   - the OTA reader (the owner's own small program) reading each rival's OTA
     pages, only where the site allows.
   Nothing is searched on Google while the server has no key, and the page
   says so. Nothing here changes a price.
   ══════════════════════════════════════════════════════════════════ */

const SETUP = (hotel: string) => ["rivals-per-ota-setup", hotel];

export default function RivalsPrices() {
  const hotel = useUi((s) => s.hotelId);
  return (
    <Page>
      <PageHeader title="Rival prices"
        description="What the hotels you compete with charge, night by night, on each site. Nothing here changes a price." />
      {/* The Rhythm Rule (lane RD): 20px between sections, 12px between cards. */}
      {hotel && (
        <div className="flex flex-col gap-5">
          <SourcesLine hotel={hotel} />
          <section className="flex flex-col gap-3"><Rivals hotel={hotel} /></section>
          <section className="flex flex-col gap-3"><Sources hotel={hotel} /></section>
        </div>
      )}
    </Page>
  );
}

/* ── One line at the top: which sources are on, and when they last ran ── */

function SourcesLine({ hotel }: { hotel: string }) {
  const nearby = useQuery({ queryKey: ["rivals-switch", hotel], queryFn: () => getRivalsSwitch(hotel) });
  const setup = useQuery({ queryKey: SETUP(hotel), queryFn: () => getRivals(hotel) });
  const n = nearby.data;
  const s = setup.data;
  if (!n || !s) return null;
  const when = (on: string | null, verb: string) => (on ? `${verb} ${dateShort(on)}` : "not run yet");
  const on = [
    s.tripadvisorOn ? `TripAdvisor (free), ${when(s.tripadvisorLastRunOn, "last read")}` : null,
    n.isOn ? `nearby hotels on Google, ${when(n.lastRunOn, "last checked")}` : null,
    s.googleOn ? `your rivals on Google, ${when(s.googleLastRunOn, "last checked")}` : null,
    s.sitesOn ? `the sites' own pages, ${s.sitesLastReadAt ? `last read ${dateTime(s.sitesLastReadAt)}` : "not read yet"}` : null,
  ].filter(Boolean);
  return (
    <p className="text-sm text-grey-600 max-w-3xl">
      {on.length > 0
        ? `Prices come from ${on.join("; ")}.`
        : "No source of prices is switched on yet. Switch one on under Where the prices come from."}
    </p>
  );
}

/* ── Your rivals, each with its week ─────────────────────────────── */

function Rivals({ hotel }: { hotel: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SETUP(hotel), queryFn: () => getRivals(hotel) });
  const from = isoDate(new Date());
  const nights = Array.from({ length: NIGHTS }, (_, i) => addDays(from, i));
  const seen = useQuery({
    queryKey: ["rivals-per-ota", hotel, from], queryFn: () => getPerOta(hotel, from, nights[NIGHTS - 1]!) });
  const [editing, setEditing] = useState<ChosenRival | "new" | null>(null);
  const [finding, setFinding] = useState(false);
  const [removing, setRemoving] = useState<ChosenRival | null>(null);
  const done = (what: string) => () => { toast.success(what); void qc.invalidateQueries({ queryKey: SETUP(hotel) }); };
  const remove = useMutation({
    mutationFn: (id: string) => removeRival(hotel, id),
    onSuccess: () => { setRemoving(null); done("Removed")(); },
    onError: (e) => toast.error("Not removed", e instanceof Error ? e.message : undefined),
  });

  const lines = new Map<string, RivalNight>();
  for (const n of seen.data?.nights ?? []) for (const r of n.rivals) lines.set(`${n.date}|${r.id}`, r);

  if (q.isError) return <ReadFailed error={q.error} what="your rivals" onRetry={() => void q.refetch()} />;
  if (!q.data) return null;
  const setup = q.data;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-md font-semibold tracking-normal text-ink-900">Your rivals</h2>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setFinding(true)}>Find my five</Button>
          <Button size="sm" onClick={() => setEditing("new")}>Add a rival</Button>
        </div>
      </div>
      {seen.isError && <ReadFailed error={seen.error} what="the prices by site" onRetry={() => void seen.refetch()} />}
      {setup.rivals.length === 0 && (
        <Card><p className="px-4 py-3.5 text-sm text-grey-600">
          No rivals yet. Add the hotels you compete with by name, or let Find my five propose the nearest ones like yours.
        </p></Card>
      )}
      {setup.rivals.map((r) => (
        <Card key={r.id}>
          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-md font-semibold tracking-normal text-ink-900">{r.name}</h3>
              <p className="text-sm text-grey-500 mt-0.5">
                {[r.tripadvisorKey ? "TripAdvisor" : null, r.googleToken ? "Google" : null,
                  ...OTA_KEYS.filter((k) => r.links[k]).map((k) => OTA_LABELS[k])]
                  .filter(Boolean).join(", ") || "Not picked from TripAdvisor's list yet"}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setRemoving(r)}>Remove</Button>
            </div>
          </div>
          <RivalWeek rival={r} setup={setup} nights={nights} lines={lines} ownRates={seen.data?.ownRates ?? {}} />
        </Card>
      ))}

      {removing && (
        <Dialog open onOpenChange={(open) => { if (!open) setRemoving(null); }}>
          <DialogContent title={`Remove ${removing.name}?`}
            description="The prices already seen for it go too."
            footer={<>
              <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(removing.id)}>Remove</Button>
            </>}>
            <p className="text-sm text-grey-600">It can be added again later.</p>
          </DialogContent>
        </Dialog>
      )}

      {finding && (
        <FindFiveDialog hotel={hotel} setup={setup} onClose={() => setFinding(false)}
          onAdded={() => { setFinding(false); done("Added")(); }} />
      )}

      {editing && (
        <RivalDialog hotel={hotel} setup={setup} rival={editing === "new" ? null : editing}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); done("Saved")(); }} />
      )}
    </>
  );
}

/* ── Where the prices come from: the four switches ───────────────── */

function Sources({ hotel }: { hotel: string }) {
  const qc = useQueryClient();
  const nearby = useQuery({ queryKey: ["rivals-switch", hotel], queryFn: () => getRivalsSwitch(hotel) });
  const setup = useQuery({ queryKey: SETUP(hotel), queryFn: () => getRivals(hotel) });
  const [placing, setPlacing] = useState(false);
  const failed = (e: unknown) => toast.error("Not saved", e instanceof Error ? e.message : undefined);
  const saveNearby = useMutation({
    mutationFn: (isOn: boolean) => setRivalsSwitch(hotel, isOn),
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["rivals-switch", hotel] }); },
    onError: failed,
  });
  const switches = useMutation({
    mutationFn: (body: { googleOn?: boolean; sitesOn?: boolean; tripadvisorOn?: boolean }) => setRivalSwitches(hotel, body),
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: SETUP(hotel) }); },
    onError: failed,
  });
  const n = nearby.data;
  const s = setup.data;

  return (
    <>
      <h2 className="text-md font-semibold tracking-normal text-ink-900">Where the prices come from</h2>
      {nearby.isError && <ReadFailed error={nearby.error} what="the nearby hotels switch" onRetry={() => void nearby.refetch()} />}
      {(n || s) && (
        <Card>
          {s && (
            <div className="px-4 py-3.5">
              <Switch checked={s.tripadvisorOn} disabled={switches.isPending}
                label="Prices from TripAdvisor (free)"
                description={"Each rival picked from TripAdvisor's list: its price on each site, the next 14 nights, "
                  + "on Mondays and Thursdays from 06:00. No key and no account. Suggested rates compare with each rival's lowest."
                  + (s.tripadvisorLastRunOn ? ` Last read ${dateShort(s.tripadvisorLastRunOn)}.` : "")}
                onCheckedChange={(tripadvisorOn) => switches.mutate({ tripadvisorOn })} />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-grey-600 min-w-0">
                  {s.tripadvisorSelfName
                    ? `Your hotel on TripAdvisor: ${s.tripadvisorSelfName}.`
                    : s.tripadvisorArea
                      ? `Your area on TripAdvisor: ${s.tripadvisorArea}. Your own hotel is not picked yet.`
                      : "Where your hotel is on TripAdvisor is not said yet."}
                </p>
                <Button size="sm" variant="ghost" onClick={() => setPlacing(true)}>
                  {s.tripadvisorArea ? "Change" : "Say where"}
                </Button>
              </div>
            </div>
          )}
          {n && (
            <div className="px-4 py-3.5 border-t border-grey-100">
              <Switch checked={n.isOn} disabled={saveNearby.isPending}
                label="Nearby hotels on Google"
                description={"Each nearby hotel's lowest price on Google Hotels, the next 30 nights, on Mondays and "
                  + "Thursdays from 06:00. Suggested rates compare with these. About 260 searches a month."
                  + (n.lastRunOn ? ` Last checked ${dateShort(n.lastRunOn)}.` : "")}
                onCheckedChange={(isOn) => saveNearby.mutate(isOn)} />
            </div>
          )}
          {s && (
            <div className="px-4 py-3.5 border-t border-grey-100">
              <Switch checked={s.googleOn} disabled={switches.isPending}
                label="Your rivals on each site, from Google"
                description={`For each rival with a Google property: the next 7 nights, on Mondays and Thursdays. `
                  + `At most ${s.googleMonthlySearches} searches a month; ${s.googleSearchesThisMonth} used this month.`
                  + (s.googleLastRunOn ? ` Last checked ${dateShort(s.googleLastRunOn)}.` : "")}
                onCheckedChange={(googleOn) => switches.mutate({ googleOn })} />
            </div>
          )}
          {s && (
            <div className="px-4 py-3.5 border-t border-grey-100">
              <Switch checked={s.sitesOn} disabled={switches.isPending}
                label="Read the sites' own pages"
                description="The OTA reader, a small program the owner runs, reads each rival's page on each site slowly, only where the site allows it. A site that blocks it is left for the day."
                onCheckedChange={(sitesOn) => switches.mutate({ sitesOn })} />
            </div>
          )}
          {((n && !n.keySet) || (s && (!s.googleKeySet || !s.readerKeySet))) && (
            <p className="px-4 py-3 text-sm text-grey-600 border-t border-grey-100">
              {[(n && !n.keySet) || (s && !s.googleKeySet) ? "The server has no search key yet (SERPAPI_KEY), so Google is not searched." : null,
                s && !s.readerKeySet ? "The server has no reader key yet (OTA_READER_KEY), so the reader is refused." : null]
                .filter(Boolean).join(" ")}
            </p>
          )}
        </Card>
      )}
      {/* Which nearby hotels the suggestions count (moved here from the
          Revenue outlook, lane RD, 11 December): the revenue service's own
          setting, read and saved through its front door. */}
      <NearbyHotelsThatCount code={hotel} />
      {placing && <SetUpDialog hotel={hotel} onClose={() => setPlacing(false)} />}
    </>
  );
}

/* ── Add or edit a rival: one box, TripAdvisor's list; the rest optional ── */

function RivalDialog({ hotel, setup, rival, onClose, onSaved }: {
  hotel: string; setup: RivalsSetup; rival: ChosenRival | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState<RivalInput>({
    name: rival?.name ?? "", tripadvisorKey: rival?.tripadvisorKey ?? null,
    googleToken: rival?.googleToken ?? "", links: { ...(rival?.links ?? {}) } });
  const [picked, setPicked] = useState<Pick<AreaHotel, "name" | "kind" | "rating" | "reviews"> | null>(
    rival?.tripadvisorKey ? { name: rival.name, kind: null, rating: null, reviews: null } : null);
  const save = useMutation({
    mutationFn: async (): Promise<unknown> => rival ? saveRival(hotel, rival.id, form) : addRival(hotel, form),
    onSuccess: onSaved,
  });
  const error = save.error instanceof Error ? save.error.message : undefined;
  const pick = (h: AreaHotel) => {
    setPicked(h);
    setForm({ ...form, name: h.name, tripadvisorKey: h.key });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title={rival ? `Edit ${rival.name}` : "Add a rival"}
        description="Type part of its name and tap it in TripAdvisor's list for your area. A hotel not in the list can be saved by its name alone."
        footer={<>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!form.name.trim()} onClick={() => save.mutate()}>Save</Button>
        </>}>
        <div className="flex flex-col gap-4">
          {error && <p role="alert" className="text-sm text-brand-red">{error}</p>}
          {!setup.tripadvisorArea && <AreaStep hotel={hotel} onSaved={() => undefined} />}
          {setup.tripadvisorArea && picked && (
            <div className="rounded-lg border border-grey-200 px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base text-ink-900">{picked.name}</p>
                <p className="text-sm text-grey-500">{describeHotel(picked) || "On TripAdvisor"}</p>
              </div>
              <Button size="sm" variant="ghost"
                onClick={() => { setPicked(null); setForm({ ...form, tripadvisorKey: null }); }}>Change</Button>
            </div>
          )}
          {setup.tripadvisorArea && !picked && (
            <HotelSearch hotel={hotel} label="Hotel name" start={rival?.name ?? ""} onPick={pick}
              onType={(name) => setForm({ ...form, name })} />
          )}
          <details className="rounded-lg border border-grey-200">
            <summary className="px-4 py-3 text-sm font-medium text-ink-900 cursor-pointer select-none">More ways (optional)</summary>
            <div className="px-4 pb-4 flex flex-col gap-4">
              <Field label="Google property token" hint="From the hotel's Google Hotels page, through SerpApi. Optional.">
                {(p) => <Input {...fieldProps(p)} value={form.googleToken ?? ""}
                  onChange={(e) => setForm({ ...form, googleToken: e.target.value })} />}
              </Field>
              {OTA_KEYS.map((k) => (
                <Field key={k} label={`${OTA_LABELS[k]} page`}>
                  {(p) => <Input {...fieldProps(p)} type="url" inputMode="url" placeholder="https://"
                    value={form.links[k] ?? ""}
                    onChange={(e) => setForm({ ...form, links: { ...form.links, [k]: e.target.value } })} />}
                </Field>
              ))}
            </div>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
}
