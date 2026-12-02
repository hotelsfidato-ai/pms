import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { PoolClient as Client } from "pg";
import { withSession } from "../auth.ts";
import { watch, isListening } from "../realtime.ts";
import { can, type Role } from "../permissions.ts";

/* ══════════════════════════════════════════════════════════════════
   THE LIVE STREAM

   One long-lived request per screen. The screen is told that something
   in its property moved and re-reads through the ordinary endpoint —
   nothing but a signal crosses this wire, so row level security still
   decides what anybody sees. See realtime.ts for why it is built that
   way round.

   ⚠ NOT `EventSource`. The browser's own SSE client cannot send
   headers, and this API is authenticated by one — a Firebase bearer
   token, or the dev staff header. The only way to use EventSource
   would be to put the token in the query string, where it lands in
   nginx's access log, in the browser's history and in any referrer.
   A token in a URL is a token you have published.

   So the client opens this with `fetch` and reads the stream itself.
   That costs a hand-written reconnect, which is a dozen lines in
   useLiveOrders.ts, and it keeps the credential in the header where it
   belongs.
   ══════════════════════════════════════════════════════════════════ */

export const live = new Hono<{ Variables: { subject: string } }>();

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id::text from hotels where code = $1",
    [code.toUpperCase()],
  );
  return rows[0]?.id ?? null;
}

/* A BOOKING ARRIVING (the owner, 2 December; lane A). The notification names
   only the reservation (migration "a booking arriving is announced"); this
   reads it under the watcher's OWN session, so row level security and the
   hotel decide, and sends the desk what its toast says - never a phone, an
   email or an ID. A burst (a group, a file brought in) is read once: the ids
   that arrive within BURST_MS, twenty at most, with the count. */
const BURST_MS = 300;
const BOOKINGS = `
  select r.id::text, r.reference,
         case when $3 then g.full_name end as guest,
         r.check_in::text as arrival, r.check_out::text as departure,
         rt.name as "roomType", app.stay_room(r.id) as room, r.source,
         r.created_by is not distinct from app.current_user_id() as mine,
         count(*) over ()::int as total
    from reservations r
    join guests g on g.id = r.guest_id
    join room_types rt on rt.id = r.room_type_id
   where r.hotel_id = $1 and r.id = any($2::uuid[])
   order by r.created_at, r.reference
   limit 20`;

/** Long enough to be cheap, short enough to beat any idle timeout in
    front of it. nginx defaults to 60s; a proxy nobody told us about
    might be lower. */
const HEARTBEAT_MS = 20_000;

/** Streams open now, by person (SEC-21). */
const STREAMS_A_PERSON = 10;
const streams = new Map<string, number>();

live.get("/:code/live", async (c) => {
  /* Resolve and authorise BEFORE opening the stream. `hotelFor` runs
     under the caller's own session, so a code they may not see comes
     back null and this is a 404 — the same answer every other route
     gives, rather than an open stream that never sends anything. */
  const place = await withSession(c.get("subject"), async (client, session) => {
    const id = await hotelFor(client, c.req.param("code"));
    if (!id) return null;
    /* Who hears a booking arrive: the desk - whoever may make one (owner,
       administrator, GM, hotel manager, front desk). A waiter or housekeeper
       reads bookings to charge or clean a room, and is not told of each one.
       The name only for a role that reads guests (D27-153). */
    const role = session.isGroupAdmin ? "owner"
      : (await client.query<{ role: Role }>(
          "select role from staff_hotels where staff_id = $1 and hotel_id = $2",
          [session.staffId, id])).rows[0]?.role ?? null;
    return {
      id,
      desk: role !== null && can(role, "create", "reservation"),
      names: role !== null && can(role, "view", "customer"),
    };
  });
  if (!place) return c.json({ error: "No such property." }, 404);
  const hotelId = place.id;

  /* SEC-21: one person, at most ten streams open at once - a desk PC's tabs,
     not thousands held for a day. The screen falls back to its poll. */
  const who = c.get("subject");
  const open = streams.get(who) ?? 0;
  if (open >= STREAMS_A_PERSON) {
    return c.json({ error: "Too many live screens are open for this person. Close some tabs." }, 429);
  }
  streams.set(who, open + 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const left = (streams.get(who) ?? 1) - 1;
    if (left > 0) streams.set(who, left); else streams.delete(who);
  };

  /* Proxies buffer by default and a buffered stream is not a stream —
     it arrives in one lump when the request ends, which for this one is
     never. deploy/nginx.conf turns buffering off for this path; this
     header says the same thing to anything else in the way. */
  c.header("X-Accel-Buffering", "no");
  c.header("Cache-Control", "no-store");

  return streamSSE(c, async (stream) => {
    stream.onAbort(release);           // first, so no way out keeps the count
    let alive = true;

    /* Said on connect so the screen can show whether it is genuinely
       live or has fallen back to its poll. A stream that is open but
       deaf — the listener lost its database connection — looks
       identical to a working one from the outside, and that is the
       failure mode worth naming rather than hiding. */
    await stream.writeSSE({
      event: "ready",
      data: JSON.stringify({ live: isListening() }),
    });

    let arrived: string[] = [];
    const tellBookings = async () => {
      const ids = arrived;
      arrived = [];
      const rows = await withSession(who, (client) =>
        client.query(BOOKINGS, [hotelId, ids, place.names]).then((r) => r.rows))
        .catch(() => []);
      if (!alive || rows.length === 0) return;
      const total = rows[0].total as number;
      await stream.writeSSE({
        event: "bookings",
        data: JSON.stringify({ total, bookings: rows.map(({ total: _, ...b }) => b) }),
      }).catch(() => { alive = false; });
    };

    const unwatch = watch(hotelId, (topic) => {
      if (!alive) return;
      if (topic.startsWith("booking:")) {
        if (!place.desk) return;
        if (arrived.push(topic.slice(8)) === 1) setTimeout(() => void tellBookings(), BURST_MS);
        return;
      }
      /* No await: this runs from the notification handler, and one slow
         socket must not hold up telling the other screens. */
      void stream
        /* The topic that moved (HK-1): `orders` or `housekeeping`. It
           said "1" before topics; the client still reads "1" as orders. */
        .writeSSE({ event: "changed", data: topic })
        .catch(() => { alive = false; });
    });

    stream.onAbort(() => {
      alive = false;
      unwatch();
    });

    /* Hold the request open. The heartbeat is a comment line, which SSE
       ignores and every proxy counts as traffic. It doubles as the way
       this loop notices the client has gone when onAbort did not
       fire — a laptop lid closing does not always produce one. */
    while (alive) {
      await new Promise((r) => setTimeout(r, HEARTBEAT_MS));
      if (!alive) break;
      try {
        await stream.writeSSE({ event: "beat", data: String(Date.now()) });
      } catch {
        alive = false;
      }
    }

    unwatch();
    release();
  });
});
