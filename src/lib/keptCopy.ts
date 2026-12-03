import { apiBase, authHeaders } from "@/lib/api";

/* THE COPY WE KEPT (the owner, 2 December; api/src/keptCopies.ts): the PDF
   of a tax invoice or credit note as it was issued, or of a voucher as it was
   sent, kept in the hotel's file store and never written over. Read through
   the shared attachments routes, under the person's own sign-in, and opened
   in a new tab as View voucher opens its PDF. The newest one kept. */
export async function openKeptCopy(
  hotelId: string, table: "invoices" | "reservations", id: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const tab = window.open("", "_blank");
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  const base = `${await apiBase()}/api/hotels/${encodeURIComponent(hotelId)}/attachments`;
  const fail = (reason: string) => { tab?.close(); return { ok: false as const, reason }; };
  try {
    const listed = await fetch(`${base}?table=${table}&id=${encodeURIComponent(id)}`, { headers });
    const files = listed.ok
      ? ((await listed.json()) as { files?: { id: string; contentType: string }[] }).files ?? []
      : [];
    const kept = files.find((f) => f.contentType === "application/pdf");
    if (!kept) {
      return fail(table === "invoices"
        ? "No copy was kept of this one: it was issued before copies were kept."
        : "No copy was kept: a voucher is kept when it is sent.");
    }
    const file = await fetch(`${base}/${kept.id}/file`, { headers });
    if (!file.ok) {
      const body = (await file.json().catch(() => null)) as { error?: string } | null;
      return fail(body?.error ?? "The kept copy could not be opened.");
    }
    const url = URL.createObjectURL(await file.blob());
    if (tab) tab.location.href = url; else window.location.href = url;
    return { ok: true };
  } catch {
    return fail("The kept copy needs the connection to open.");
  }
}

/* SAVE PDF (the owner, 3 December): a tax invoice's PDF as the guest is
   emailed it - the copy kept when it was issued, else drawn now by the same
   renderer (api/src/modules/guest-messaging/invoices.ts). Saved to the
   device as a file, named by the server. */
export async function saveInvoicePdf(
  hotelId: string, number: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const headers = new Headers(await authHeaders());
  headers.delete("content-type");
  try {
    const res = await fetch(
      `${await apiBase()}/api/hotels/${encodeURIComponent(hotelId)}/invoice-pdf/${number}`, { headers });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string; reason?: string } | null;
      return { ok: false, reason: body?.error ?? body?.reason ?? "The PDF could not be made." };
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "Tax-invoice.pdf";
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true };
  } catch {
    return { ok: false, reason: "Saving the PDF needs the connection." };
  }
}
