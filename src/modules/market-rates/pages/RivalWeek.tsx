import { dateShort, dateTime, money } from "@/lib/format";
import { OTA_KEYS, OTA_LABELS, type ChosenRival, type RivalNight, type SiteLine } from "../data";

/* ══════════════════════════════════════════════════════════════════
   ONE RIVAL'S WEEK, BY SITE (D7-5), drawn under each rival on Rival prices
   (the two pages became one: the owner, 9 December).

   For a chosen rival, the next 7 nights: its price on each OTA and where
   that came from - Google Hotels, or read from the site by the OTA reader -
   or why there is none (blocked, not allowed by the site, could not be
   read). A night with nothing is a dash, never a nought. Only what was
   seen; nothing here changes a price.
   ══════════════════════════════════════════════════════════════════ */

export const NIGHTS = 7;

const WHY: Record<Exclude<SiteLine["status"], "found">, string> = {
  blocked: "blocked",
  not_allowed: "not allowed by the site",
  unreadable: "could not read",
};

function Line({ line }: { line: SiteLine }) {
  const from = line.way === "google" ? "Google" : "site";
  return (
    <span className="block" title={`Checked ${dateTime(line.checkedAt)}`}>
      {line.status === "found" && line.price
        ? <><span className="tabular-nums text-ink-900">{money(line.price)}</span>{" "}<span className="text-xs text-grey-500">{from}</span></>
        : <span className="text-sm text-grey-500">{WHY[line.status as keyof typeof WHY]}</span>}
    </span>
  );
}

function Cell({ lines }: { lines: SiteLine[] }) {
  if (lines.length === 0) return <span className="text-grey-500">-</span>;
  return <>{lines.map((l) => <Line key={`${l.site}-${l.way}`} line={l} />)}</>;
}

/** The rival's 7 nights, one row a night, one column a site. */
export function RivalWeek({ rival, nights, lines }: {
  rival: ChosenRival; nights: string[]; lines: Map<string, RivalNight>;
}) {
  const all = nights.flatMap((d) => lines.get(`${d}|${rival.id}`)?.sites ?? []);
  const latest = all.reduce<string | null>((a, l) => (!a || l.checkedAt > a ? l.checkedAt : a), null);
  const others = [...new Set(all.map((l) => l.site).filter((s) => !(OTA_KEYS as string[]).includes(s)))].sort();
  return (
    <>
      <p className="px-4 pb-2 text-sm text-grey-600">{latest ? `Last checked ${dateTime(latest)}` : "No prices yet"}</p>
      {all.length > 0 && (
        <div className="overflow-x-auto border-t border-grey-100">
          <table className="w-full text-base">
            <thead>
              <tr className="text-left text-sm text-grey-600">
                <th className="px-4 py-2 font-medium">Night</th>
                {OTA_KEYS.map((k) => <th key={k} className="px-3 py-2 font-medium whitespace-nowrap">{OTA_LABELS[k]}</th>)}
                {others.length > 0 && <th className="px-3 py-2 font-medium">Other sellers</th>}
              </tr>
            </thead>
            <tbody>
              {nights.map((d) => {
                const sites = lines.get(`${d}|${rival.id}`)?.sites ?? [];
                return (
                  <tr key={d} className="border-t border-grey-100 align-top">
                    <td className="px-4 py-2 whitespace-nowrap">{dateShort(d)}</td>
                    {OTA_KEYS.map((k) => (
                      <td key={k} className="px-3 py-2 whitespace-nowrap"><Cell lines={sites.filter((l) => l.site === k)} /></td>
                    ))}
                    {others.length > 0 && (
                      <td className="px-3 py-2">
                        {sites.filter((l) => others.includes(l.site)).map((l) => (
                          <span key={`${l.site}-${l.way}`} className="block whitespace-nowrap">
                            <span className="text-sm text-grey-600">{l.site}</span>{" "}
                            {l.price ? <span className="tabular-nums">{money(l.price)}</span> : <span className="text-grey-500">-</span>}
                          </span>
                        ))}
                        {!sites.some((l) => others.includes(l.site)) && <span className="text-grey-500">-</span>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
