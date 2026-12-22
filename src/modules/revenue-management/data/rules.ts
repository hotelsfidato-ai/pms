import { api } from "@/lib/api";

/* Pricing rules (D22D-4) - the seam. The server decides who may, checks every
   rule and works out what each suggests; this only carries them. Each write
   names its own address on its line (`neverWritesARate.test.ts`). */

export type RuleKind = "month" | "weekday" | "season" | "occupancy" | "lead_time" | "last_minute";

export interface PricingRule {
  id: string; name: string; kind: RuleKind;
  /** 1 January to 12 December; 0 Sunday to 6 Saturday. */
  months: number[] | null; weekdays: number[] | null;
  dateFrom: string | null; dateTo: string | null;
  occFrom: number | null; occTo: number | null;
  daysFrom: number | null; daysTo: number | null;
  /** Null: every room type with its own rate. */
  roomTypeIds: string[] | null;
  /** Up, or down with a minus. */
  change: number; unit: "percent" | "rupees";
  floor: number | null; ceiling: number | null;
}
export type RuleDraft = Omit<PricingRule, "id">;

export interface PricingRules {
  on: boolean; mayChange: boolean;
  roomTypes: { id: string; name: string; floor: number | null; ceiling: number | null; follows: string | null }[];
  /** In the hotel's order: the first that fits a night is the one used. */
  rules: PricingRule[];
}

const at = (code: string) => `/api/hotels/${encodeURIComponent(code)}`;

export const RULES_KEY = (code: string) => ["pricing-rules", code] as const;

export const getRules = (code: string) => api<PricingRules>(`${at(code)}/revenue/rules`);

export const switchRules = (code: string, on: boolean) =>
  api<{ ok: true }>(`${at(code)}/revenue/rules/switch`, { method: "PUT", body: JSON.stringify({ on }) });

export const orderRules = (code: string, ids: string[]) =>
  api<{ ok: true }>(`${at(code)}/revenue/rules/order`, { method: "PUT", body: JSON.stringify({ ids }) });

export const addRule = (code: string, rule: RuleDraft) =>
  api<{ ok: true }>(`${at(code)}/revenue/rules`, { method: "POST", body: JSON.stringify(rule) });

export const saveRule = (code: string, id: string, rule: RuleDraft) =>
  api<{ ok: true }>(`${at(code)}/revenue/rules/${id}`, { method: "PUT", body: JSON.stringify(rule) });

export const removeRule = (code: string, id: string) =>
  api<{ ok: true }>(`${at(code)}/revenue/rules/${id}`, { method: "DELETE" });
