import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Card, Dialog, DialogContent, Field, Input, Page, PageHeader, ReadFailed, Switch, fieldProps, toast,
} from "@/components/ui";
import { addDays, dateShort, isoDate } from "@/lib/format";
import { useUi } from "@/lib/ui";
import {
  OTA_KEYS, OTA_LABELS, addRival, getPerOta, getRivals, getRivalsSwitch, removeRival, saveRival, setRivalSwitches,
  setRivalsSwitch, type ChosenRival, type RivalInput, type RivalNight,
} from "../data";
import { NIGHTS, RivalWeek } from "./RivalWeek";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → MODULES AND CONNECTIONS → RIVAL PRICES (D27-270, D7-5)

   ONE PAGE (the owner, 9 December: "combine both of them into one"): your
   rivals first, each with its next 7 nights on each site, then where the
   prices come from - three switches, each off until turned on:
   - nearby hotels' lowest price on Google Hotels (SerpApi), the next 30
     nights, Mondays and Thursdays from 06:00: what Suggested rates and the
     Revenue outlook compare with;
   - each chosen rival's price at each OTA, as Google shows it (a rival with
     a Google property);
   - the OTA reader (the owner's own small program) reading each rival's OTA
     pages, only where the site allows.
   Nothing is searched while the server has no key, and the page says so.
   Nothing here changes a price.
   ══════════════════════════════════════════════════════════════════ */

export default function RivalsPrices() {
  const hotel = useUi((s) => s.hotelId);
  return (
    <Page>
      <PageHeader title="Rival prices"
        description="What the hotels you compete with charge, night by night, on each site. Nothing here changes a price." />
      {hotel && <Rivals hotel={hotel} />}
      {hotel && <Sources hotel={hotel} />}
    </Page>
  );
}

/* ── Your rivals, each with its week by site ─────────────────────── */

function Rivals({ hotel }: { hotel: string }) {
  const qc = useQueryClient();
  const key = ["rivals-per-ota-setup", hotel];
  const q = useQuery({ queryKey: key, queryFn: () => getRivals(hotel) });
  const from = isoDate(new Date());
  const nights = Array.from({ length: NIGHTS }, (_, i) => addDays(from, i));
  const seen = useQuery({
    queryKey: ["rivals-per-ota", hotel, from], queryFn: () => getPerOta(hotel, from, nights[NIGHTS - 1]!) });
  const [editing, setEditing] = useState<ChosenRival | "new" | null>(null);
  const [removing, setRemoving] = useState<ChosenRival | null>(null);
  const done = (what: string) => () => { toast.success(what); void qc.invalidateQueries({ queryKey: key }); };
  const remove = useMutation({
    mutationFn: (id: string) => removeRival(hotel, id),
    onSuccess: () => { setRemoving(null); done("Removed")(); },
    onError: (e) => toast.error("Not removed", e instanceof Error ? e.message : undefined),
  });

  const lines = new Map<string, RivalNight>();
  for (const n of seen.data?.nights ?? []) for (const r of n.rivals) lines.set(`${n.date}|${r.id}`, r);

  if (q.isError) return <ReadFailed error={q.error} what="your rivals" onRetry={() => void q.refetch()} />;
  if (!q.data) return null;

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-ink-900">Your rivals</h2>
        <Button size="sm" onClick={() => setEditing("new")}>Add a rival</Button>
      </div>
      {seen.isError && <ReadFailed error={seen.error} what="the prices by site" onRetry={() => void seen.refetch()} />}
      {q.data.rivals.length === 0 && (
        <Card><p className="px-4 py-3.5 text-sm text-grey-600">No rivals yet. Add the hotels you compete with.</p></Card>
      )}
      {q.data.rivals.map((r) => (
        <Card key={r.id}>
          <div className="px-4 pt-3.5 pb-1 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-base font-medium text-ink-900">{r.name}</p>
              <p className="text-sm text-grey-600 mt-0.5">
                {[r.googleToken ? "Google" : null, ...OTA_KEYS.filter((k) => r.links[k]).map((k) => OTA_LABELS[k])]
                  .filter(Boolean).join(", ") || "No Google property or site page yet"}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setRemoving(r)}>Remove</Button>
            </div>
          </div>
          <RivalWeek rival={r} nights={nights} lines={lines} />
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

      {editing && (
        <RivalDialog hotel={hotel} rival={editing === "new" ? null : editing}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); done("Saved")(); }} />
      )}
    </>
  );
}

/* ── Where the prices come from: the three switches ──────────────── */

function Sources({ hotel }: { hotel: string }) {
  const qc = useQueryClient();
  const nearby = useQuery({ queryKey: ["rivals-switch", hotel], queryFn: () => getRivalsSwitch(hotel) });
  const setup = useQuery({ queryKey: ["rivals-per-ota-setup", hotel], queryFn: () => getRivals(hotel) });
  const failed = (e: unknown) => toast.error("Not saved", e instanceof Error ? e.message : undefined);
  const saveNearby = useMutation({
    mutationFn: (isOn: boolean) => setRivalsSwitch(hotel, isOn),
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["rivals-switch", hotel] }); },
    onError: failed,
  });
  const switches = useMutation({
    mutationFn: (body: { googleOn?: boolean; sitesOn?: boolean }) => setRivalSwitches(hotel, body),
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["rivals-per-ota-setup", hotel] }); },
    onError: failed,
  });
  const n = nearby.data;
  const s = setup.data;

  return (
    <>
      <h2 className="text-lg font-semibold text-ink-900">Where the prices come from</h2>
      {nearby.isError && <ReadFailed error={nearby.error} what="the nearby hotels switch" onRetry={() => void nearby.refetch()} />}
      {(n || s) && (
        <Card>
          {n && (
            <div className="px-4 py-3.5">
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
    </>
  );
}

function RivalDialog({ hotel, rival, onClose, onSaved }: {
  hotel: string; rival: ChosenRival | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState<RivalInput>({
    name: rival?.name ?? "", googleToken: rival?.googleToken ?? "", links: { ...(rival?.links ?? {}) } });
  const save = useMutation({
    mutationFn: async (): Promise<unknown> => rival ? saveRival(hotel, rival.id, form) : addRival(hotel, form),
    onSuccess: onSaved,
  });
  const error = save.error instanceof Error ? save.error.message : undefined;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent title={rival ? `Edit ${rival.name}` : "Add a rival"}
        description="Its Google property token, and its page on each OTA you want read. Leave out what you do not have."
        footer={<>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!form.name.trim()} onClick={() => save.mutate()}>Save</Button>
        </>}>
        <div className="flex flex-col gap-4">
          {error && <p role="alert" className="text-sm text-brand-red">{error}</p>}
          <Field label="Hotel name" required>
            {(p) => <Input {...fieldProps(p)} value={form.name} maxLength={120}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />}
          </Field>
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
      </DialogContent>
    </Dialog>
  );
}
