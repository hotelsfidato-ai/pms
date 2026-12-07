/* ══════════════════════════════════════════════════════════════════
   ONE READER PER OTA (D7-5)

   Each knows three things about its site and nothing else:
     hosts    the only addresses it will read (a link the PMS hands it on
              any other host is refused before anything is asked)
     dated    the rival's page for one night, for two adults in one room
     price    the night's price in rupees, from a shape it recognises - or
              null, "could not read". NEVER A GUESS: a number is returned
              only from a place on the page that states it in rupees.

   What the sites looked like when this was built (7 December 2026, one
   read each, see services/ota-rates in the market-rates MODULE.md):
     MakeMyTrip, Goibibo, Expedia  robots.txt disallows the dated hotel
                                   page: never asked for
     Booking.com                   allowed; answered with a challenge page
     Agoda                         allowed; a page of scripts with no price
                                   in it until a browser runs them
   ══════════════════════════════════════════════════════════════════ */

/** Prices a site states in rupees in its schema.org data, the lowest. */
export function schemaRupees(html) {
  const found = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    if (String(x.priceCurrency ?? "").toUpperCase() === "INR") {
      for (const v of [x.price, x.lowPrice]) {
        const n = Number(String(v ?? "").replace(/,/g, ""));
        if (Number.isFinite(n) && n > 0) found.push(n);
      }
    }
    Object.values(x).forEach(walk);
  };
  for (const m of String(html).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])); } catch { /* not ours to mend */ }
  }
  return found.length ? Math.min(...found) : null;
}

const withParams = (link, params) => {
  const u = new URL(link);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
};
const ymd = (iso) => iso.replaceAll("-", "");
const mdy = (iso) => `${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(0, 4)}`;

export const READERS = {
  makemytrip: {
    label: "MakeMyTrip",
    hosts: ["www.makemytrip.com"],
    dated: (link, inn, out) => withParams(link, { checkin: mdy(inn), checkout: mdy(out), roomStayQualifier: "2e0e" }),
    price: schemaRupees,
  },
  goibibo: {
    label: "Goibibo",
    hosts: ["www.goibibo.com"],
    dated: (link, inn, out) => withParams(link, { checkin: ymd(inn), checkout: ymd(out), adults: "2", rooms: "1" }),
    price: schemaRupees,
  },
  booking: {
    label: "Booking.com",
    hosts: ["www.booking.com"],
    dated: (link, inn, out) => withParams(link, {
      checkin: inn, checkout: out, group_adults: "2", no_rooms: "1", selected_currency: "INR" }),
    /* Its room table, when a page comes through: each room's rounded price,
       in the currency asked for (INR above). */
    price: (html) => {
      const rounded = [...String(html).matchAll(/data-hotel-rounded-price=["'](\d+)["']/g)]
        .map((m) => Number(m[1])).filter((n) => n > 0);
      return rounded.length ? Math.min(...rounded) : schemaRupees(html);
    },
  },
  agoda: {
    label: "Agoda",
    hosts: ["www.agoda.com"],
    dated: (link, inn, _out) => withParams(link, { checkIn: inn, los: "1", adults: "2", rooms: "1", currencyCode: "INR" }),
    price: schemaRupees,
  },
  expedia: {
    label: "Expedia",
    hosts: ["www.expedia.co.in", "www.expedia.com"],
    dated: (link, inn, out) => withParams(link, { chkin: inn, chkout: out, rm1: "a2" }),
    price: schemaRupees,
  },
};

/** The site's page for one night, or null when the link is not that site's
    (an https address on one of its hosts). */
export function datedPage(ota, link, checkIn, checkOut) {
  const reader = READERS[ota];
  let u;
  try { u = new URL(link); } catch { return null; }
  if (!reader || u.protocol !== "https:" || !reader.hosts.includes(u.hostname)) return null;
  return reader.dated(link, checkIn, checkOut);
}
