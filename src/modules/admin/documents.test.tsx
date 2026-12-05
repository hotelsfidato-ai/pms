import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import * as apiModule from "@/lib/api";
import { useUi } from "@/lib/ui";
import { AGRA_HOTEL, signedIn } from "@/test/app";
import Documents from "./pages/property/Documents";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS › DOCUMENTS (the owner's D27-344, D27-348)

   Each document's own component, drawn with the hotel's header and a
   made-up guest, SAMPLE · NOT VALID and no GSTIN; Print a sample prints
   only the sample. Nothing is saved or sent.
   ══════════════════════════════════════════════════════════════════ */

const PROPERTY = {
  id: "h1", code: "AGR", name: "Agra Test Hotel", city: "Agra", state: "Uttar Pradesh", gstin: "09ABCDE1234F1Z5",
  phone: "+91 562 000 0000", email: "desk@example.test", addressLine: "1 Fort Road", isActive: true, rooms: 10,
  roomTypes: ["Deluxe"], website: null, pan: null, fssaiNumber: null, housePolicies: ["Photo ID at check-in."],
};

function open() {
  signedIn({ scope: {
    staffId: "33333333-3333-3333-3333-333333333333", email: "owner@fidato.in", fullName: "Owner",
    isGroupAdmin: false, hotels: [{ hotelId: AGRA_HOTEL, role: "owner" }],
  } });
  useUi.setState({ hotelId: "AGR" });
  const sent: string[] = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") sent.push(path);
    if (path === "/api/admin/hotels/AGR") return { property: PROPERTY, staff: [], grantableRoles: [] } as never;
    return { name: "Fidato Hotels", logo: null } as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Documents /></MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const sample = () => document.querySelector("[data-documents-sample]")!;

describe("Settings › Documents", () => {
  it("draws the tax invoice with the hotel's header, a made-up guest, SAMPLE · NOT VALID and no GSTIN", async () => {
    const sent = open();
    await screen.findAllByText("Agra Test Hotel");
    expect(sample().querySelector("[data-invoice-sheet]")).toBeTruthy();
    expect(sample().querySelector("[data-test-document]")!.textContent).toBe("SAMPLE · NOT VALID");
    expect(sample().textContent).toContain("A. Sample Guest");
    expect(sample().textContent).not.toContain("09ABCDE1234F1Z5");
    expect(screen.getByText(/Issued and printed by itself when the guest checks out/)).toBeTruthy();
    expect(sent, "nothing is saved").toEqual([]);
  });

  it.each([
    ["Proforma bill", "Proforma Bill"],
    ["Registration card", "Registration Card"],
    ["Restaurant bill", "Paneer Tikka"],
  ])("draws the %s's sample", async (tab, words) => {
    open();
    await screen.findAllByText("Agra Test Hotel");
    fireEvent.mouseDown(screen.getByRole("tab", { name: tab }));
    fireEvent.click(screen.getByRole("tab", { name: tab }));
    expect(await screen.findAllByText(words)).not.toHaveLength(0);
    expect(sample().textContent).toContain("SAMPLE · NOT VALID");
    expect(sample().textContent).not.toContain("09ABCDE1234F1Z5");
  });

  /* The owner, 2 December: the confirmation email, beside the voucher. */
  it("previews the confirmation email in a frame that runs nothing, and goes back to the voucher", async () => {
    const asked: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      asked.push(String(url));
      return String(url).endsWith("sample-email.html")
        ? new Response("<p>SAMPLE · NOT VALID</p>", { headers: { "content-type": "text/html" } })
        : new Response("%PDF-", { headers: { "content-type": "application/pdf" } });
    });
    open();
    await screen.findAllByText("Agra Test Hotel");
    expect(screen.queryByRole("button", { name: /Preview the confirmation email/ }), "only on the voucher").toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Booking voucher" }));
    fireEvent.click(screen.getByRole("tab", { name: "Booking voucher" }));
    fireEvent.click(await screen.findByRole("button", { name: /Preview the confirmation email/ }));
    const frame = await screen.findByTitle("Sample confirmation email");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toBe("<p>SAMPLE · NOT VALID</p>");
    expect(asked.some((u) => u.endsWith("/api/hotels/AGR/documents/sample-email.html"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Show the voucher/ }));
    expect(screen.queryByTitle("Sample confirmation email")).toBeNull();
  });

  it("prints only the sample, in the hotel's check-out copies: one by default (291)", async () => {
    open();
    await screen.findAllByText("Agra Test Hotel");
    const printed: string[][] = [];
    vi.spyOn(window, "print").mockImplementation(() => {
      printed.push([...document.querySelectorAll(".invoice-print [data-invoice-sheet]")]
        .map((s) => s.querySelector("[data-invoice-copy]")?.textContent ?? ""));
    });
    fireEvent.click(screen.getByRole("button", { name: /Print a sample/ }));
    expect(printed, "one sheet, no copy line (release 38)").toEqual([[""]]);
  });

  /* The owner, 3 December: the copies check-out prints, set here; 1 or 2. */
  it("sets the copies printed at check-out, and says a reprint is marked Duplicate", async () => {
    const sent = open();
    await screen.findAllByText("Agra Test Hotel");
    expect(document.body.textContent).toContain("Check-out prints one copy, with no copy line.");
    expect(document.body.textContent).toContain("A reprint from the invoice is marked Duplicate");
    fireEvent.click(screen.getByRole("tab", { name: "2 copies" }));
    await vi.waitFor(() => expect(sent).toContain("/api/hotels/AGR/desk-settings"));
  });
});
