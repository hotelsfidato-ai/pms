import { api, ApiError } from "@/lib/api";
import { BUSINESS_DATE } from "@/data/repositories/businessDate";
import { fetchOr } from "@/data/repositories/http";
/* ══════════════════════════════════════════════════════════════════
   DIRECTORY — over HTTP, as of CP9e

   Guests, companies, staff, the audit trail, and what the property is
   configured as.

   Two things here are still NOT from the database, and both are
   deliberate rather than unfinished:

     · The ROLE MATRIX is `src/lib/permissions.ts`. It is the single
       source the navigation, every disabled button and the API all
       read. Serving it over HTTP would make it two sources.

     · INTEGRATION STATUS is a statement about the PROJECT, not about
       a hotel. There is no table for it because there is nothing to
       store: STAAH is quoted, Sattva is live in eZee, the CRS runs 32
       properties. Those are facts about a plan.
   ══════════════════════════════════════════════════════════════════ */


/* ── Guests ──────────────────────────────────────────────────────── */

export interface GuestRecord {
  id: string;
  /** The latest stay's guest: the Guest 360 a row opens. */
  guestId?: string;
  name: string;
  stays: number;
  nights: number;
  /** Latest departure that has already happened. */
  lastStay: string | null;
  /** Earliest arrival still ahead — a returning guest. */
  nextStay: string | null;
  totalSpend: number;
  openBalance: number;
  sources: string[];
  /**
   * Two stays under one name that OVERLAP. Either these are two people
   * sharing a name — in which case grouping them is wrong — or
   * something was entered twice. A guest who simply booked through
   * Agoda once and walked in the next month is NOT flagged: that is one
   * guest behaving normally, and a warning that fires on half the list
   * is a warning nobody reads.
   */
  possibleDuplicate: boolean;
}

export async function listGuests(hotelId: string, phoneDigits = ""): Promise<GuestRecord[]> {
  if (!hotelId) return [];
  return fetchOr<GuestRecord[]>(
    /* ?phone=: the guests whose phone holds these digits (UXF-28). */
    `/api/hotels/${hotelId}/guests?asOn=${BUSINESS_DATE}${phoneDigits ? `&phone=${phoneDigits}` : ""}`,
    [],
  );
}

/* ── Companies ───────────────────────────────────────────────────── */

export interface CompanyRecord {
  id: string;
  name: string;
  kind: "OTA" | "Direct" | "Corporate";
  bookings: number;
  roomNights: number;
  revenue: number;
  openBalance: number;
  /** OTA commission is charged outside the PMS today. */
  commissionPct: number | null;
}

export async function listCompanies(hotelId: string): Promise<CompanyRecord[]> {
  if (!hotelId) return [];
  return fetchOr<CompanyRecord[]>(`/api/hotels/${hotelId}/companies`, []);
}

/**
 * Marks a guest as a VIP, or unmarks them.
 *
 * IT TRAVELS WITH THE GUEST, not the booking — somebody who is a VIP
 * this visit was one last visit, which is why `is_vip` sits on
 * `guests`. Marking them on one stay marks them on the next.
 *
 * The column has been readable since 043 and writable by nothing:
 * half a feature, with the visible half the wrong half.
 */
export async function setGuestVip(
  hotelId: string, guestId: string, isVip: boolean, levelId?: string,
): Promise<{ ok: true; guest: string } | { ok: false; reason: string }> {
  try {
    return await api(`/api/hotels/${hotelId}/guests/${guestId}/vip`, {
      method: "POST", body: JSON.stringify({ isVip, ...(levelId ? { levelId } : {}) }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}

/** What Edit guest shows and changes (GU-1): the person and their address. */
export interface GuestContact {
  id: string; title: string | null; fullName: string; phone: string | null;
  email: string | null; nationality: string; addressLine: string | null;
  city: string | null; state: string | null; pincode: string | null; country: string | null;
}

export const getGuestContact = (hotelId: string, guestId: string): Promise<GuestContact> =>
  api<GuestContact>(`/api/hotels/${hotelId}/guests/${guestId}/record`);

/** Only what changed is sent; blank clears (the server keeps the name and
    nationality). The server's sentence on a refusal. */
/** The guest's company on ONE stay (D27-371): reservations' route, asked
    from the Edit guest dialog on the stay panel. Blank clears. */
export async function saveStayCompany(
  hotelId: string, stayId: string, company: { name: string; gstin: string; address: string },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    return await api(`/api/hotels/${hotelId}/stays/${stayId}/guest-company`, {
      method: "PUT", body: JSON.stringify(company),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}

export async function saveGuestContact(
  hotelId: string, guestId: string, changes: Partial<Omit<GuestContact, "id">>,
): Promise<{ ok: true; guest: GuestContact } | { ok: false; reason: string }> {
  try {
    return await api(`/api/hotels/${hotelId}/guests/${guestId}`, {
      method: "PATCH", body: JSON.stringify(changes),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      const p = error.body as { reason?: string } | undefined;
      return { ok: false, reason: p?.reason ?? error.message };
    }
    throw error;
  }
}
