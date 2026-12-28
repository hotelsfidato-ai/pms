import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import * as apiModule from "@/lib/api";
import { HOTEL, startSignedIn } from "@/test/app";
import NightAuditPage from "@/modules/night-audit/pages/NightAudit";
import { AutomaticCard } from "@/modules/night-audit";
import type { AutomaticSetup, NightAuditState } from "@/modules/night-audit/data/nightAudit";

/* ══════════════════════════════════════════════════════════════════
   THE NIGHT AUDIT'S AUTOMATIC STEPS ON SCREEN (D22D-8)

   Settings › Times and rules shows the four switches, every one "Off"
   until somebody puts it on, with Edit only for those who may change
   them. The Night audit's closed card lists "Done automatically" only
   when the audit did something by itself - with the switches off the
   card is the one it always was.
   ══════════════════════════════════════════════════════════════════ */

const { ApiError } = apiModule;
const SLOW = { timeout: 10_000 };
const SHOWN = "2026-09-16";

const OFF: AutomaticSetup = {
  auto: false, at: null, unarrived: "no_show", cancelReason: null, extend: false, checkOut: false,
  cancelReasons: ["Did not arrive"], mayChange: true,
};

const checklist: NightAuditState = {
  businessDate: SHOWN, nextBusinessDate: "2026-09-17", checks: [], canRun: { allowed: true }, lastRun: null,
};

beforeEach(() => startSignedIn());
afterEach(() => vi.restoreAllMocks());

function server(answers: { checklist?: Partial<NightAuditState>; automatic?: AutomaticSetup; run?: unknown; put?: (b: unknown) => unknown }) {
  vi.spyOn(apiModule, "api").mockImplementation(async (url: string, init?: RequestInit) => {
    const path = url.split("?")[0]!;
    const method = init?.method ?? "GET";
    if (path === `/api/hotels/${HOTEL}/night-audit/automatic`) {
      if (method === "PUT" && answers.put) return answers.put(JSON.parse(String(init?.body))) as never;
      return answers.automatic as never;
    }
    if (method === "GET" && path === `/api/hotels/${HOTEL}/night-audit`) return { ...checklist, ...answers.checklist } as never;
    if (method === "GET" && path.startsWith(`/api/hotels/${HOTEL}/night-audit/`)) return [] as never;
    if (method === "POST" && path === `/api/hotels/${HOTEL}/night-audit/run`) return answers.run as never;
    throw new ApiError(500, `Unexpected request: ${method} ${url}`);
  });
}

