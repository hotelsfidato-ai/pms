import { apiBase, authHeaders, billTooBig } from "@/lib/api";

/* ══════════════════════════════════════════════════════════════════
   THE PETTY CASH BOOK (the owner's D27-370) - the screens' half

   A paid-out from the desk's drawer or a restaurant's tin has a category and
   may have a photo of its bill. The five words are the database's (245, the
   `*_category_known` checks) and the server's (api finance/expenses.ts);
   the till's Cash step and Cashiering both take them from here.
   ══════════════════════════════════════════════════════════════════ */

export const EXPENSE_CATEGORIES = ["Kitchen", "Housekeeping", "Maintenance", "Office", "Other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

type Result<T = object> = ({ ok: true } & T) | { ok: false; reason: string };

/** Where a paid-out's photo lives: the desk's drawer or the restaurant's day. */
export const expensePhotoPath = (hotelId: string, place: "desk" | "till", id: string) =>
  `${movementsPath(hotelId, place)}/${id}/photo`;

/** Where a movement is recorded: the desk's drawer or the restaurant's day. */
export const movementsPath = (hotelId: string, place: "desk" | "till") =>
  `/api/hotels/${hotelId}/${place === "desk" ? "cashier-shift" : "till/day-end"}/movements`;

/** Who gave a Cash in (the owner, 3 December; migration 290): the server's
    four words, and how the screens say them. */
export const MONEY_IN_SOURCES = [
  ["owner", "The owner"], ["office", "The office"], ["bank", "Bank withdrawal"], ["other", "Other"],
] as const;
export const sourceLabel = (s: string | null | undefined) =>
  MONEY_IN_SOURCES.find(([k]) => k === s)?.[1] ?? "-";

/** A form to `path` with the file in it, never held offline. */
async function sendForm(path: string, file: File, fields: Record<string, string | number> = {}):
  Promise<Result<{ id?: string }>> {
  const tooBig = billTooBig(file);
  if (tooBig) return { ok: false, reason: tooBig };
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, String(v));
  form.set("file", file);
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(`${await apiBase()}${path}`, { method: "POST", headers, body: form });
    const body = (await res.json().catch(() => null)) as
      { ok?: boolean; id?: string; reason?: string; error?: string } | null;
    return res.ok && body?.ok ? { ok: true, ...(body.id ? { id: body.id } : {}) }
      : { ok: false, reason: body?.reason ?? body?.error ?? "The photo was not saved." };
  } catch {
    return { ok: false, reason: "The photo needs the connection. Add it when you are back online." };
  }
}

/** The photo of the bill or slip, added to a movement already recorded. */
export const attachExpensePhoto = (path: string, file: File): Promise<Result> => sendForm(path, file);

/** A movement and its photo in one request (290): how an expense is saved
    where the hotel asks for its bill's photo - never one without the other. */
export const recordWithPhoto = (
  path: string, fields: Record<string, string | number | undefined>, file: File,
) => sendForm(path, file, Object.fromEntries(
  Object.entries(fields).filter((e): e is [string, string | number] => e[1] !== undefined)));

/** The photo, fetched with the person's own sign-in, as an address only this browser opens. */
export async function expensePhoto(path: string): Promise<Result<{ url: string }>> {
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(`${await apiBase()}${path}`, { headers });
    if (!res.ok) return { ok: false, reason: "The photo could not be opened." };
    return { ok: true, url: URL.createObjectURL(await res.blob()) };
  } catch {
    return { ok: false, reason: "The photo needs the connection." };
  }
}
