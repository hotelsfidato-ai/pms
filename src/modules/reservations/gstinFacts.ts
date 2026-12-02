import { gstinProblem } from "../../../api/src/validate.ts";

/* ══════════════════════════════════════════════════════════════════
   WHAT A GSTIN SAYS BY ITSELF (lane Q, the owner's 2 December)

   Read offline, from the number alone: the state from its first two digits
   (the GST state code list), the PAN in characters 3 to 12, and who holds
   that PAN from its 4th letter. Nothing is looked up and nothing is
   guessed: a GSTIN that is not a valid one (gstinProblem) says nothing.
   ══════════════════════════════════════════════════════════════════ */

/** The GST state codes (GSTN's list). 28 is Andhra Pradesh before 2014,
    still on older registrations; 97 Other Territory; 99 Centre Jurisdiction. */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "25": "Daman and Diu", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
  "28": "Andhra Pradesh (before division)", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep",
  "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
  "99": "Centre Jurisdiction",
};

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
