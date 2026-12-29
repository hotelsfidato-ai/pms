import type { Posting } from "@/modules/front-desk";
import { api, ApiError } from "@/lib/api";
import { getFolio } from "./folios";
import type { ChargeCategory } from "@/lib/rules";
import type { OperationResult } from "@/data/repositories/result";
import { getStay } from "@/modules/front-desk";
import { refuse } from "@/data/repositories/result";
import { canPostCharge, canReverse } from "@/lib/rules";
import type { Permitted } from "@/data/repositories/types";
/* Folio reads, charges, reversals and settling a bill.

   Service: finance. Moved out of operations.ts on 15 September in the
   service-folder move (docs/SERVICE-FOLDERS-PLAN.md); the code is
   unchanged. */

/* ── Folio reads ──────────────────────────────────────────────────── */

/** A line as the Bill tab reads it: the core's Posting, and why Edit is off
    for it before anybody types (D27-157) - its day closed by the night
    audit, or the tax invoice standing on its bill. */
export type BillLine = Posting & {
  dayClosed?: boolean; invoice?: string | null;
  /** What the line was billed under, for the bill's sections (D27-200). */
  scheme?: "gst" | "vat" | "none"; rate?: number | null;
  /** Where the line came from (D27-223): an early or late fee is the room's. */
  source?: string | null;
  /** A payment taken in several ways at one press: its lines share it (280). */
  receiptId?: string;
  /** Its advance receipt's number (release 42, FIN-1): printed from the line. */
  advanceReceipt?: string;
  /** Billed to the company instead already (btc.ts, to-company): not offered again. */
  moved?: boolean;
};

export async function getFolioPostings(hotelId: string, stayId: string): Promise<BillLine[]> {
  if (!hotelId || !stayId) return [];
  try {
    return await api<BillLine[]>(`/api/hotels/${hotelId}/stays/${stayId}/postings`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}

/** What this stay owes, or null when it has no bill (FIN-2, D17-16): a
    stay nobody has billed shows the no-figure mark, never ₹0. */
export async function getFolioBalance(hotelId: string, stayId: string): Promise<number | null> {
  const folio = await getFolio(hotelId, stayId);
  return folio ? folio.balance : null;
}

/* ── B · In house → charge ────────────────────────────────────────── */

export async function postCharge(
  hotelId: string,
  stayId: string,
  input: {
    category: ChargeCategory;
    description: string;
    amount: number;
    taxable: boolean;
    businessDate: string;
    /** A GM's allow over the company's credit limit, with why (D27-275). */
    overLimitReason?: string;
    /** Picked from the hotel's list (292): a pickup or drop is then travel. */
    inclusionId?: string;
  },
  /** One per press of Post charge, kept until it lands: a repeat posts once. */
  idempotencyKey?: string,
): Promise<OperationResult<Posting>> {
  /* The tax rate comes from the PROPERTY, server-side: the figure that
     lands in the ledger is computed where the rate lives. GST is a
     state subject; a constant in the browser is the wrong place for it. */
  /* The browser's copy of the rule answers instantly and without a
     round trip. It is not the enforcement — the server refuses too —
     but a clerk should not wait on the network to be told a closed
     folio cannot take a charge. */
  const stay = await getStay(hotelId, stayId);
  if (!stay) return refuse("Reservation not found.");
  const permitted = canPostCharge(stay);
  if (!permitted.allowed) return refuse(permitted.reason!);
  if (!input.description.trim()) return refuse("A charge needs a description.");
  if (input.amount === 0) return refuse("A charge of zero is not a charge.");
  if (!(input.amount > 0)) {
    return refuse("A charge is more than zero. To take money off a bill, reverse the charge it corrects.");
  }

  let made: { data?: { id?: string } };
  try {
    made = await api(`/api/hotels/${hotelId}/stays/${stayId}/charges`, {
      method: "POST",
      body: JSON.stringify(input),
      ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      /* Over the company's credit limit (D27-275): the dialog offers a GM the allow. */
      const body = error.body as { needs?: "credit-limit" } | undefined;
      return body?.needs ? { ok: false, reason: error.message, needs: body.needs } : refuse(error.message);
    }
    throw error;
  }

  /* THE LINE THAT WAS STORED, by its id - what the toast names (QA FI-11).
     The last line of the list is another bill's on a split stay. */
  const posting = (await getFolioPostings(hotelId, stayId)).find((p) => p.id === made.data?.id);
  return posting ? { ok: true, data: posting } : { ok: true };
}

export async function reverseChargeAllowed(
  hotelId: string, stayId: string, postingId: string,
): Promise<Permitted> {
  /* Reads the same postings the reversal will act on. A gate that
     consults a different source from the action it guards is not a
     gate — see MEMORY.md 14. */
  const posting = (await getFolioPostings(hotelId, stayId)).find((p) => p.id === postingId);
  if (!posting) return { allowed: false, reason: "Posting not found." };
  return canReverse({ reversed: posting.reversed, isReversal: posting.kind === "reversal" });
}

export async function reverseCharge(
  hotelId: string, stayId: string, postingId: string,
  /** D27-117: required - the server refuses a reversal without one. */
  reason: string,
): Promise<OperationResult<Posting>> {
  /* The reversal is a NEW row. Nothing is edited and nothing is
     deleted, so the posting count goes UP when something is undone —
     which is the opposite of what most people expect and exactly what
     makes the ledger auditable. */
  try {
    await api(
      `/api/hotels/${hotelId}/stays/${stayId}/charges/${postingId}/reverse`,
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message);
    throw error;
  }

  const reversal = (await getFolioPostings(hotelId, stayId)).at(-1);
  return reversal ? { ok: true, data: reversal } : { ok: true };
}

/** EDIT A CHARGE (the owner's D27-157): its price, its words, or both, with a
    reason. The server reverses the old line and posts the corrected one in
    one step, and says no - with the sentence - where it may not. */
export async function editCharge(
  hotelId: string, stayId: string, postingId: string,
  edit: { description: string; amount: number; reason: string },
): Promise<OperationResult> {
  try {
    await api(`/api/hotels/${hotelId}/stays/${stayId}/charges/${postingId}/edit`,
      { method: "POST", body: JSON.stringify(edit) });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message);
    throw error;
  }
}

/** CHANGE THE RATE (the owner's D27-157, D27-162): the stay's rate a night,
    with a reason. The server corrects every night already charged to it (a
    closed day's through Closed days) and the night audit charges the rest at
    it - or, if one night cannot be corrected, changes nothing and says which. */
export async function changeRate(
  hotelId: string, stayId: string,
  /** `includesGst`: the rate typed is all-in, split by the server (D27-199). */
  input: { rate: number; reason: string; includesGst?: boolean },
): Promise<OperationResult<{ corrected: number }>> {
  try {
    const res = await api<{ data?: { corrected: number } }>(
      `/api/hotels/${hotelId}/stays/${stayId}/rate`,
      { method: "POST", body: JSON.stringify(input) });
    return { ok: true, ...(res?.data ? { data: res.data } : {}) };
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message);
    throw error;
  }
}

/** HOW IT WAS PAID (the owner's D27-397): the payment reversed and taken
    again the same day the new way, with the reason - the owner, an Admin or
    the GM. Refused, in a sentence, on a closed day or a counted drawer. */
export async function changePaymentMethod(
  hotelId: string, stayId: string, postingId: string, input: { method: string; reason: string; cardMachineId?: string },
): Promise<OperationResult> {
  try {
    await api(`/api/hotels/${hotelId}/stays/${stayId}/payments/${postingId}/method`,
      { method: "POST", body: JSON.stringify(input) });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message);
    throw error;
  }
}

