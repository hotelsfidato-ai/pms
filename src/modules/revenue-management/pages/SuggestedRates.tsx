import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dateShort, dateTime, money } from "@/lib/format";
import {
  Button, Card, CardBody, Checkbox, DataTable, ErrorState, Field, fieldProps, Input,
  NativeSelect, Skeleton, toast, type Column,
} from "@/components/ui";
import {
  approveRate, getSuggestions, setBounds, setCompSet, type SuggestedNight, type Suggestions,
} from "@/modules/revenue-management/data/suggestions";

/* ══════════════════════════════════════════════════════════════════
   SUGGESTED RATES, WITH ONE-CLICK APPROVE (the owner's D7-4)

   Per room type, the next ninety nights: the rate on Rates now, the
   suggestion and its reason in one line. Approve - the owner, an Admin or
   the GM - changes the rate for that night and room type, and only that;
   the figure can be changed first, inside the floor and ceiling. Nothing
   changes by itself and nothing goes to the booking sites.

   Every figure is the server's; a missing one is a dash, never a nought.
   ══════════════════════════════════════════════════════════════════ */

const rupees = (n: number | null) => (n === null ? "-" : money(n));

export function SuggestedRates({ code, soft = [] }: { code: string; /** The outlook's soft nights: always shown. */ soft?: string[] }) {
  const queries = useQueryClient();
  const q = useQuery({ queryKey: ["revenue-suggestions", code], queryFn: () => getSuggestions(code) });
  const [typeId, setTypeId] = useState("");
  const data = q.data;
  const type = data?.roomTypes.find((t) => t.id === typeId) ?? data?.roomTypes[0];

  const refresh = () => queries.invalidateQueries({ queryKey: ["revenue-suggestions", code] });
  const failed = (e: unknown) => toast.error("Not saved", e instanceof Error ? e.message : String(e));

  return (
    /* A whole row of the Revenue outlook's bento (lane RD). */
    <Card className="col-span-12">
      <CardBody className="sm:px-[18px] sm:py-4">
        <h2 className="text-md font-semibold tracking-normal text-ink-900">Suggested rates</h2>
        <p className="text-sm text-grey-500 mt-0.5 max-w-3xl">
          Worked out when this page opens, for the next ninety nights. Approve changes the rate on
          Rates for that night and room type. Nothing changes by itself, and nothing is sent to the
          booking sites.
        </p>

        {q.isLoading ? <Skeleton className="h-24 mt-3" />
          : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          : !data || !type ? <p className="text-sm text-grey-600 mt-3">This property has no room types yet.</p>
          : (
            <>
              <div className="mt-4 flex flex-wrap items-end gap-3 sm:gap-4">
                <Field label="Room type" className="w-full sm:w-56">
                  {(f) => (
                    <NativeSelect {...fieldProps(f)} value={type.id} onChange={(e) => setTypeId(e.target.value)}>
                      {data.roomTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </NativeSelect>
                  )}
                </Field>
                {!type.follows && (
                  <Bounds key={type.id} code={code} type={type} may={data.mayApprove}
                          onSaved={refresh} onFailed={failed} />
                )}
              </div>

              {type.follows ? (
                <p className="text-sm text-grey-600 mt-4">
                  {type.name} follows {type.follows}: its rate moves when {type.follows}'s does.
                </p>
              ) : type.floor === null || type.ceiling === null ? (
                <p className="text-sm text-grey-600 mt-4">
                  Set a floor and ceiling first. Without them there is no suggestion for {type.name}.
                </p>
              ) : (
                <Nights key={type.id} code={code} data={data} typeName={type.name} soft={soft}
                        nights={data.nights.filter((n) => n.roomTypeId === type.id)}
                        onSaved={refresh} onFailed={failed} />
              )}

              <CompSet code={code} data={data} onSaved={refresh} onFailed={failed} />
              <History data={data} />
            </>
          )}
      </CardBody>
    </Card>
  );
}

function Bounds({ code, type, may, onSaved, onFailed }: {
  code: string; type: Suggestions["roomTypes"][number]; may: boolean;
  onSaved: () => void; onFailed: (e: unknown) => void;
}) {
  const [floor, setFloor] = useState(type.floor === null ? "" : String(type.floor));
  const [ceiling, setCeiling] = useState(type.ceiling === null ? "" : String(type.ceiling));
  const save = useMutation({
    mutationFn: () => setBounds(code, type.id, floor === "" ? null : Number(floor), ceiling === "" ? null : Number(ceiling)),
    onSuccess: () => { toast.success("Floor and ceiling saved"); onSaved(); },
    onError: onFailed,
  });
  if (!may) {
    return (
      <p className="text-sm text-grey-600 pb-2">
        Floor {rupees(type.floor)}, ceiling {rupees(type.ceiling)}. Set by the owner, an administrator or the GM.
      </p>
    );
  }
  return (
    <>
      <Field label="Floor (₹)" className="w-28 sm:w-32">
        {(f) => <Input {...fieldProps(f)} numeric type="number" min={1} value={floor} onChange={(e) => setFloor(e.target.value)} />}
      </Field>
      <Field label="Ceiling (₹)" className="w-28 sm:w-32">
        {(f) => <Input {...fieldProps(f)} numeric type="number" min={1} value={ceiling} onChange={(e) => setCeiling(e.target.value)} />}
      </Field>
      <Button variant="secondary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
    </>
  );
}

const SHOWN = 14;

function Nights({ code, data, nights, typeName, soft, onSaved, onFailed }: {
  code: string; data: Suggestions; nights: SuggestedNight[]; typeName: string; soft: string[];
  onSaved: () => void; onFailed: (e: unknown) => void;
}) {
  /* The figure each row will approve: the suggestion until somebody types another. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const value = (n: SuggestedNight) => typed[n.date] ?? (n.suggested === null ? "" : String(n.suggested));
  const approve = useMutation({
    mutationFn: (n: SuggestedNight) => approveRate(code, n.roomTypeId, n.date, Number(value(n)), n.current!),
    onSuccess: (r, n) => {
      toast.success(`${dateShort(n.date)}: ${money(r.from)} to ${money(r.to)}`, "Approved. The rate on Rates has changed.");
      setTyped(({ [n.date]: _, ...rest }) => rest);
      onSaved();
    },
    onError: onFailed,
  });

  /* THE NEXT FOURTEEN NIGHTS, NOT A WALL OF NINETY (lane RD, second pass):
     the rest open in place. A night already approved, or a soft night of
     the outlook, always shows. Nothing is filtered out of the data. */
  const [all, setAll] = useState(false);
  const approved = new Set(data.history.filter((h) => h.roomType === typeName).map((h) => h.night));
  const keep = new Set(soft);
  const shown = all ? nights : nights.filter((n, i) => i < SHOWN || approved.has(n.date) || keep.has(n.date));

  return (
    <div className="mt-4">
      <ul className="divide-y divide-grey-100 border-t border-grey-100">
        {shown.map((n) => {
          const why = n.line ?? n.why ?? "";
          return (
            /* One level line on a desk: night, now → suggested, Approve; the
               reason under the figures. On a phone: the night and Approve,
               then the figures, then the reason. Not the shared table: its
               phone cards stack capital labels. */
            <li key={n.date} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 min-h-14">
              <span className="col-start-1 row-start-1 text-sm font-medium text-ink-900 whitespace-nowrap">{dateShort(n.date)}</span>
              <span className="col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 flex items-center gap-2 text-sm tabular">
                <span className={n.current === null ? "text-grey-500" : "text-grey-700"}>{rupees(n.current)}</span>
                <span aria-hidden className="text-grey-400">→</span>
                {n.suggested === null ? <span className="text-grey-500">-</span>
                  : data.mayApprove
                    ? <Input numeric type="number" aria-label={`Rate for ${dateShort(n.date)}`} className="w-28"
                             value={value(n)} onChange={(e) => setTyped((t) => ({ ...t, [n.date]: e.target.value }))} />
                    : <span className="font-medium text-ink-900">{money(n.suggested)}</span>}
              </span>
              {data.mayApprove && n.suggested !== null && (
                <span className="col-start-2 row-start-1 sm:col-start-3 justify-self-end">
                  <Button size="sm" disabled={value(n) === "" || Number(value(n)) === n.current}
                          loading={approve.isPending && approve.variables?.date === n.date}
                          onClick={() => approve.mutate(n)}>Approve</Button>
                </span>
              )}
              {why && (
                <p title={why} className="col-span-2 sm:col-start-2 sm:col-span-2 text-xs text-grey-500 truncate">{why}</p>
              )}
              {n.offer && <p className="col-span-2 sm:col-start-2 sm:col-span-2 text-xs text-grey-500">{n.offer}</p>}
            </li>
          );
        })}
      </ul>
      {!all && shown.length < nights.length && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAll(true)}>
          {`Show all ${nights.length} nights`}
        </Button>
      )}
      {!data.mayApprove && (
        <p className="text-xs text-grey-500 mt-2">Approve is for the owner, an administrator or the GM.</p>
      )}
    </div>
  );
}

