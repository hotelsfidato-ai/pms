import { api } from "@/lib/api";

/* Settings → Messages (Settings phase 6; D27-252, D27-261) - the seam.
   The server decides who may (the owner, an administrator, the GM) and
   what "no saved switch" means (today's behaviour; the invoice off). */

export interface MessageSwitch {
  kind: string;
  label: string;
  when: string;
  isOn: boolean;
  /** The invoice only: invoices issued before it never go by themselves. */
  switchedOnAt?: string | null;
  changedBy: string | null;
  changedAt: string | null;
}

export interface MessageSwitches {
  messages: MessageSwitch[];
  catchUp: { from: string; until: string };
}

export const getMessageSwitches = (hotel: string) =>
  api<MessageSwitches>(`/api/hotels/${hotel}/guest-message-settings`);

export const setMessageSwitch = (
  hotel: string, kind: string, body: { isOn: boolean },
) => api<{ ok: true }>(`/api/hotels/${hotel}/guest-message-settings/${kind}`, {
  method: "PUT", body: JSON.stringify(body),
});

/** Daily report emails (D27-280): each report On/Off and its own addresses. */
export interface DailyReportEmail {
  key: string;
  title: string;
  contains: string;
  isOn: boolean;
  addresses: string[];
  changedBy: string | null;
  changedAt: string | null;
}

export interface ReportEmails {
  reports: DailyReportEmail[];
  /** The sender's sentence where nothing can be sent yet; null when it can. */
  notConnected: string | null;
}

export const getReportEmails = (hotel: string) => api<ReportEmails>(`/api/hotels/${hotel}/report-emails`);

export const setReportEmails = (
  hotel: string, reports: Pick<DailyReportEmail, "key" | "isOn" | "addresses">[],
) => api<{ ok: true }>(`/api/hotels/${hotel}/report-emails`, { method: "PUT", body: JSON.stringify({ reports }) });

/** The hotel's own email wording (D22D-11, 350). */
export interface EmailTemplate {
  kind: string;
  label: string;
  /** When it goes. */
  when: string;
  subject: string;
  body: string;
  /** This hotel's words, or the standard ones. */
  isOurs: boolean;
  changedBy: string | null;
  changedAt: string | null;
}
export interface EmailTemplates {
  isOn: boolean;
  notConnected: string | null;
  /** What {may be filled in}, by name. */
  fields: string[];
  templates: EmailTemplate[];
}
export interface Words { subject: string; body: string }

const wording = (hotel: string, rest = "") => `/api/hotels/${hotel}/email-templates${rest}`;
export const getEmailTemplates = (hotel: string) => api<EmailTemplates>(wording(hotel));
export const switchEmailWording = (hotel: string, isOn: boolean) =>
  api<{ ok: true }>(wording(hotel), { method: "PUT", body: JSON.stringify({ isOn }) });
export const saveEmailTemplate = (hotel: string, kind: string, words: Words) =>
  api<{ ok: true }>(wording(hotel, `/${kind}`), { method: "PUT", body: JSON.stringify(words) });
export const standardEmailTemplate = (hotel: string, kind: string) =>
  api<{ ok: true }>(wording(hotel, `/${kind}`), { method: "DELETE" });
/** Filled in from a real booking: the number typed, or the newest that fits. */
export const previewEmailTemplate = (hotel: string, kind: string, words: Words, reference: string) =>
  api<Words & { reference: string }>(wording(hotel, `/${kind}/preview`),
    { method: "POST", body: JSON.stringify({ ...words, reference }) });

/** `anyway`: the clerk's yes to "Send anyway?" for a record-only booking (288). */
export const sendInvoice = (hotel: string, number: string, anyway = false) =>
  api<{ ok: true }>(`/api/hotels/${hotel}/invoices/${number}/send`,
    { method: "POST", body: JSON.stringify(anyway ? { anyway } : {}) });
