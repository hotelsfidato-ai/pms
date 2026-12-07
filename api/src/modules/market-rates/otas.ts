/* The five OTAs of rivals' prices per OTA (D7-5): the key each is stored
   under, its name on screen, and the only addresses a rival's link to it may
   have. The OTA reader keeps the same list (services/ota-rates/readers.mjs);
   its test holds the two equal. */
export const OTAS = {
  makemytrip: { label: "MakeMyTrip", hosts: ["www.makemytrip.com"] },
  goibibo: { label: "Goibibo", hosts: ["www.goibibo.com"] },
  booking: { label: "Booking.com", hosts: ["www.booking.com"] },
  agoda: { label: "Agoda", hosts: ["www.agoda.com"] },
  expedia: { label: "Expedia", hosts: ["www.expedia.co.in", "www.expedia.com"] },
} as const;

export type Ota = keyof typeof OTAS;
export const isOta = (x: unknown): x is Ota => typeof x === "string" && Object.hasOwn(OTAS, x);

/** A rival's page on that OTA: https, on one of its own hosts. */
export function linkOk(ota: Ota, link: string): boolean {
  try {
    const u = new URL(link);
    return u.protocol === "https:" && (OTAS[ota].hosts as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

/** Google's seller name as one of the five keys, or itself when it is none
    of them ("Trip.com", the hotel's own website...). */
export function siteKey(source: string): string {
  const flat = source.toLowerCase().replace(/[^a-z]/g, "");
  for (const key of Object.keys(OTAS)) if (flat.startsWith(key)) return key;
  return source.trim();
}
