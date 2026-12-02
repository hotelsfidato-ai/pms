import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, Link, useSearchParams } from "react-router";
import { Flame, ArrowLeft, Check, Ban } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUi } from "@/lib/ui";
import { useLiveOrders } from "@/lib/useLiveOrders";
import { useDocumentTitle } from "@/lib/documentTitle";
import { useNewCount } from "@/lib/chime";
import { ChimeSwitch } from "@/components/app/ChimeSwitch";
import { toast } from "@/components/ui";
import { StartHere } from "@/components/app/StartHere";
import { TestHotelStripe } from "@/components/app/TestHotel";
import { getKitchen, moveKitchenLine, type KitchenLine, type KotKind } from "@/modules/pos/data/till";
import { ReadFailed, ReadStale } from "@/components/ui";
import { useRole } from "@/lib/session";
import { KotStatus, useKotSetup } from "@/modules/pos/components/KotStation";
import { mayRingUp } from "@/modules/pos/nav";

/* ══════════════════════════════════════════════════════════════════
   THE PASS

   Until this existed, orders never reached the kitchen at all. A waiter
   rang up a biryani on the till and then walked to the pass and said
   "biryani" — which is exactly what the paper system already did, so
   the till was making nobody's job easier.

   BY DISH, NOT BY TABLE

   A table orders starters, then mains twenty minutes later. The
   starters are served while the mains are still on the fire, and the
   pass needs to know which DISHES are ready, not which tables. So the
   unit here is the line, and a table appears in two columns at once
   whenever that is the truth.

   OLDEST FIRST, ALWAYS

   Sorted by when the kitchen was told, not when it was rung up. A dish
   added to an old order goes to the back of the queue, because that is
   when the kitchen learned about it. The wait is the only number on
   this screen that matters, so it is the largest thing on each ticket.

   A WALL SCREEN

   No sidebar and no navigation, like the terminal. This is read from
   across a hot kitchen, so type is large and the colours carry the
   meaning: a dish waiting over ten minutes turns red whether or not
   anybody is reading the number.
   ══════════════════════════════════════════════════════════════════ */

function useHotel(): string {
  const params = useParams();
  const fallback = useUi((s) => s.hotelId);
  return params.code ?? fallback;
}

/* TWO BUTTONS, Start and Ready (D27-221). A Ready dish leaves this board:
   it is the waiter's now, shown on Tables and the Terminal, where they
   tap Taken when they carry it (D27-222). */
const COLUMNS = [
  { key: "sent", label: "Ordered", next: "preparing" as const, action: "Start" },
  { key: "preparing", label: "On the fire", next: "ready" as const, action: "Ready" },
];

/* What an empty column says — in the column's own words, not "Nothing
   here", which reads the same as a board that failed to load. */
const EMPTY_COLUMN: Record<(typeof COLUMNS)[number]["key"], string> = {
  sent: "Nothing ordered yet.",
  preparing: "Nothing on the fire.",
};

/* The wait's alarm in words: red when late, yellow when warm - the same
   meanings, in each colour's readable step (yellow itself is 1.7:1 on
   white, the kit's warning ink is its text). The edges stay full colour. */
const WAIT_INK = { late: "text-brand-red-700", warm: "text-brand-yellow-800" } as const;

/** This computer's choice of the board's filter (D27-292). */
const KIND_KEY = "pms.kitchen-kind";

/* All, or one KOT kind: "Kitchen", "Bar" (the owner's D27-292). The kit's
   segmented look at a wall screen's height, as By stage / By table. */
function KindFilter({ kinds, value, onChange }: {
  kinds: KotKind[]; value: string; onChange: (v: string) => void;
}) {
  if (kinds.length < 2) return null;
  return (
    <div className="flex items-center gap-0.5 p-[3px] rounded-md bg-grey-100 shrink-0"
         role="group" aria-label="Which KOTs">
      {[{ id: "", name: "All" }, ...kinds].map((k) => (
        <button
          key={k.id || "all"}
          type="button"
          onClick={() => onChange(k.id)}
          aria-pressed={value === k.id}
          className={cn(
            "press-tile h-10 pointer-coarse:min-h-11 px-3.5 rounded-[7px] text-base font-medium whitespace-nowrap cursor-pointer",
            value === k.id
              ? "bg-white text-ink-900 shadow-[0_1px_2px_rgb(3_23_40/0.08)]"
              : "text-grey-600 hover:text-ink-900",
          )}
        >
          {k.name}
        </button>
      ))}
    </div>
  );
}

