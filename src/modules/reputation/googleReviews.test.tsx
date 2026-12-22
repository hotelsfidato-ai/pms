import { readFileSync } from "node:fs";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import * as apiModule from "@/lib/api";
import { ruleFor } from "@/lib/offline";
import ReviewsPage from "@/modules/reputation/pages/Reviews";
import { bytesOf } from "@/modules/reputation/data/googleReviews";

/* Google reviews on the Reviews page (D22D-5, D22D-9): a switch per hotel,
   off. Off, the page is as it was and Google is never asked. On: as Google
   sends them, a dash for a figure not given, a failed read said, and a reply
   that a person writes and is asked about once. */

const DEPARTURES = {
  link: null, linkSetAt: null, linkSetBy: null, maySetLink: true, mayAsk: true, canSend: true, notConnected: null,
  daysBack: 30, departures: [],
};
const review = (over: Record<string, unknown> = {}) => ({
  id: "rev-1", stars: 5, name: "Tara Quillen", writtenAt: "2026-12-20T09:15:00Z", changedAt: null,
  text: "Spotless room.", photos: 2, videos: 0, reply: null, sentBy: null, sentAt: null, ...over });
const answered = review({ id: "rev-2", stars: 1, name: "Sunil P", text: "Noise.", photos: 0,
  reply: { text: "Call us for a discount.", at: "2026-12-12T10:00:00Z", state: "rejected", violation: "ADVERTISING_AND_SOLICITATION" } });
const google = (over: Record<string, unknown> = {}) => ({
  connected: true, matched: true, matchedAt: null, matchedBy: null, mayMatch: true, mayReply: true, reason: null,
  list: { average: 4.3, total: 187, reviews: [review(), answered], next: null }, ...over });

