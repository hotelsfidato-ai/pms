import { cn } from "@/lib/cn";
import { dateShort, dateTime, money } from "@/lib/format";
import { OTA_KEYS, OTA_LABELS, type ChosenRival, type RivalNight, type RivalsSetup, type SiteLine } from "../data";

/* ══════════════════════════════════════════════════════════════════
   ONE RIVAL'S WEEK, drawn under each rival on Rival prices (D7-5; made
   clearer in release 40, the owner: "the UI UX ... needs to be improved").

   First the compact week: one row a night with the rival's lowest price,
   the site that had it, and how far above or below your own rate for the
   base room it is. Under it, "Every site" opens the full columns: each
   site's price and where it came from - TripAdvisor, Google Hotels, or
   read from the site by the OTA reader - or why there is none. A night
   with nothing is a dash, never a nought. Only what was seen.
   ══════════════════════════════════════════════════════════════════ */

export const NIGHTS = 7;

const WHY: Record<Exclude<SiteLine["status"], "found">, string> = {
  blocked: "blocked",
  not_allowed: "not allowed by the site",
  unreadable: "could not read",
  no_price: "no price",
};
const FROM: Record<SiteLine["way"], string> = { google: "Google", site: "site", tripadvisor: "TripAdvisor" };

/** An OTA's name on screen: the five by their own names, any other as
    TripAdvisor or Google gave it, with a capital. */
export const siteLabel = (site: string) =>
  (OTA_LABELS as Record<string, string>)[site] ?? site.charAt(0).toUpperCase() + site.slice(1);

function Line({ line }: { line: SiteLine }) {
  return (
    <span className="block" title={`Checked ${dateTime(line.checkedAt)}`}>
      {line.status === "found" && line.price
        ? <><span className="tabular-nums text-ink-900">{money(line.price)}</span>{" "}<span className="text-xs text-grey-500">{FROM[line.way]}</span></>
        : <span className="text-sm text-grey-500">{WHY[line.status as keyof typeof WHY]}</span>}
    </span>
  );
}

/** How far the rival's lowest is from your own rate, in words. */
function against(lowest: number, own: number | null | undefined): string {
  if (own === null || own === undefined) return "-";
  const diff = Math.round(lowest - own);
  if (diff === 0) return "Same";
  return `${money(Math.abs(diff))} ${diff < 0 ? "below" : "above"}`;
}

/** What to say when there is no price for this rival this week. */
function nothingYet(rival: ChosenRival, setup: RivalsSetup, all: SiteLine[]): string {
  if (all.length > 0) {
    return all.every((l) => l.way === "tripadvisor")
      ? "TripAdvisor has no prices for this hotel for these nights yet."
      : "No site showed a price for this hotel for these nights.";
  }
  if (rival.tripadvisorKey) {
    return setup.tripadvisorOn
      ? "No prices yet. TripAdvisor is read on Mondays and Thursdays from 06:00."
      : "No prices yet. Switch on Prices from TripAdvisor (free) below.";
  }
  if (!rival.googleToken && OTA_KEYS.every((k) => !rival.links[k])) {
    return "No prices yet. Edit it and pick it from TripAdvisor's list, so its prices can be read.";
  }
  return "No prices yet.";
}

