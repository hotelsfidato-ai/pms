import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Card, Dialog, DialogContent, Field, Input, Page, PageHeader, ReadFailed, Switch, fieldProps, toast,
} from "@/components/ui";
import { dateShort } from "@/lib/format";
import { useUi } from "@/lib/ui";
import {
  OTA_KEYS, OTA_LABELS, addRival, getRivals, getRivalsSwitch, removeRival, saveRival, setRivalSwitches,
  setRivalsSwitch, type ChosenRival, type RivalInput,
} from "../data";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → MODULES AND CONNECTIONS → RIVALS' PRICES (D27-270, D7-5)

   One switch for this hotel: whether nearby hotels' lowest public prices
   are checked (Google Hotels, through SerpApi), the next 30 nights, on
   Mondays and Thursdays from 06:00. Off until switched on. It searches
   nothing while the server has no SERPAPI_KEY, and says so. Revenue
   outlook shows what was found; nothing here changes a price.

   Per OTA (D7-5): the rivals that count, chosen here, and two more
   switches, each off until turned on: Google's price at each OTA for each
   rival with a Google property, and the OTA reader (the owner's own small
   program) reading each rival's OTA pages. What they find is on Rivals'
   prices per OTA.
   ══════════════════════════════════════════════════════════════════ */

export default function RivalsPrices() {
  const hotel = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rivals-switch", hotel], queryFn: () => getRivalsSwitch(hotel), enabled: !!hotel });
  const save = useMutation({
    mutationFn: (isOn: boolean) => setRivalsSwitch(hotel, isOn),
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["rivals-switch", hotel] }); },
    onError: (e) => toast.error("Not saved", e instanceof Error ? e.message : undefined),
  });

  return (
    <Page>
      <PageHeader title="Rivals' prices"
        description="Nearby hotels' lowest public prices, shown beside each suggestion on Revenue outlook. Nothing here changes a price." />
      {q.isError && <ReadFailed error={q.error} what="the rivals' prices switch" onRetry={() => void q.refetch()} />}
      {q.data && (
        <Card>
          <div className="px-4 py-3.5 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-base font-medium text-ink-900">Check nearby hotels' prices</p>
              <p className="text-sm text-grey-600 mt-0.5">
                The next 30 nights, on Mondays and Thursdays from 06:00, the hotel's time:
                each nearby hotel's lowest price on Google Hotels. About 260 searches a month.
              </p>
              {q.data.lastRunOn && (
                <p className="text-sm text-grey-600 mt-0.5">Last checked {dateShort(q.data.lastRunOn)}.</p>
              )}
              {q.data.changedBy && <p className="text-xs text-grey-500 mt-0.5">Last changed by {q.data.changedBy}</p>}
            </div>
            <Switch checked={q.data.isOn} disabled={save.isPending}
              label={<span className="sr-only">Check nearby hotels' prices</span>}
              onCheckedChange={(isOn) => save.mutate(isOn)} />
          </div>
          {!q.data.keySet && (
            <p className="px-4 py-3 text-sm text-grey-600 border-t border-grey-100">
              The server has no search key yet (SERPAPI_KEY), so nothing is checked for any hotel.
            </p>
          )}
        </Card>
      )}
      {hotel && <PerOta hotel={hotel} />}
    </Page>
  );
}

/* ── Per OTA: the two switches and the chosen rivals (D7-5) ──────── */

function PerOta({ hotel }: { hotel: string }) {
  const qc = useQueryClient();
  const key = ["rivals-per-ota-setup", hotel];
  const q = useQuery({ queryKey: key, queryFn: () => getRivals(hotel) });
  const [editing, setEditing] = useState<ChosenRival | "new" | null>(null);
  const [removing, setRemoving] = useState<ChosenRival | null>(null);
  const done = (what: string) => () => { toast.success(what); void qc.invalidateQueries({ queryKey: key }); };
  const failed = (e: unknown) => toast.error("Not saved", e instanceof Error ? e.message : undefined);
  const switches = useMutation({
    mutationFn: (body: { googleOn?: boolean; sitesOn?: boolean }) => setRivalSwitches(hotel, body),
    onSuccess: done("Saved"), onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeRival(hotel, id),
    onSuccess: () => { setRemoving(null); done("Removed")(); }, onError: failed,
  });

  if (q.isError) return <ReadFailed error={q.error} what="the chosen rivals" onRetry={() => void q.refetch()} />;
  if (!q.data) return null;
  const s = q.data;

  return (
    <>
      <Card>
        <div className="px-4 py-3.5">
          <p className="text-base font-medium text-ink-900">Prices per OTA</p>
          <p className="text-sm text-grey-600 mt-0.5">
            What each chosen rival costs on MakeMyTrip, Goibibo, Booking.com, Agoda and Expedia, shown
            on <Link className="underline" to="/settings/connections/rivals-per-ota">Rivals' prices per OTA</Link>.
          </p>
        </div>
        <div className="px-4 py-3.5 border-t border-grey-100">
          <Switch checked={s.googleOn} disabled={switches.isPending}
            label="From Google Hotels"
            description={`For each rival with a Google property: the next 7 nights, on Mondays and Thursdays. `
              + `At most ${s.googleMonthlySearches} searches a month; ${s.googleSearchesThisMonth} used this month.`
              + (s.googleLastRunOn ? ` Last checked ${dateShort(s.googleLastRunOn)}.` : "")}
            onCheckedChange={(googleOn) => switches.mutate({ googleOn })} />
          {!s.googleKeySet && (
            <p className="text-sm text-grey-600 mt-2">The server has no search key yet (SERPAPI_KEY), so nothing is searched.</p>
          )}
        </div>
        <div className="px-4 py-3.5 border-t border-grey-100">
          <Switch checked={s.sitesOn} disabled={switches.isPending}
            label="Read the OTAs' own pages"
            description="The OTA reader, a small program the owner runs, reads each rival's OTA pages slowly, only where the site's robots.txt allows. A site that blocks it is left for the day."
            onCheckedChange={(sitesOn) => switches.mutate({ sitesOn })} />
          {!s.readerKeySet && (
            <p className="text-sm text-grey-600 mt-2">The server has no reader key yet (OTA_READER_KEY), so the reader is refused.</p>
          )}
        </div>
      </Card>

      <Card>
        <div className="px-4 py-3.5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-base font-medium text-ink-900">Chosen rivals</p>
            <p className="text-sm text-grey-600 mt-0.5">The hotels whose prices count for this hotel.</p>
          </div>
          <Button size="sm" onClick={() => setEditing("new")}>Add a rival</Button>
        </div>
        {s.rivals.length === 0 && (
          <p className="px-4 py-3 text-sm text-grey-600 border-t border-grey-100">None chosen yet.</p>
        )}
        {s.rivals.map((r) => (
          <div key={r.id} className="px-4 py-3 border-t border-grey-100 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-base text-ink-900">{r.name}</p>
              <p className="text-sm text-grey-600 mt-0.5">
                {[r.googleToken ? "Google" : null, ...OTA_KEYS.filter((k) => r.links[k]).map((k) => OTA_LABELS[k])]
                  .filter(Boolean).join(", ") || "No Google property or OTA page yet"}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setRemoving(r)}>Remove</Button>
            </div>
          </div>
        ))}
      </Card>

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
