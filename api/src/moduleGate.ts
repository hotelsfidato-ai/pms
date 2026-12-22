import type { Context, Next } from "hono";
import { withSession } from "./auth.ts";

/* ══════════════════════════════════════════════════════════════════
   A MODULE SWITCHED OFF AT THIS HOTEL (the owner, 2 December; 287)

   Laundry's and Bar stock's gate, once for every module that is only a
   set of routes: each service mounts it on its own paths, and the
   module's routes are refused - 403, one sentence - at a hotel where it
   is off. The menu hides the screens too (`module:` on the nav entry);
   this is the half that holds when an address is typed.
   ══════════════════════════════════════════════════════════════════ */

const NAMES = {
  minibar: "Minibar", wake_up_calls: "Wake-up calls", lost_property: "Lost property",
  work_orders: "Work orders", checklists: "Checklists", guest_requests: "Guest requests",
  google_reviews: "Google reviews",
} as const;

export type GatedModule = keyof typeof NAMES;

/** The refusal, word for word as the screen says it (RequireAccess). */
export const moduleOff = (module: GatedModule) =>
  `This hotel does not use ${NAMES[module]}. Switch it on in Settings → Modules.`;

export const moduleGate = (module: GatedModule) =>
  async (c: Context<{ Variables: { subject: string } }>, next: Next) => {
    const code = c.req.param("code");
    if (!code) return c.json({ error: "No such property." }, 404);
    const on = await withSession(c.get("subject"), async (client) => {
      const { rows } = await client.query<{ on: boolean }>(
        "select app.module_enabled(h.id, $2) as on from hotels h where h.code = upper($1) and h.is_active",
        [code, module]);
      return rows[0]?.on ?? null;
    });
    if (on === null) return c.json({ error: "No such property." }, 404);
    if (!on) return c.json({ ok: false, reason: moduleOff(module) }, 403);
    await next();
  };