export function RivalWeek({ rival, setup, nights, lines, ownRates }: {
  rival: ChosenRival; setup: RivalsSetup; nights: string[];
  lines: Map<string, RivalNight>; ownRates: Record<string, number | null>;
}) {
  const sitesOn = (d: string) => lines.get(`${d}|${rival.id}`)?.sites ?? [];
  const all = nights.flatMap(sitesOn);
  const found = all.filter((l) => l.status === "found" && l.price);
  const latest = all.reduce<string | null>((a, l) => (!a || l.checkedAt > a ? l.checkedAt : a), null);
  const seen = [...new Set(all.filter((l) => l.site !== "tripadvisor").map((l) => l.site))];
  const columns = [...OTA_KEYS.filter((k) => seen.includes(k)), ...seen.filter((s) => !(OTA_KEYS as string[]).includes(s)).sort()];

  if (found.length === 0) {
    return <p className="px-4 pb-3.5 text-sm text-grey-600">{nothingYet(rival, setup, all)}</p>;
  }

  const best = (d: string) => sitesOn(d).filter((l) => l.status === "found" && l.price)
    .reduce<SiteLine | null>((a, l) => (!a || l.price! < a.price! ? l : a), null);
  /* The first column stays put while the nights scroll inside the card on
     a phone (the Breathing Room Rule: the page never scrolls sideways). */
  const label = "sticky left-0 z-[1] bg-white px-4 py-2 text-left text-sm font-medium text-grey-600 whitespace-nowrap";

  return (
    <>
      {/* THE WEEK AS A COMPARISON GRID (lane RD, 10 December): the nights
          across, your own rate as the reference row, then the rival's
          lowest with its site, then how far it is from yours. */}
      <div className="overflow-x-auto border-t border-grey-100">
        <table className="w-full min-w-[640px] text-sm tabular">
          <thead>
            <tr>
              <th scope="col" className={label}>Night</th>
              {nights.map((d) => (
                <th key={d} scope="col" className="px-3 py-2 text-left text-sm font-medium text-grey-600 whitespace-nowrap">{dateShort(d)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="bg-grey-50">
              <th scope="row" className={cn(label, "bg-grey-50")}>Your rate</th>
              {nights.map((d) => (
                <td key={d} className={cn("px-3 py-2 whitespace-nowrap", ownRates[d] == null ? "text-grey-500" : "font-medium text-ink-900")}>
                  {ownRates[d] == null ? "-" : money(ownRates[d])}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className={label}>Lowest</th>
              {nights.map((d) => {
                const b = best(d);
                return (
                  <td key={d} className="px-3 py-2 whitespace-nowrap align-top">
                    {b
                      ? <><span className="block font-medium text-ink-900">{money(b.price!)}</span>
                          <span className="block text-xs text-grey-500">{siteLabel(b.site)}</span></>
                      : <span className="text-grey-500">-</span>}
                  </td>
                );
              })}
            </tr>
            <tr>
              <th scope="row" className={label}>Against yours</th>
              {nights.map((d) => {
                const b = best(d);
                const a = b ? against(b.price!, ownRates[d]) : "-";
                return (
                  <td key={d} className={cn("px-3 py-2 whitespace-nowrap", a === "-" ? "text-grey-500" : "text-grey-700")}>{a}</td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      <details className="border-t border-grey-100 group">
        <summary className="px-4 py-3 text-sm font-medium text-ink-900 cursor-pointer select-none">
          Every site{latest ? <span className="font-normal text-grey-500"> · last checked {dateTime(latest)}</span> : null}
        </summary>
        <div className="overflow-x-auto border-t border-grey-100">
          <table className="w-full text-base">
            <thead>
              <tr className="text-left text-sm text-grey-600">
                <th className="px-4 py-2 font-medium">Night</th>
                {columns.map((k) => <th key={k} className="px-3 py-2 font-medium whitespace-nowrap">{siteLabel(k)}</th>)}
              </tr>
            </thead>
            <tbody>
              {nights.map((d) => {
                const sites = sitesOn(d);
                const none = sites.length > 0 && sites.every((l) => l.status === "no_price");
                return (
                  <tr key={d} className="border-t border-grey-100 align-top">
                    <td className="px-4 py-2 whitespace-nowrap">{dateShort(d)}</td>
                    {columns.map((k) => {
                      const here = sites.filter((l) => l.site === k);
                      return (
                        <td key={k} className="px-3 py-2 whitespace-nowrap">
                          {here.length > 0
                            ? here.map((l) => <Line key={`${l.site}-${l.way}`} line={l} />)
                            : <span className="text-grey-500">{none ? "no price" : "-"}</span>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
