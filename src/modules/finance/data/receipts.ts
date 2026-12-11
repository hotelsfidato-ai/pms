import { api, ApiError } from "@/lib/api";
import type { OperationResult } from "@/data/repositories/result";
import { refuse } from "@/data/repositories/result";

/* RELEASE 42, LANE FIN (migrations 315, 316): the advance receipt, the desk's
   discount at check-out and its settings, and a company's opening bills. The
   server decides every rule; these only carry them. */

export interface AdvanceReceipt {
  number: string;
  date: string;
  at: string;
  takenBy: string | null;
  guest: string;
  booking: string;
  room: string | null;
  checkIn: string;
  checkOut: string;
  amount: number;
  lines: { method: string; amount: number; reference: string | null; roundOff: number; takenBack: boolean }[];
  takenBack: boolean;
  hotel: {
    name: string; address: string | null; city: string | null; state: string | null;
    phone: string | null; gstin: string | null; legalName: string | null;
  };
}

/** The receipt a payment line belongs to; null when it has none. */
export async function getAdvanceReceipt(hotelId: string, stayId: string, postingId: string): Promise<AdvanceReceipt | null> {
  try {
    return await api<AdvanceReceipt>(`/api/hotels/${hotelId}/stays/${stayId}/receipts/${postingId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

async function send<T = void>(path: string, method: string, body: unknown, key?: string): Promise<OperationResult<T>> {
  try {
    const data = await api<T>(path, {
      method, body: JSON.stringify(body), ...(key ? { headers: { "idempotency-key": key } } : {}),
    });
    return { ok: true, data };
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return refuse(p?.reason ?? error.message);
    }
    throw error;
  }
}

/* ── The desk's discount at check-out ───────────────────────────── */

export interface DiscountView {
  cap: number;
  reasons: string[];
  roomCharges: number;
  /** % given on this stay so far. */
  given: number;
  /** What waits with the GM, in words; null when nothing does. */
  pending: string | null;
  invoice: string | null;
  /** The owner, an Admin and the GM give any percentage. */
  anyAmount: boolean;
}

export const getDiscountView = (hotelId: string, stayId: string) =>
  api<DiscountView>(`/api/hotels/${hotelId}/stays/${stayId}/discount`);

export const giveDiscount = (hotelId: string, stayId: string, input: { percent: number; reason: string; note?: string }, key: string) =>
  send<{ given: boolean; asked?: boolean; amount?: number }>(`/api/hotels/${hotelId}/stays/${stayId}/discount`, "POST", input, key);

export interface DiscountRules { cap: number; reasons: string[] }
export const getDiscountRules = (hotelId: string) => api<DiscountRules>(`/api/hotels/${hotelId}/discount-rules`);
export const setDiscountRules = (hotelId: string, rules: DiscountRules) =>
  send(`/api/hotels/${hotelId}/discount-rules`, "PUT", rules);

/* ── A company's opening bills ──────────────────────────────────── */

export const addOpeningBill = (hotelId: string, input: { companyId: string; reference: string; billDate: string; amount: number }) =>
  send<{ id: string }>(`/api/hotels/${hotelId}/opening-bills`, "POST", input);

export const takeBackOpeningBill = (hotelId: string, id: string, reason: string) =>
  send(`/api/hotels/${hotelId}/opening-bills/${id}/take-back`, "POST", { reason });