type Call = { path: string; method: string; body: unknown };
/** The page at `view`, over a stood-in API; every call it makes, in order. */
function open({ on, view = "", answer = () => google() }: { on: boolean; view?: string; answer?: (c: Call) => unknown }) {
  const calls: Call[] = [];
  vi.spyOn(apiModule, "api").mockImplementation((async (path: string, init: RequestInit = {}) => {
    const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    if (path.endsWith("/modules")) return { modules: [{ module: "google_reviews", enabled: on }] };
    if (path.includes("/reviews/google")) return answer(c);
    return DEPARTURES;
  }) as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/h/5EL/reviews${view}`]}>
        <Routes><Route path="/h/:code/reviews" element={<ReviewsPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>);
  return { calls, asked: () => calls.filter((c) => c.path.includes("/reviews/google")) };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the switch, off", () => {
  it.each(["", "?view=google"])("the page is as it was, and Google is never asked (%s)", async (view) => {
    const { asked, calls } = open({ on: false, view });
    expect(await screen.findByText("The review link")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/modules"))).toBe(true));
    expect(screen.getByText(/Nothing is pulled in from anywhere/)).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByText("Google reviews")).toBeNull();
    expect(asked()).toEqual([]);
  });
});

describe("the switch, on", () => {
  it("opens on asking guests as before; Google is asked only when its view is opened", async () => {
    const { asked } = open({ on: true });
    const tab = await screen.findByRole("tab", { name: "Google reviews" });
    expect(screen.getByText("The review link")).toBeTruthy();
    expect(screen.queryByText(/Nothing is pulled in/)).toBeNull();
    expect(asked()).toEqual([]);
    fireEvent.click(tab);
    expect(await screen.findByText("Tara Quillen")).toBeTruthy();
    expect(asked()).toHaveLength(1);
  });

  it("shows Google's figures and words, the reply with its state, and the ones with no reply", async () => {
    open({ on: true, view: "?view=google" });
    expect(await screen.findByText("4.3 of 5")).toBeTruthy();
    expect(screen.getByText("187")).toBeTruthy();
    expect(screen.getByText("2 photos")).toBeTruthy();
    expect(screen.queryByText("0 photos")).toBeNull();
    expect(screen.getByText(/Rejected by Google: advertising and solicitation/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "No reply yet" }));
    expect(screen.getByText("Tara Quillen")).toBeTruthy();
    expect(screen.queryByText("Sunil P")).toBeNull();
  });

  it("a figure Google does not give is a dash, never 0", async () => {
    open({ on: true, view: "?view=google", answer: () => google({ list: { average: null, total: null, reviews: [], next: null } }) });
    expect(await screen.findByText("No reviews on Google yet")).toBeTruthy();
    for (const label of ["Google's average", "Reviews on Google"]) {
      expect(screen.getByText(label).nextElementSibling!.textContent).toBe("-");
    }
  });

  it("a failed read says it failed, in the server's words, and shows no list", async () => {
    open({ on: true, view: "?view=google", answer: () => {
      throw new apiModule.ApiError(502, "Google's reviews could not be read. Google did not answer."); } });
    expect(await screen.findByText("Google reviews did not load")).toBeTruthy();
    expect(screen.getByText(/Google did not answer/)).toBeTruthy();
    expect(screen.queryByText("No reviews on Google yet")).toBeNull();
  });

  it("not connected: what is needed, and nothing to press", async () => {
    open({ on: true, view: "?view=google", answer: () => google({ connected: false, matched: false, reason: "Google is not connected yet. It needs …", list: null }) });
    expect(await screen.findByText(/Google is not connected yet/)).toBeTruthy();
    expect(screen.queryByText("This hotel's Google profile")).toBeNull();
  });

  it("the owner matches the hotel from Google's list", async () => {
    let matched = false;
    const { asked } = open({ on: true, view: "?view=google", answer: (c) => {
      if (c.path.endsWith("/profiles")) return { matched: null, profiles: [{ profile: "accounts/1/locations/7", title: "Hotel Test One", address: "Pune", storeCode: null }] };
      if (c.method === "PUT") { matched = true; return { ok: true }; }
      return matched ? google() : google({ matched: false, reason: "This hotel is not matched yet.", list: null });
    } });
    await screen.findByRole("option", { name: "Hotel Test One, Pune" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "accounts/1/locations/7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the profile" }));
    expect(await screen.findByText("Tara Quillen")).toBeTruthy();
    expect(asked().filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ profile: "accounts/1/locations/7" }]);
  });
});

describe("a reply", () => {
  const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET");

  it("is written by a person, asked about once, and only then sent", async () => {
    const { calls } = open({ on: true, view: "?view=google", answer: (c) => (c.method === "GET" ? google() : { ok: true }) });
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const box = screen.getByLabelText("The hotel's reply") as HTMLTextAreaElement;
    /* Nothing is written for them. */
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "Thank you, Tara." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Google" }));
    const question = screen.getByRole("dialog");
    expect(within(question).getByText("Send this reply to Google?")).toBeTruthy();
    expect(within(question).getByText(/Everybody can read it on Google/)).toBeTruthy();
    expect(writes(calls)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Send it" }));
    await waitFor(() => expect(writes(calls)).toEqual([
      { path: "/api/hotels/5EL/reviews/google/rev-1/reply", method: "PUT", body: { text: "Thank you, Tara." } }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is deleted only after the question", async () => {
    const { calls } = open({ on: true, view: "?view=google", answer: (c) => (c.method === "GET" ? google() : { ok: true }) });
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this reply from Google?")).toBeTruthy();
    expect(writes(calls)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Delete the reply" }));
    await waitFor(() => expect(writes(calls)).toMatchObject([{ path: "/api/hotels/5EL/reviews/google/rev-2/reply", method: "DELETE" }]));
  });

  it("longer than Google takes is said before it is sent, in bytes", async () => {
    expect([bytesOf("abc"), bytesOf("छ")]).toEqual([3, 3]);
    open({ on: true, view: "?view=google" });
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("The hotel's reply"), { target: { value: "छ".repeat(1366) } });
    expect(screen.getByText(/this is 4,098/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send to Google" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is not offered to a role that may not, and says who may", async () => {
    open({ on: true, view: "?view=google", answer: () => google({ mayReply: false, mayMatch: false }) });
    expect(await screen.findByText("Replying is for the owner, an administrator or the general manager.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reply|reply|Delete|profile/ })).toBeNull();
  });
});

describe("Google's rules, on this computer", () => {
  it("a reply with no connection is refused, never held to go later on its own", () => {
    for (const method of ["PUT", "DELETE"]) {
      expect(ruleFor("/api/hotels/5EL/reviews/google/rev-1/reply", method).tier, method).toBe("refuse");
    }
  });

  it("no review is written to the disk: neither key is in App.tsx's PERSISTED list", () => {
    const list = /const PERSISTED = new Set\(\[([\s\S]*?)\]\)/.exec(readFileSync("src/App.tsx", "utf8"))![1]!;
    expect(list).toContain('"arrivals"');
    expect(list).not.toMatch(/google/);
  });
});