/* Which nearby hotels count. None ticked: every one rivals' prices found. */
function CompSet({ code, data, onSaved, onFailed }: {
  code: string; data: Suggestions; onSaved: () => void; onFailed: (e: unknown) => void;
}) {
  const names = [...new Set([...data.rivals, ...data.compSet])].sort();
  const [picked, setPicked] = useState(new Set(data.compSet));
  const save = useMutation({
    mutationFn: () => setCompSet(code, [...picked]),
    onSuccess: () => { toast.success("Saved: the nearby hotels that count"); onSaved(); },
    onError: onFailed,
  });
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold tracking-normal text-ink-900">Nearby hotels that count</h3>
      <p className="text-xs text-grey-500 mt-0.5">
        Rivals' prices are each hotel's cheapest room, so they count for the base room type (or the
        one priced lowest that night). None ticked: every nearby hotel counts.
      </p>
      {names.length === 0 ? (
        <p className="text-sm text-grey-600 mt-2">No nearby prices have been checked for these nights.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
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

function History({ data }: { data: Suggestions }) {
  type Row = Suggestions["history"][number];
  const columns: Column<Row>[] = [
    { key: "at", header: "Approved", width: "w-[170px]", cell: (h) => dateTime(h.at) },
    { key: "by", header: "By", cell: (h) => h.by ?? "-" },
    { key: "night", header: "Night", cell: (h) => dateShort(h.night) },
    { key: "type", header: "Room type", hideBelow: "sm", cell: (h) => h.roomType },
    { key: "from", header: "From", numeric: true, cell: (h) => money(h.from) },
    { key: "to", header: "To", numeric: true, cell: (h) => money(h.to) },
    { key: "suggested", header: "Suggested", numeric: true, hideBelow: "md", cell: (h) => rupees(h.suggested) },
  ];
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold tracking-normal text-ink-900 mb-2">Approved rates</h3>
      {data.history.length === 0
        ? <p className="text-sm text-grey-600">Nothing approved yet.</p>
        : <DataTable columns={columns} rows={data.history} rowKey={(h) => `${h.at}/${h.night}`} />}
    </div>
  );
}
