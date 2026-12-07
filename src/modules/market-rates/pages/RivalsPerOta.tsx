import { useQuery } from "@tanstack/react-query";
import { Card, Page, PageHeader, ReadFailed } from "@/components/ui";
import { addDays, dateShort, dateTime, isoDate, money } from "@/lib/format";
import { useUi } from "@/lib/ui";
import { OTA_KEYS, OTA_LABELS, getPerOta, getRivals, type RivalNight, type SiteLine } from "../data";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS → MODULES AND CONNECTIONS → RIVALS' PRICES PER OTA (D7-5)

   For each chosen rival, the next 7 nights: its price on each OTA and where
   that came from - Google Hotels, or read from the site by the OTA reader -
   or why there is none (blocked, not allowed by the site, could not be
   read). A night with nothing is a dash, never a nought. Only what was
   seen; nothing here changes a price.
   ══════════════════════════════════════════════════════════════════ */

const NIGHTS = 7;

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

export default function RivalsPerOta() {
  const hotel = useUi((s) => s.hotelId);
  const from = isoDate(new Date());
  const to = addDays(from, NIGHTS - 1);
  const rivals = useQuery({ queryKey: ["rivals-per-ota-setup", hotel], queryFn: () => getRivals(hotel), enabled: !!hotel });
  const seen = useQuery({ queryKey: ["rivals-per-ota", hotel, from], queryFn: () => getPerOta(hotel, from, to), enabled: !!hotel });
  const nights = Array.from({ length: NIGHTS }, (_, i) => addDays(from, i));

  const lines = new Map<string, RivalNight>();
  for (const n of seen.data?.nights ?? []) for (const r of n.rivals) lines.set(`${n.date}|${r.id}`, r);

  return (
    <Page>
      <PageHeader title="Rivals' prices per OTA"
        description="Each chosen rival's price for a night on each OTA, and where it came from. Nothing here changes a price." />
      {rivals.isError && <ReadFailed error={rivals.error} what="the chosen rivals" onRetry={() => void rivals.refetch()} />}
      {seen.isError && <ReadFailed error={seen.error} what="the prices per OTA" onRetry={() => void seen.refetch()} />}
      {rivals.data && rivals.data.rivals.length === 0 && (
        <Card><p className="px-4 py-3.5 text-sm text-grey-600">No rivals chosen yet: add them on Rivals' prices.</p></Card>
      )}
      {rivals.data?.rivals.map((rival) => {
        const all = nights.flatMap((d) => lines.get(`${d}|${rival.id}`)?.sites ?? []);
        const latest = all.reduce<string | null>((a, l) => (!a || l.checkedAt > a ? l.checkedAt : a), null);
        const others = [...new Set(all.map((l) => l.site).filter((s) => !(OTA_KEYS as string[]).includes(s)))].sort();
        return (
          <Card key={rival.id}>
            <div className="px-4 py-3.5">
              <p className="text-base font-medium text-ink-900">{rival.name}</p>
              <p className="text-sm text-grey-600 mt-0.5">{latest ? `Last checked ${dateTime(latest)}` : "Not checked yet"}</p>
            </div>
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
          </Card>
        );
      })}
    </Page>
  );
}
