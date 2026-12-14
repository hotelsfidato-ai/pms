import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import StaffRecordPage from "@/modules/admin/pages/StaffRecord";

/* ══════════════════════════════════════════════════════════════════
   ONE PERSON'S RECORD (the owner, 6 December; 304)

   The page draws Edit only where the server says `mayEdit`, shows an
   Aadhaar as its last four digits, and its edit box takes no more than
   four. Who may is the server's (api/test/modules/admin/staffRecord.test.ts).
   ══════════════════════════════════════════════════════════════════ */

const ID = "11111111-1111-1111-1111-111111111111";
const record = (mayEdit: boolean) => ({
  id: ID, name: "Sunita Kulkarni", mayEdit, photosOffered: false,
  record: {
    dateOfBirth: "1990-04-12", address: "12 MG Road", designation: "Front office executive",
    joiningDate: "2024-06-01", emergencyName: "Meena", emergencyRelation: "Mother",
    emergencyPhone: "+91 98765 43210", idType: "aadhaar", idNumber: "0123",
    hasPhoto: false, idPhotoSides: null,
  },
});

function open(mayEdit: boolean) {
  const sent: { method: string; body: unknown }[] = [];
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    if (url !== `/api/admin/staff/${ID}/record`) throw new apiModule.ApiError(404, "Not found.");
    if ((init?.method ?? "GET") === "GET") return record(mayEdit) as never;
    sent.push({ method: init!.method!, body: JSON.parse(String(init!.body)) });
    return { ok: true } as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/people/${ID}`]}>
        <Routes><Route path="/people/:id" element={<StaffRecordPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a person's record", () => {
  it("opens read-only for the person themselves, the Aadhaar as its last four", async () => {
    open(false);
    await screen.findByText("Sunita Kulkarni");
    expect(screen.getByText("XXXX XXXX 0123")).toBeTruthy();
    expect(screen.getByText(/ask your manager/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("says what is kept, why and who sees it, and asks for no tick (ST-1)", async () => {
    open(true);
    await screen.findByText("Sunita Kulkarni");
    const notice = document.querySelector("[data-staff-notice]")!;
    expect(notice.textContent).toMatch(/kept for this person's employment/);
    expect(notice.textContent).toMatch(/seen only by this person, the manager of the property they work at, and the owner/);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("offers Edit to their manager, and the Aadhaar box keeps four digits", async () => {
    const sent = open(true);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    const last4 = within(dialog).getByLabelText(/Last 4 digits/) as HTMLInputElement;
    expect(last4.maxLength).toBe(4);
    fireEvent.change(last4, { target: { value: "98a76" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "PUT", body: { idType: "aadhaar", idNumber: "9876" } });
  });
});
