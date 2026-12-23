import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dateShort, dateTime, money } from "@/lib/format";
import { Button, Card, Checkbox, toast } from "@/components/ui";
import { getSuggestions, setCompSet, type Suggestions } from "@/modules/revenue-management/data/suggestions";

/* ══════════════════════════════════════════════════════════════════
   WHAT IS LEFT OF THE SUGGESTED RATES CARD (lane RD, 11 December)

   The owner's yes of 11 December: suggestions, approving them and the floor
   and ceiling live INSIDE the Rates calendar now (inventory/pages/Rates.tsx,
   through this service's front door). What stays here is read where it
   belongs: the approved rates, on the Revenue outlook; which nearby hotels
   count, on Rival prices. Every figure is the server's; a missing one is a
   dash, never a nought.
   ══════════════════════════════════════════════════════════════════ */

const KEY = (code: string) => ["revenue-suggestions", code];

/** Which nearby hotels count (Rival prices). None ticked: every one counts. */
export function NearbyHotelsThatCount({ code }: { code: string }) {
  const q = useQuery({ queryKey: KEY(code), queryFn: () => getSuggestions(code) });
  if (!q.data) return null;
  return <Card><div className="px-4 py-3.5"><CompSet key={q.data.compSet.join("|")} code={code} data={q.data} /></div></Card>;
}

function CompSet({ code, data }: { code: string; data: Suggestions }) {
  const qc = useQueryClient();
  const names = [...new Set([...data.rivals, ...data.compSet])].sort();
  const [picked, setPicked] = useState(new Set(data.compSet));
  const save = useMutation({
    mutationFn: () => setCompSet(code, [...picked]),
    onSuccess: () => { toast.success("Saved: the nearby hotels that count"); void qc.invalidateQueries({ queryKey: KEY(code) }); },
    onError: (e) => toast.error("Not saved", e instanceof Error ? e.message : String(e)),
  });
  return (
    <div>
      <h3 className="text-sm font-semibold tracking-normal text-ink-900">Nearby hotels that count</h3>
      <p className="text-xs text-grey-500 mt-0.5">
        Rivals' prices are each hotel's cheapest room, so they count for the base room type (or the
        one priced lowest that night). None ticked: every nearby hotel counts.
      </p>
      {names.length === 0 ? (
        <p className="text-sm text-grey-600 mt-2">No nearby prices have been checked for these nights.</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
          {names.map((n) => (
            <Checkbox key={n} label={n} checked={picked.has(n)} disabled={!data.mayApprove}
                      onCheckedChange={(on) => setPicked((s) =>
                        new Set(on ? [...s, n] : [...s].filter((x) => x !== n)))} />
          ))}
          {data.mayApprove && (
            <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The approved rates, newest first: quiet rows, not a table (no capital
    labels on a phone). */
export function ApprovedRates({ code }: { code: string }) {
  const q = useQuery({ queryKey: KEY(code), queryFn: () => getSuggestions(code) });
  const history = q.data?.history ?? [];
  return (
    <div>
      <h3 className="text-sm font-semibold tracking-normal text-ink-900">Approved rates</h3>
      {!q.data ? null : history.length === 0 ? (
        <p className="text-sm text-grey-600 mt-1">Nothing approved yet.</p>
      ) : (
        <ul className="mt-1 divide-y divide-grey-100">
          {history.slice(0, 10).map((h) => (
            <li key={`${h.at}/${h.night}/${h.roomType}`} className="py-3 min-h-14 flex flex-col gap-0.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                <span className="text-ink-900 font-medium">{dateShort(h.night)} · {h.roomType}</span>
                <span className="tabular text-grey-700">{money(h.from)} → {money(h.to)}</span>
              </span>
              <span className="text-xs text-grey-500">
                {dateTime(h.at)}{h.by ? ` · ${h.by}` : ""}{h.suggested === null ? "" : ` · suggested ${money(h.suggested)}${!h.rule ? "" : h.back ? `, your own rate from before the rule ${h.rule}` : ` by the rule ${h.rule}`}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
