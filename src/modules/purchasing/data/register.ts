import { api } from "@/lib/api";

/* The purchase register (release 43): supplier bills and returns, bill by
   bill, with GST by rate. A return's figures are negative (a debit note).
   The server is purchasing/supplierBills.ts. */

export interface RegisterBill {
  id: string; kind: "bill" | "return"; number: string; date: string; supplier: string; gstin: string | null;
  billNo: string | null; against: string | null; payment: "cash" | "credit" | null; claimable: boolean | null;
  place: "intra" | "inter" | "unknown";
  byRate: Record<string, { taxable: number; gst: number }>;
  taxable: number; cgst: number | null; sgst: number | null; igst: number | null; gstNotPlaced: number | null;
  gst: number; expenses: number; charges: number; roundOff: number; total: number; tds: number; payable: number;
}

export const getPurchaseRegister = (hotel: string, from: string, to: string, supplier: string | null) =>
  api<{ rows: RegisterBill[]; rates: number[]; hotelGstin: string | null }>(
    `/api/hotels/${hotel}/purchasing/register?from=${from}&to=${to}${supplier ? `&supplier=${supplier}` : ""}`);

export const getBillForm = (hotel: string) =>
  api<{ suppliers: { id: string; name: string; gstin: string | null }[]; today: string }>(
    `/api/hotels/${hotel}/purchasing/bill-form`);
