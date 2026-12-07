import { Hono } from "hono";
import { ask, openedHere, refused } from "./guestDoorKit.ts";

/* ══════════════════════════════════════════════════════════════════
   CONSENT BEFORE ANY ID (the owner's D7-2, 7 December; DPDP Act 2023)

   Before the guest gives an ID - the details, the ID's number, a photo of
   it, or DigiLocker - the page shows the notice below and an "I agree"
   tick. The yes is recorded per stay with its time, the notice's version
   and how the guest came in (migration 302, `guest_consents`), and the door
   refuses those POSTs without a yes to THIS version:

     GET  /api/guest/:token/consent   {given: time | null} for this version
     POST /api/guest/:token/consent   {version, agreed: true} - the yes

   ⚠ THE WORDS LIVE HERE AND NOWHERE ELSE. The door hands them to the page
   (the opening answer's `notice`), so the page shows exactly what the
   server records a yes to. A change of words is a new CONSENT_VERSION:
   what an earlier guest agreed to is not rewritten, and every guest is
   asked again for the new words.

   How long it is kept, as the system does it today: the details go to the
   guest's record once the desk confirms them, and nothing there is
   deleted by itself (a guest is never deleted, 015; the ID photo stays
   until the hotel deletes it, 167).
   ══════════════════════════════════════════════════════════════════ */

export const CONSENT_VERSION = "2026-12-07";

export interface ConsentNotice {
  version: string;
  heading: string;
  points: { label: string; text: string }[];
  agree: string;
}

/** The notice, naming the hotel and nothing else (D21-27). */
export function consentNotice(hotel: string): ConsentNotice {
  return {
    version: CONSENT_VERSION,
    heading: "Before you give your ID",
    points: [
      {
        label: "What we ask for",
        text: "which ID you have and its number, your address, and a photo of the ID if you choose "
          + "to send one. For an Aadhaar, the hotel's screens show only its last 4 digits, and a "
          + "photo must have the first 8 digits covered.",
      },
      {
        label: "Why",
        text: "the guest register the police require (Form C for a guest from another country) and "
          + `${hotel}'s own record of your stay.`,
      },
      { label: "Who sees it", text: `the front desk and managers of ${hotel}. Nobody else.` },
      {
        label: "How long",
        text: `${hotel} keeps it with your guest record for its register. Nothing is deleted by itself.`,
      },
      { label: "To have it removed", text: `ask the front desk of ${hotel}.` },
    ],
    agree: `I agree to ${hotel} keeping my ID details for these reasons.`,
  };
}

/** The door's refusal of an ID without the yes - behind the code, so a plain
    sentence. The page shows the notice first, so a guest rarely reads it. */
export const NO_CONSENT = "Read the notice and tick I agree before you give your ID.";

/** Has this stay agreed to the notice as it is now? */
export async function consentGiven(hash: string, unlock: string): Promise<boolean> {
  const rows = await ask<{ at: string | null }>(
    "select app.guest_consent_at($1, $2, $3) as at", [hash, unlock, CONSENT_VERSION]);
  return !!rows[0]?.at;
}

export const consentDoor = new Hono();

consentDoor.get("/:token/consent", async (c) => {
  const door = await openedHere(c);
  if (!door) return refused(c);
  const rows = await ask<{ at: string | null }>(
    "select app.guest_consent_at($1, $2, $3) as at", [door.hash, door.unlock, CONSENT_VERSION]);
  return c.json({ version: CONSENT_VERSION, given: rows[0]?.at ?? null });
});

consentDoor.post("/:token/consent", async (c) => {
  const door = await openedHere(c);
  if (!door) return refused(c);
  const b = await c.req.json<{ version?: unknown; agreed?: unknown }>()
    .catch(() => ({}) as { version?: unknown; agreed?: unknown });
  if (b.agreed !== true) return c.json({ error: "Tick I agree first." }, 400);
  /* A page opened before the words changed agreed to the old ones. */
  if (b.version !== CONSENT_VERSION) {
    return c.json({ error: "The notice has changed since this page opened. Read it again." }, 409);
  }
  const rows = await ask<{ at: string | null }>(
    "select app.guest_consent_give($1, $2, $3) as at", [door.hash, door.unlock, CONSENT_VERSION]);
  if (!rows[0]?.at) return refused(c);
  return c.json({ version: CONSENT_VERSION, given: rows[0].at });
});
