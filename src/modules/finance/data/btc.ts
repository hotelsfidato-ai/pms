import { api, ApiError } from "@/lib/api";

/* BTC: every bill sent to a company ("Bill to company"), what was paid on
   each and the TDS kept back; a company's payment recorded against chosen
   bills (BT-1, BT-2, migration 312). The server's own figures: nothing is
   added up here but the screen's totals. */

export type BtcState = "open" | "part" | "paid";

export interface BtcBillPayment {
  paymentId: string;
  receivedOn: string;
  method: string;
  reference: string | null;
  amount: number;
  tds: { section: string; amount: number } | null;
}

export interface BtcBill {
  /** The transfer's line on the bill; an opening bill's own id. */
  id: string;
  /** A company's unpaid bill from before Fidato (release 42, FIN-3): its old
      number is `reference`; no guest, room or tax invoice. */
  opening: boolean;
  date: string;
  guest: string | null;
  room: string | null;
  reference: string | null;
  account: string;
  companyId: string | null;
  bookingSourceId: string | null;
  invoice: string | null;
  amount: number;
  received: number;
  tds: number;
  left: number;
  age: number;
  state: BtcState;
  payments: BtcBillPayment[];
}

/** A company's payment with money not yet put on a bill. */
export interface BtcUnmatched {
  id: string;
  account: string;
  companyId: string | null;
  bookingSourceId: string | null;
  receivedOn: string;
  method: string;
  reference: string | null;
  amount: number;
  left: number;
}

export interface BtcView {
  businessDate: string;
  methods: Record<string, string>;
  sections: string[];
  bills: BtcBill[];
  unmatched: BtcUnmatched[];
}

export interface BtcLine { id: string; amount: number; tdsSection?: string; tdsAmount?: number }

export const getBtc = (hotelId: string) => api<BtcView>(`/api/hotels/${hotelId}/btc`);

type Result = { ok: true } | { ok: false; reason: string };

async function call(path: string, body: unknown): Promise<Result> {
  try {
    await api(path, { method: "POST", body: JSON.stringify(body) });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string; error?: string } | undefined;
      return { ok: false, reason: p?.reason ?? p?.error ?? error.message };
    }
    throw error;
  }
}

export const recordBtcPayment = (hotelId: string, input: {
  companyId: string | null; bookingSourceId: string | null; receivedOn: string; method: string;
  reference: string; note: string; bills: BtcLine[];
}) => call(`/api/hotels/${hotelId}/btc/payments`, {
  ...input, companyId: input.companyId ?? undefined, bookingSourceId: input.bookingSourceId ?? undefined,
});

export const matchBtcPayment = (hotelId: string, paymentId: string, bills: BtcLine[]) =>
  call(`/api/hotels/${hotelId}/btc/payments/${paymentId}/match`, { bills });

/** A closed company bill's payment typed by mistake, billed to the company
    instead (the owner, 10 Dec): the whole payment, with the reason. */
export const moveToCompany = (hotelId: string, stayId: string, postingId: string, amount: number, reason: string) =>
  call(`/api/hotels/${hotelId}/stays/${stayId}/payments/${postingId}/to-company`, { amount, reason });
