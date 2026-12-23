import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  Button, Card, CardHeader, Checkbox, Dialog, DialogClose, DialogContent, Field, Input, NativeSelect,
  Page, PageHeader, ReadFailed, Skeleton, Switch, fieldProps, toast,
} from "@/components/ui";
import { useUi } from "@/lib/ui";
import {
  RULES_KEY, addRule, getRules, orderRules, removeRule, saveRule, switchRules,
  type PricingRule, type PricingRules, type RuleDraft, type RuleKind,
} from "@/modules/revenue-management/data/rules";
import { MONTHS, WEEKDAYS, changeInWords, whenWords } from "@/modules/revenue-management/logic/rules";

/* ══════════════════════════════════════════════════════════════════
   REVENUE › SETUP › PRICING RULES (the owner's D22D-4)

   The switch, off at every hotel until the owner, an Admin or the GM puts
   it on, and the hotel's rules in its order. A rule changes the hotel's own
   rate for a night into a SUGGESTION on Rates; a person approves every one.
   Off, this page is the switch alone and Suggested rates is as it was.
   ══════════════════════════════════════════════════════════════════ */

export default function PricingRulesPage() {
  const hotel = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: RULES_KEY(hotel), queryFn: () => getRules(hotel) });
  const [editing, setEditing] = useState<PricingRule | "new" | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: RULES_KEY(hotel) });
    void qc.invalidateQueries({ queryKey: ["revenue-suggestions", hotel] });
  };
  /* A refusal may mean the list moved under us, so it is read again too. */
  const failed = (e: unknown) => { toast.error("Not saved", e instanceof Error ? e.message : undefined); refresh(); };
  const flip = useMutation({
    mutationFn: (on: boolean) => switchRules(hotel, on),
    onSuccess: (_, on) => { toast.success(on ? "Pricing rules are on" : "Pricing rules are off"); refresh(); },
    onError: failed,
  });
  const reorder = useMutation({ mutationFn: (ids: string[]) => orderRules(hotel, ids), onSuccess: refresh, onError: failed });

  const d = q.data;
  const kept = d?.rules.length ?? 0;
  const move = (i: number, by: 1 | -1) => {
    const ids = d!.rules.map((r) => r.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    reorder.mutate(ids);
  };
  const unbounded = d?.roomTypes.filter((t) => !t.follows && (t.floor === null || t.ceiling === null)).map((t) => t.name) ?? [];

  return (
    <Page>
      <PageHeader title="Pricing rules"
        description="A rule suggests a change to your own rate. A person approves every price, on Rates." />
      {q.isError ? <ReadFailed error={q.error} what="the pricing rules" onRetry={() => void q.refetch()} />
        : !d ? <Skeleton className="h-20 w-full" /> : (
        <div className="flex flex-col gap-5">
          <Card className="px-4 py-3.5">
            <Switch checked={d.on} disabled={!d.mayChange || flip.isPending} onCheckedChange={(on) => flip.mutate(on)}
              label="Pricing rules"
              description={d.on
                ? "On. A night a rule fits is suggested by the rule; any other night as before."
                : `Off. Suggested rates work as they did, without rules.${kept ? ` ${kept === 1 ? "The rule you made is" : `The ${kept} rules you made are`} kept.` : ""}`} />
          </Card>
          {d.on && (
            <Card>
              <CardHeader title="Your rules"
                description="Where two fit the same night, the higher one in this list is used. They never add up."
                actions={d.mayChange && <Button variant="primary" onClick={() => setEditing("new")}>Add a rule</Button>} />
              {kept === 0 ? (
                <p className="px-4 py-3.5 text-sm text-grey-600">No rules yet: every night is suggested as before.</p>
              ) : (
                <ul className="divide-y divide-grey-100">
                  {d.rules.map((r, i) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 min-h-14">
                      <span className="min-w-0 flex-1 basis-60">
                        <span className="block text-base font-medium text-ink-900 break-words">{r.name}</span>
                        <span className="block text-sm text-grey-600">{whenWords(r)}. {typesInWords(r, d)}.</span>
                      </span>
                      <span className="text-sm font-medium text-ink-900 tabular sm:w-56">{changeInWords(r)}</span>
                      {d.mayChange && (
                        <span className="flex items-center gap-1 max-sm:w-full max-sm:justify-end">
                          <Button variant="ghost" size="icon" aria-label={`Move ${r.name} up`}
                            disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
                          <Button variant="ghost" size="icon" aria-label={`Move ${r.name} down`}
                            disabled={i === kept - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
                          <Button variant="secondary" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>Edit</Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {d.on && (
            <div className="text-sm text-grey-600 max-w-3xl flex flex-col gap-2">
              <p>
                A rule moves a room type's room only rate; its meal plans follow by their add-ons. A night with no
                rate gets no suggestion, and nothing goes past the room type's floor and ceiling on Rates.
              </p>
              <p>
                When the rule behind an approved price no longer applies, Rates suggests your own rate from before
                it. A person approves that too. A price typed on Rates since is left alone.
              </p>
              {unbounded.length > 0 && (
                <p>No suggestion yet for {unbounded.join(", ")}: set a floor and ceiling on Rates first.</p>
              )}
            </div>
          )}
          {editing && (
            <RuleDialog hotel={hotel} setup={d} rule={editing === "new" ? null : editing}
              onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />
          )}
        </div>
      )}
    </Page>
  );
}

function typesInWords(r: PricingRule, d: PricingRules): string {
  if (r.roomTypeIds === null) return "Every room type";
  const names = d.roomTypes.filter((t) => r.roomTypeIds!.includes(t.id)).map((t) => t.name);
  return names.length ? names.join(", ") : "No room type still in use";
}

/* ── One rule: when, which rooms, how much ───────────────────────── */

const KINDS: { value: RuleKind; label: string }[] = [
  { value: "month", label: "Months of the year" },
  { value: "weekday", label: "Days of the week" },
  { value: "season", label: "A season" },
  { value: "occupancy", label: "How full the room type is" },
  { value: "lead_time", label: "Days before arrival" },
  { value: "last_minute", label: "Last minute" },
];

const text = (n: number | null | undefined) => (n == null ? "" : String(n));
const figure = (s: string) => (s.trim() === "" ? null : Number(s));

function RuleDialog({ hotel, setup, rule, onClose, onSaved }: {
  hotel: string; setup: PricingRules; rule: PricingRule | null; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({
    name: rule?.name ?? "", kind: rule?.kind ?? ("weekday" as RuleKind),
    months: rule?.months ?? [], weekdays: rule?.weekdays ?? [],
    dateFrom: rule?.dateFrom ?? "", dateTo: rule?.dateTo ?? "",
    occFrom: text(rule?.occFrom), occTo: text(rule?.occTo),
    daysFrom: text(rule?.daysFrom), daysTo: text(rule?.daysTo),
    every: !rule || rule.roomTypeIds === null, types: rule?.roomTypeIds ?? [],
    way: rule && rule.change < 0 ? "down" : "up", by: rule ? String(Math.abs(rule.change)) : "",
    unit: rule?.unit ?? ("percent" as PricingRule["unit"]),
    floor: text(rule?.floor), ceiling: text(rule?.ceiling),
  });
  const set = (patch: Partial<typeof f>) => setF((was) => ({ ...was, ...patch }));
  const flip = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);
  /* A type that follows the base type takes its rate from it, so no rule names it. */
  const own = setup.roomTypes.filter((t) => !t.follows);

  const draft = (): RuleDraft => ({
    name: f.name, kind: f.kind, months: f.months, weekdays: f.weekdays,
    dateFrom: f.dateFrom || null, dateTo: f.dateTo || null,
    occFrom: figure(f.occFrom), occTo: figure(f.occTo), daysFrom: figure(f.daysFrom), daysTo: figure(f.daysTo),
    roomTypeIds: f.every ? null : f.types.filter((id) => own.some((t) => t.id === id)),
    change: (f.way === "down" ? -1 : 1) * Math.abs(Number(f.by)), unit: f.unit,
    floor: figure(f.floor), ceiling: figure(f.ceiling),
  });
  const failed = (e: unknown) => toast.error("Not saved", e instanceof Error ? e.message : undefined);
  const save = useMutation({
    mutationFn: () => (rule ? saveRule(hotel, rule.id, draft()) : addRule(hotel, draft())),
    onSuccess: () => { toast.success("Saved", "Rates shows what it suggests. No price has changed."); onSaved(); },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => removeRule(hotel, rule!.id),
    onSuccess: () => { toast.success("Rule removed", "No price has changed."); onSaved(); },
    onError: failed,
  });

  const box = (label: string, key: "occFrom" | "occTo" | "daysFrom" | "daysTo" | "floor" | "ceiling", hint?: string) => (
    <Field label={label} hint={hint}>
      {(p) => <Input {...fieldProps(p)} numeric type="number" inputMode="numeric" min={0} value={f[key]}
        onChange={(e) => set({ [key]: e.target.value })} />}
    </Field>
  );
  const two = "grid gap-3 sm:grid-cols-2";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={rule ? "Edit rule" : "Add a rule"}
        description="It suggests a change to your own rate. Nothing changes until a person approves it on Rates."
        footer={
          <>
            {rule && (
              <Button variant="ghost" className="mr-auto" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>
            )}
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
          </>
        }>
        <div className="flex flex-col gap-4">
          <div className={two}>
            <Field label="Name" required hint="Shown with each suggestion it makes.">
              {(p) => <Input {...fieldProps(p)} maxLength={60} value={f.name} onChange={(e) => set({ name: e.target.value })} />}
            </Field>
            <Field label="Applies by">
              {(p) => (
                <NativeSelect {...fieldProps(p)} value={f.kind} onChange={(e) => set({ kind: e.target.value as RuleKind })}>
                  {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </NativeSelect>
              )}
            </Field>
          </div>

          {f.kind === "month" && (
            <div role="group" aria-label="Months" className="grid grid-cols-4 sm:grid-cols-6 gap-x-3 gap-y-3">
              {MONTHS.map((m, i) => (
                <Checkbox key={m} label={m} checked={f.months.includes(i + 1)} onCheckedChange={() => set({ months: flip(f.months, i + 1) })} />
              ))}
            </div>
          )}
          {f.kind === "weekday" && (
            <div role="group" aria-label="Nights of the week" className="grid grid-cols-4 sm:grid-cols-7 gap-x-3 gap-y-3">
              {WEEKDAYS.map((d, i) => (
                <Checkbox key={d} label={d} checked={f.weekdays.includes(i)} onCheckedChange={() => set({ weekdays: flip(f.weekdays, i) })} />
              ))}
            </div>
          )}
          {f.kind === "season" && (
            <div className={two}>
              {([["dateFrom", "First night"], ["dateTo", "Last night"]] as const).map(([key, label]) => (
                <Field key={key} label={label} required>
                  {(p) => <Input {...fieldProps(p)} type="date" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} />}
                </Field>
              ))}
            </div>
          )}
          {f.kind === "occupancy" && <div className={two}>{box("From, % sold", "occFrom")}{box("To, % sold", "occTo")}</div>}
          {f.kind === "lead_time" && (
            <div className={two}>
              {box("From, days before", "daysFrom")}
              {box("To, days before", "daysTo", "Blank: no end.")}
            </div>
          )}
          {f.kind === "last_minute" && (
            <div className={two}>
              {box("Days before, at most", "daysTo", "0: the day itself only.")}
              {box("Only while this % or less is sold", "occTo", "Blank: however full.")}
            </div>
          )}

          <div role="group" aria-label="Room types" className="flex flex-col gap-3">
            <Checkbox label="Every room type" checked={f.every} onCheckedChange={(every) => set({ every })} />
            {!f.every && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-3 pl-6">
                {own.map((t) => (
                  <Checkbox key={t.id} label={t.name} checked={f.types.includes(t.id)} onCheckedChange={() => set({ types: flip(f.types, t.id) })} />
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-3 grid-cols-3">
            <Field label="Rate goes">
              {(p) => (
                <NativeSelect {...fieldProps(p)} value={f.way} onChange={(e) => set({ way: e.target.value })}>
                  <option value="up">Up</option><option value="down">Down</option>
                </NativeSelect>
              )}
            </Field>
            <Field label="By" required>
              {(p) => <Input {...fieldProps(p)} numeric type="number" inputMode="decimal" min={0} value={f.by} onChange={(e) => set({ by: e.target.value })} />}
            </Field>
            <Field label="In">
              {(p) => (
                <NativeSelect {...fieldProps(p)} value={f.unit} onChange={(e) => set({ unit: e.target.value as PricingRule["unit"] })}>
                  <option value="percent">%</option><option value="rupees">₹</option>
                </NativeSelect>
              )}
            </Field>
          </div>
          <div className={two}>
            {box("Never under, ₹", "floor", "Blank: the room type's floor.")}
            {box("Never over, ₹", "ceiling", "Blank: the room type's ceiling.")}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
