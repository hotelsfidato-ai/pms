import { gstinProblem, GST_STATES } from "../../../api/src/validate.ts";

export { GST_STATES };

/* ══════════════════════════════════════════════════════════════════
   WHAT A GSTIN SAYS BY ITSELF (lane Q, the owner's 2 December)

   Read offline, from the number alone: the state from its first two digits
   (the GST state code list), the PAN in characters 3 to 12, and who holds
   that PAN from its 4th letter. Nothing is looked up and nothing is
   guessed: a GSTIN that is not a valid one (gstinProblem) says nothing.
   ══════════════════════════════════════════════════════════════════ */

/** The PAN's 4th letter: who holds it. */
export const PAN_HOLDERS: Record<string, string> = {
  C: "Company", P: "Individual", F: "Firm/LLP", H: "HUF", A: "AOP", B: "BOI",
  T: "Trust", G: "Government", L: "Local authority", J: "Artificial juridical person",
};

export interface GstinFacts { state: string | null; stateCode: string; pan: string; holder: string | null }

/** Null for anything that is not a valid GSTIN. A code or letter not on the
    lists is null, never a guess. */
export function gstinFacts(gstin: string | null | undefined): GstinFacts | null {
  const g = (gstin ?? "").trim().toUpperCase();
  if (g.length !== 15 || gstinProblem(g)) return null;
  const stateCode = g.slice(0, 2);
  const pan = g.slice(2, 12);
  return { state: GST_STATES[stateCode] ?? null, stateCode, pan, holder: PAN_HOLDERS[pan[3]!] ?? null };
}

/** "Maharashtra · Company · PAN AAPFU0939F", the parts known. */
export const gstinFactsWords = (f: GstinFacts): string =>
  [f.state ?? `State code ${f.stateCode}`, f.holder, `PAN ${f.pan}`].filter(Boolean).join(" · ");