const wrap = (ui: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/h/${HOTEL}/night-audit`]}>
        <Routes><Route path="/h/:code/night-audit" element={ui} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("the automatic steps' card", { timeout: 30_000 }, () => {
  it("says Off for every switch, and saves what is put on", async () => {
    const saved: unknown[] = [];
    server({ automatic: OFF, put: (b) => { saved.push(b); return { ok: true, ...(b as object) }; } });
    wrap(<AutomaticCard hotelId={HOTEL} />);
    expect(await screen.findByText("Night audit by itself", {}, SLOW)).toBeTruthy();
    expect(screen.getAllByText("Off")).toHaveLength(3);
    expect(screen.getByText("Marked no-show")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    /* The kit's Switch has no accessible name (AGENTS.md, a CRS defect): the second
       of three, "Keep a guest still in one more night". */
    await screen.findByText("Keep a guest still in one more night", {}, SLOW);
    fireEvent.click(screen.getAllByRole("switch")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1), SLOW);
    expect(saved[0]).toEqual({ auto: false, at: null, unarrived: "no_show", cancelReason: null, extend: true, checkOut: false });
  });

  it("says a time after midnight works best, and why (V-1)", async () => {
    server({ automatic: { ...OFF, auto: true, at: "23:30" } });
    wrap(<AutomaticCard hotelId={HOTEL} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }, SLOW));
    expect(await screen.findByText(/A time after midnight works best/, {}, SLOW)).toBeTruthy();
    expect(document.body.textContent).toContain("Before midnight, a paid guest due out is past their check-out time, and only a person can check them out");
    /* Words only: the hotel's time is as it was. */
    expect((screen.getByLabelText(/^At/) as HTMLInputElement).value).toBe("23:30");
  });

  it("offers no Edit to somebody who may not change them", async () => {
    server({ automatic: { ...OFF, mayChange: false } });
    wrap(<AutomaticCard hotelId={HOTEL} />);
    expect(await screen.findByText("Night audit by itself", {}, SLOW)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("the closed card", { timeout: 30_000 }, () => {
  const close = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Run night audit" }, SLOW));
    await screen.findByRole("button", { name: /^Close 16 Sep/ }, SLOW);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /^Close 16 Sep/ }));
    await screen.findByText(/is closed\./, {}, SLOW);
  };

  it("lists what the audit did by itself", async () => {
    server({ run: { ok: true, businessDate: SHOWN, roomsPosted: 1, automatic: [
      { act: "extended", reservationId: "r1", room: "204", guest: "Asha Rao",
        detail: "Kept on one more night, to 2026-09-17, at ₹2,400 before tax" },
    ], leftForTheDesk: ["FH-1 · Ravi Shah · money held on the booking or its group: left for the desk"] } });
    wrap(<NightAuditPage />);
    await close();
    expect(screen.getByText("Done automatically")).toBeTruthy();
    expect(document.body.textContent).toContain("Room 204 · Asha Rao · Kept on one more night");
    expect(screen.getByText("Left for the desk")).toBeTruthy();
    expect(document.body.textContent).toContain("FH-1 · Ravi Shah · money held");
  });

  it("with the switches off, says nothing about it", async () => {
    server({ run: { ok: true, businessDate: SHOWN, roomsPosted: 1, automatic: [] } });
    wrap(<NightAuditPage />);
    await close();
    expect(screen.queryByText("Done automatically")).toBeNull();
    expect(screen.queryByText("Left for the desk")).toBeNull();
  });
});

describe("the last run, when it ran by itself (V-3)", { timeout: 30_000 }, () => {
  const LAST = {
    businessDate: "2026-09-15", completedAt: "2026-09-15T21:30:00.000Z", roomsPosted: 12, revenuePosted: 31000, noShows: 1,
    automatic: [{ act: "checked_out" as const, reservationId: "r9", room: "101", guest: "Meera Joshi",
      detail: "Checked out: nothing owed, tax invoice 5EL/2026-27/00012" }],
    leftForTheDesk: ["FH-7 · Ravi Shah · money held on the booking or its group: left for the desk"],
  };

  it("shows what it did, until a person runs the next", async () => {
    server({ checklist: { lastAutomatic: LAST }, run: { ok: true, businessDate: SHOWN, roomsPosted: 1, automatic: [] } });
    wrap(<NightAuditPage />);
    const card = (await screen.findByText(/15 September 2026 was closed by the automatic night audit/, {}, SLOW))
      .closest("[data-last-automatic]")!;
    expect(card.textContent).toContain("12 rooms posted");
    expect(card.textContent).toContain("1 no-show");
    expect(card.textContent).toContain("Done automatically");
    expect(card.textContent).toContain("Room 101 · Meera Joshi · Checked out: nothing owed");
    expect(card.textContent).toContain("Left for the desk");
    expect(card.textContent).toContain("FH-7 · Ravi Shah");

    fireEvent.click(await screen.findByRole("button", { name: "Run night audit" }, SLOW));
    await screen.findByRole("button", { name: /^Close 16 Sep/ }, SLOW);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /^Close 16 Sep/ }));
    await screen.findByText(/is closed\./, {}, SLOW);
    expect(document.querySelector("[data-last-automatic]")).toBeNull();
  });

  it("shows nothing when the last audit was a person's, or the server is older", async () => {
    server({ checklist: { lastAutomatic: null } });
    wrap(<NightAuditPage />);
    await screen.findByRole("button", { name: "Run night audit" }, SLOW);
    expect(document.querySelector("[data-last-automatic]")).toBeNull();
  });
});