/** What Settle hands the server: a stay's bill, or a group's master bill. */
export interface SettleInput {
  /** The way of paying; absent when `lines` name several. */
  method?: string; amount: number; businessDate: string;
  /** ONE PAYMENT, SEVERAL WAYS (2 December): adding up to `amount`, each
      taken as its own payment in one go - all or none. */
  lines?: { method: string; amount: number }[];
  /** D25-40: more than ₹1,00,000 in cash at once needs one of these. */
  pan?: string; form97?: boolean;
  /** D27-4: the desk confirmed a payment larger than the bill. */
  heldAsCredit?: boolean;
  /** Which bill, when the stay's is split (QA FI-2). */
  folioId?: string;
  /** A GM's allow over the company's credit limit, with why (D27-305: a
      group's master bill sent to the city ledger). */
  overLimitReason?: string;
  /** The UPI, card or bank reference (release 42, FIN-1). */
  reference?: string;
  /** The card machine a card payment was taken on (330, release 44 FIN2). */
  cardMachineId?: string;
}

/** SETTLE A GROUP'S MASTER BILL (the owner's D27-305 (10)): the stay's own
    payment door, on the group's host account. "Bill to company" sends it to
    the company's City ledger; over its credit limit the answer names
    `needs: "credit-limit"`, for the GM's allow. */
export async function settleGroupBill(
  hotelId: string, groupId: string, input: SettleInput, idempotencyKey?: string,
): Promise<OperationResult> {
  try {
    await api(`/api/hotels/${hotelId}/groups/${groupId}/payments`, {
      method: "POST",
      body: JSON.stringify(input),
      ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}),
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const body = error.body as { needs?: "credit-limit" } | undefined;
      return body?.needs === "credit-limit"
        ? { ok: false, reason: error.message, needs: "credit-limit" } : refuse(error.message);
    }
    throw error;
  }
}

export async function settle(
  hotelId: string,
  stayId: string,
  input: SettleInput,
  /** One per press of Take payment, kept until it lands. */
  idempotencyKey?: string,
): Promise<OperationResult<Taken>> {
  let taken: { data?: Taken } | undefined;
  try {
    taken = await api<{ data?: Taken }>(`/api/hotels/${hotelId}/stays/${stayId}/payments`, {
      method: "POST",
      body: JSON.stringify(input),
      ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}),
    });
  } catch (error) {
    if (error instanceof ApiError) return refuse(error.message);
    throw error;
  }
  /* Taken. It read the whole bill again here, for a line nobody used; when
     that read failed the payment stood and the dialog never closed, the
     amount still in it (speed finding 7). The panel reads the bill itself.
     The payment's line and its advance receipt's number (release 42, FIN-1). */
  return taken?.data ? { ok: true, data: taken.data } : { ok: true };
}

/** A payment taken: its first line, and its advance receipt's number (none
    for "Bill to company" or after check-out). */
export interface Taken { id: string; receipt: string | null }