/** Minutes and seconds, because a kitchen counts in both. */
function waited(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

export default function KitchenPage() {
  const hotelId = useHotel();
  /* The way back to the till, only for somebody who may use it (QA RO-4):
     a chef's "Console" led into the till and its menu editor. */
  const toTill = mayRingUp(useRole());
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  /* ⚠ TWO VIEWS OF ONE BOARD, and a kitchen needs both at different
     moments. BY STAGE is what a chef on a section works from: everything
     that needs starting, everything on the fire. BY TABLE is what the
     person calling the pass works from — "table 7 has been waiting
     eleven minutes and its mains are still on the fire" is a question
     the three columns cannot answer at all, because table 7's dishes are
     scattered across all of them.

     Kept in the URL rather than in state, so a pass screen that reloads
     — and they do, all night — comes back to the view somebody chose. */
  const [params, setParams] = useSearchParams();
  const byTable = params.get("by") === "table";
  const setBy = (v: "stage" | "table") => {
    const next = new URLSearchParams(params);
    if (v === "stage") next.delete("by"); else next.set("by", "table");
    setParams(next, { replace: true });
  };

  /* THE TILL PUSHES. A waiter adds a dish and it lands here, rather
     than up to ten seconds later — and a pass screen lives in a
     background tab, where the browser throttled the old poll to about
     once a minute. */
  const { live } = useLiveOrders(hotelId);

  const board = useQuery({
    queryKey: ["kitchen", hotelId],
    queryFn: () => getKitchen(hotelId),
    /* ⚠ THE POLL STAYS, AND IT IS NOW A FLOOR RATHER THAN THE
       MECHANISM. A live channel that fails quietly is worse than no
       live channel: nobody goes looking, they just stop believing the
       screen. So if the stream drops, this still refreshes — slower,
       and the header says so out loud.

       Sixty seconds while the stream is up, six while it is not. The
       old code polled every ten AND ran a second interval doing the
       same invalidation — two mechanisms for one job, which is how
       they drift. There is one now. */
    refetchInterval: live ? 60_000 : 6_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  /* The wait has to tick between polls, or a ticket sits reading "4m 00s"
     for ten seconds and the number stops meaning anything. */
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  /* THE DISH MOVES AT ONCE (PAT-13, UXO-07, D27-400). It waited for the
     server and a whole re-read of the board, and on a hill-station link
     that wait is what made a chef tap twice. It moves on the tap, as a
     Housekeeping card does; a refusal re-reads the board, which puts it
     back, and says why.

     A READY TAPPED BY MISTAKE COMES BACK: the message carries Undo for
     ten seconds, which puts the dish back on the fire (the server takes
     it back unless the waiter has already taken it). */
  const move = async (
    line: KitchenLine, to: "preparing" | "ready",
  ) => {
    setBusy(line.id);
    const key = ["kitchen", hotelId];
    void qc.cancelQueries({ queryKey: key });
    /* Ready leaves the board; Start (or Undo) puts it on the fire, in its
       place by age - the board is oldest first. */
    qc.setQueryData<KitchenLine[]>(key, (ls) => {
      const rest = ls?.filter((l) => l.id !== line.id);
      return to === "ready" ? rest : rest && [...rest, { ...line, status: to }]
        .sort((a, b) => b.waitedSeconds - a.waitedSeconds);
    });
    const res = await moveKitchenLine(hotelId, line.id, to);
    setBusy(null);
    void qc.invalidateQueries({ queryKey: ["kitchen"] });
    if (!res.ok) return toast.error("Not moved", res.reason ?? "Refused.");
    if (to === "ready") {
      toast.success(`Ready: ${line.qty} × ${line.name}`,
        `${line.table ?? line.orderType.replace(/_/g, " ")} · ${line.orderNo}`,
        { duration: 10_000, action: { label: "Undo", onClick: () => void move(line, "preparing") } });
    }
  };

  /* ALL / KITCHEN / BAR (the owner's D27-292): the bar's screen shows the
     bar's lines, remembered on this computer. A kind that is gone reads as
     All. */
  const setupRead = useKotSetup(hotelId);
  const kinds = setupRead.data?.kinds ?? [];
  const [chosen, setChosen] = useState<string>(() => {
    try { return localStorage.getItem(KIND_KEY) ?? ""; } catch { return ""; }
  });
  const kind = kinds.some((k) => k.id === chosen) ? chosen : "";
  const chooseKind = (v: string) => {
    setChosen(v);
    try { localStorage.setItem(KIND_KEY, v); } catch { /* this device keeps none */ }
  };
  const lines = (board.data ?? []).filter((l) => !kind || l.kindId === kind);
  const working = board.data ? lines.filter((l) => !l.cancelled).length : null;
  /* A NEW TICKET CHIMES (UXO-20, D27-400), and the dishes nobody has
     started are counted in the tab's title. */
  useNewCount("kitchen", board.data ? lines.filter((l) => l.status === "sent" && !l.cancelled).length : undefined);

  /* POS-3. The one screen of 89 with no heading and no tab of its own:
     the board drew "The pass" in a paragraph, so a screen reader found no
     heading and the browser tab read "Fidato PMS". It is a wall screen,
     so it keeps its own slim header rather than a PageHeader — but the
     title in it is the page's h1 and says what the menu says. */
  useDocumentTitle("Kitchen");

  return (
    <div className="fixed inset-0 z-50 bg-grey-100 flex flex-col">
      {/* A TEST HOTEL'S STRIPE (D27-296 (9)): this screen covers the
          shell's, so it draws its own, above everything. */}
      <TestHotelStripe code={hotelId} />
      {/* TWO ROWS ON A PHONE (the owner's D27-293): the name, the count and
          Console, then the two choices under them. A wall screen keeps its
          one row of 64px. At phone width the choices ran off the right edge
          and "22 dishes working" broke over three lines. */}
      <header className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2 px-5 py-2 md:py-0 md:h-16 border-b border-grey-300 bg-white shrink-0">
        <Flame className="size-5 text-brand-orange shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-ink-900 leading-tight">
            Kitchen
          </h1>
          <p className="text-2xs text-grey-500 tabular flex items-center gap-2 whitespace-nowrap">
            {/* A dash until the board has loaded — "0 dishes working" over
                a board that never arrived is the empty-list lie again. */}
            {working ?? "-"} {working === 1 ? "dish" : "dishes"} working
            {/* NAMED, because the failure it describes is invisible.
                A dropped stream leaves a screen that looks exactly
                like a working one until somebody shouts about a dish
                that never appeared. Green means the till reaches this
                screen; amber means it is back on a timer. */}
            <span
              data-live={live ? "yes" : "no"}
              className={cn(
                "inline-flex items-center gap-1 uppercase tracking-wide",
                live ? "text-success" : "text-brand-tangerine-700",
              )}
            >
              <i className={cn(
                "size-1.5 rounded-full",
                live ? "bg-success" : "bg-brand-tangerine",
              )} />
              {live ? "live" : "reconnecting"}
            </span>
          </p>
        </div>
        {/* The kit's segmented control, at a wall screen's height: a
            grey-100 track, the pressed option white with the one small
            lift the look allows. */}
        <div data-kitchen-choices
             className="order-last md:order-none w-full md:w-auto flex items-center gap-2 overflow-x-auto scrollbar-quiet">
        <div className="flex items-center gap-0.5 p-[3px] rounded-md bg-grey-100 shrink-0">
          {([["stage", "By stage"], ["table", "By table"]] as const).map(
            ([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setBy(v)}
                aria-pressed={byTable === (v === "table")}
                className={cn(
                  "press-tile h-10 pointer-coarse:min-h-11 px-3.5 rounded-[7px] text-base font-medium whitespace-nowrap cursor-pointer",
                  byTable === (v === "table")
                    ? "bg-white text-ink-900 shadow-[0_1px_2px_rgb(3_23_40/0.08)]"
                    : "text-grey-600 hover:text-ink-900",
                )}
              >
                {label}
              </button>
            ))}
        </div>
        <KindFilter kinds={kinds} value={kind} onChange={chooseKind} />
        <ChimeSwitch />
        </div>
        {toTill && (
          <Link
            to={`/pos/${hotelId}/till`}
            className="press inline-flex items-center gap-2 h-12 px-4 rounded-full border border-grey-300 bg-white text-base font-medium text-ink-900 hover:bg-grey-50 hover:border-grey-400 shrink-0"
          >
            <ArrowLeft className="size-4" />
            Console
          </Link>
        )}
      </header>

      <KotStatus hotelId={hotelId} className="mx-5 mt-3 shrink-0" />

      {/* A refresh that failed while the board was already up: the
          tickets stay, and the kitchen is told they are not current. The
          shell's offline bar sits underneath this screen, so it says so
          itself. */}
      {board.error && board.data !== undefined && (
        <ReadStale
          className="mx-5 mt-3 shrink-0"
          error={board.error}
          loadedAt={board.dataUpdatedAt}
          onRetry={() => void board.refetch()}
        />
      )}

      {/* Inside the board, which covers the whole display — a card in the
          shell would sit underneath it. */}
      <StartHere className="shrink-0 px-5 pt-4 pb-1" />

      {/* POS-4. Nothing loaded is not nothing ordered: until the first
          answer arrives, or when it failed, the columns and their "Nothing
          ordered yet" are not drawn at all. */}
      {board.data === undefined ? (
        <div className="flex-1 grid place-items-center bg-grey-50">
          {board.error ? (
            <ReadFailed
              error={board.error}
              what="the kitchen board"
              onRetry={() => void board.refetch()}
            />
          ) : (
            <p className="text-lg text-grey-500">Loading the kitchen board…</p>
          )}
        </div>
      ) : byTable ? (
        <ByTable lines={lines} busy={busy} onMove={move} />
      ) : (
      <div className="flex-1 min-h-0 grid grid-cols-2 gap-px bg-grey-300">
        {COLUMNS.map((col) => {
          const mine = lines.filter((l) => l.status === col.key);
          return (
            <section key={col.key} className="bg-grey-50 flex flex-col min-h-0">
              <div className="px-4 py-3 border-b border-grey-200 bg-white shrink-0 flex items-baseline gap-2">
                <h2 className="text-md font-semibold text-ink-900">
                  {col.label}
                </h2>
                {/* A flat count pill, as Rooms' group headings have. */}
                <span className="h-5 px-2 rounded-full bg-grey-100 text-grey-600 text-xs font-semibold leading-5 tabular">
                  {mine.length}
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                {mine.map((l) => (
                  <Ticket
                    key={l.id}
                    line={l}
                    action={col.action}
                    busy={busy === l.id}
                    onMove={() => void move(l, col.next)}
                  />
                ))}
                {mine.length === 0 && (
                  <p className="text-base text-grey-500 text-center pt-10">
                    {EMPTY_COLUMN[col.key]}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════
   THE PASS, BY TABLE

   One card per table, its dishes grouped by course, oldest table first.
   This is the view the person calling the pass works from: the three
   stage columns scatter one table's food across the whole screen, so
   "is table 7 ready to go" is a question nobody can answer by looking.

   ⚠ COURSES IN ORDER, AND UNSEQUENCED LAST. A drink is not course zero
   and must not sort ahead of the starters — it is simply not part of the
   sequence, and it goes when it is poured.

   ⚠ A TABLE IS AS OLD AS ITS OLDEST DISH. Sorting on the newest would
   put a table that has been waiting twenty minutes below one that just
   ordered, which is exactly backwards from what this screen is for.
   ══════════════════════════════════════════════════════════════════ */
function ByTable({ lines, busy, onMove }: {
  lines: KitchenLine[];
  busy: string | null;
  onMove: (line: KitchenLine, to: "preparing" | "ready") => void;
}) {
  const tables = new Map<string, KitchenLine[]>();
  for (const l of lines) {
    /* A takeaway has no table and each order is its own card — grouping
       every takeaway together would read as one enormous table. */
    const key = l.table ?? `${l.orderType}·${l.orderNo}`;
    const at = tables.get(key);
    if (at) at.push(l); else tables.set(key, [l]);
  }

  const oldest = (ls: KitchenLine[]) =>
    Math.max(...ls.map((l) => l.waitedSeconds));

  const groups = [...tables.entries()]
    .sort((a, b) => oldest(b[1]) - oldest(a[1]));

  if (groups.length === 0) {
    return (
      <div className="flex-1 grid place-items-center bg-grey-50">
        <p className="text-lg text-grey-500">Nothing with the kitchen.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-grey-50 p-3">
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(20rem,1fr))]">
        {groups.map(([key, ls]) => {
          const wait = oldest(ls);
          const late = wait >= 600;
          const warm = wait >= 300;

          /* Courses lowest first, unsequenced last. `null` sorts after
             every number rather than being treated as zero. */
          const courses = [...new Set(ls.map((l) => l.course ?? null))]
            .sort((a, b) => {
              if (a === null) return 1;
              if (b === null) return -1;
              return a - b;
            });

          return (
            <section
              key={key}
              className={cn(
                "rounded-lg border-2 bg-white overflow-hidden",
                late ? "border-brand-red"
                  : warm ? "border-brand-yellow" : "border-grey-200",
              )}
            >
              <header className="flex items-baseline gap-2 px-3.5 py-3 border-b border-grey-200">
                <h2 className="text-lg font-semibold text-ink-900 flex-1 min-w-0 truncate">
                  {ls[0]!.table ?? ls[0]!.orderType.replace(/_/g, " ")}
                </h2>
                <span className="text-2xs text-grey-500">
                  {ls[0]!.orderNo}
                </span>
                <span className={cn(
                  "tabular text-base font-semibold",
                  late ? WAIT_INK.late : warm ? WAIT_INK.warm : "text-grey-500",
                )}>
                  {waited(wait)}
                </span>
              </header>

              <div className="p-2.5 space-y-3">
                {courses.map((course) => {
                  const mine = ls.filter((l) => (l.course ?? null) === course);
                  return (
                    <div key={course ?? "none"}>
                      <p className="text-2xs uppercase tracking-wide text-grey-500 mb-1.5 px-1">
                        {course === null ? "Any time" : `Course ${course}`}
                      </p>
                      <div className="space-y-2">
                        {mine.map((l) => {
                          /* Ordered or on the fire: the read holds nothing
                             else (D27-221), so there is no third button. */
                          const col = COLUMNS.find((c) => c.key === l.status);
                          return col && (
                            <Ticket
                              key={l.id}
                              line={l}
                              action={col.action}
                              busy={busy === l.id}
                              onMove={() => onMove(l, col.next)}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Ticket({ line, action, busy, onMove }: {
  line: KitchenLine; action: string; busy: boolean; onMove: () => void;
}) {
  /* Colour carries the wait, so a chef glancing across the kitchen gets
     it without reading. Ten minutes is the threshold most passes use.

     A Ready dish is not on this board any more (D27-221), so every
     ticket here is judged on its wait. */
  const late = line.waitedSeconds >= 600;
  const warm = line.waitedSeconds >= 300;

  if (line.cancelled) {
    return (
      <article className="rounded-lg border-2 border-brand-red bg-brand-red-50 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <Ban className="size-5 text-brand-red shrink-0" />
          <p className="text-md font-semibold text-brand-red-700">CANCELLED</p>
        </div>
        <p className="text-lg text-ink-900 mt-1.5 line-through">
          {line.qty} × {line.forDish ? `+ ${line.name}` : line.name}
        </p>
        {line.forDish && (
          <p className="text-base text-ink-900 line-through">for {line.forDish}</p>
        )}
        {/* The numbered add-ons ON this dish (D27-289): "+ Kebab", each on its
           own line, as the docket prints them. */}
        {(line.plus ?? []).map((p, i) => (
          <p key={i} className="text-base text-ink-900 line-through">
            + {p.name}{p.qty > 1 ? ` ×${p.qty}` : ""}
          </p>
        ))}
        {/* Said loudly, because the food may already be in a pan. */}
        <p className="text-base text-grey-600 mt-1">
          {line.orderNo} · stop cooking this
        </p>
        {line.cancelReason && (
          /* The manager's reason (D27-119): "wrong table" and "dropped at
             the pass" are different things to a kitchen. */
          <p className="text-base text-ink-900 mt-1">Why: {line.cancelReason}</p>
        )}
      </article>
    );
  }

  return (
    <article className={cn(
      /* 2px on every ticket, so one turning warm does not shift the board. */
      "rounded-lg border-2 bg-white px-3.5 py-3",
      late ? "border-brand-red" : warm ? "border-brand-yellow" : "border-grey-200",
    )}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xs uppercase tracking-wide text-grey-500">
            {line.table ?? line.orderType.replace(/_/g, " ")} · {line.orderNo}
          </p>
          <p className="text-xl font-semibold text-ink-900 mt-0.5 leading-tight">
            {line.qty} × {line.forDish ? `+ ${line.name}` : line.name}
          </p>
          {/* An add-on line of its own (D27-291): which dish it goes with. */}
          {line.forDish && (
            <p className="text-md text-grey-700 mt-0.5">for {line.forDish}</p>
          )}
          {/* The numbered add-ons ON this dish (D27-289): "+ Kebab", each on its
             own line, as the docket prints them. */}
          {(line.plus ?? []).map((p, i) => (
            <p key={i} className="text-md font-semibold text-ink-900 mt-0.5">
              + {p.name}{p.qty > 1 ? ` ×${p.qty}` : ""}
            </p>
          ))}
          {line.allergy && (
            /* The room's guest's allergy (D27-396), in red, as the order
               screen and the KOT show it. */
            <p className="text-md font-semibold text-brand-red-700 mt-1" data-kitchen-allergy>
              ALLERGY: {line.allergy}
            </p>
          )}
          {line.note && (
            /* A modifier the kitchen must not miss. Same weight as the
               dish, because "no chilli" sent back is a whole plate. */
            <p className="text-md font-semibold text-brand-orange-700 mt-1">
              {line.note}
            </p>
          )}
        </div>
        <span className="shrink-0 text-right">
          <span className={cn(
            "block tabular text-lg font-semibold",
            late ? WAIT_INK.late : warm ? WAIT_INK.warm : "text-grey-500",
          )}>
            {waited(line.waitedSeconds)}
          </span>
          {/* What it SHOULD take, so a chef can tell a slow dish from a
              dish that is simply slow to make. A dash when nobody has
              timed it — never a zero, which would read as instant. */}
          {/* `== null`, not `=== null`: a feed cached before the estimate
              existed has it undefined, and a missing field means the same
              to a chef as an unset one - nobody has said (defect 201). */}
          <span className="block text-2xs text-grey-500 tabular">
            {line.prepMinutes == null ? "- est" : `${line.prepMinutes} min est`}
          </span>
        </span>
      </div>

      <button
        type="button"
        onClick={onMove}
        disabled={busy}
        className={cn(
          "press w-full h-14 mt-3 rounded-full text-base font-semibold",
          "inline-flex items-center justify-center gap-2 cursor-pointer",
          "bg-ink-900 hover:bg-ink-800 text-white disabled:opacity-50",
        )}
      >
        <Check className="size-4" />
        {action}
      </button>
    </article>
  );
}
