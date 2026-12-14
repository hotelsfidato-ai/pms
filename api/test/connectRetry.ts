/* ONE MORE TRY AT A CONNECT THE MACHINE DROPPED (release 44, 11 December).
   On this PC a connect to 127.0.0.1:55432 now and then never gets an answer
   (ETIMEDOUT): 1 in 300 in a plain loop, Postgres logging nothing, its
   connections at 6 of 100. A full run makes thousands, so every run lost a
   few files to it. Only that error, once, and only in the tests: the server's
   own code is untouched, and a second ETIMEDOUT still fails the test.
   ponytail: masks a loopback fault on the machine (Npcap's loopback adapter
   is the suspect); remove once a clean machine runs without it. */
import pg from "pg";

type Cb = (err: Error | undefined, client?: pg.PoolClient, done?: () => void) => void;
const connect = pg.Pool.prototype.connect as (this: pg.Pool) => Promise<pg.PoolClient>;

pg.Pool.prototype.connect = function (this: pg.Pool, cb?: Cb) {
  const p = connect.call(this).catch((e: { code?: string }) =>
    e?.code === "ETIMEDOUT" ? connect.call(this) : Promise.reject(e));
  if (!cb) return p;
  p.then((c) => cb(undefined, c, () => c.release()), (e: Error) => cb(e));
} as typeof pg.Pool.prototype.connect;
