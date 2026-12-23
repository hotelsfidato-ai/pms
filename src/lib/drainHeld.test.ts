import { it, expect, vi } from "vitest";

/* THE OUTBOX WHILE A TEMPORARY PASSWORD STANDS (audit 18 Dec). Held work is
   sent the moment somebody signs in; the server then refuses everything until
   they choose their own password. That refusal is about the person, not the
   change, so the change waits - it was marked refused, and a person had to
   enter it again. Any other refusal is still kept as one. */
const box = vi.hoisted(() => ({ entries: [] as { id: string; status: string }[], update: vi.fn(), remove: vi.fn() }));
vi.mock("./outbox", () => ({
  list: async () => box.entries, update: box.update, remove: box.remove,
  enqueue: vi.fn(), subscribe: vi.fn(), NO_STORE: "",
}));
import { drain } from "./offline";

const refusal = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 403 });

it("keeps held work waiting when the person must first choose a password, and stops there", async () => {
  box.entries = [{ id: "a", status: "waiting" }, { id: "b", status: "waiting" }];
  const send = vi.fn(refusal({ error: "Choose your own to go on.", passwordDue: true }));
  expect(await drain(send, "")).toEqual({ sent: 0, rejected: 0, heldForOthers: 0, stopped: true });
  expect(send).toHaveBeenCalledOnce();
  expect(box.update).not.toHaveBeenCalled();

  expect(await drain(refusal({ error: "Not yours." }), "")).toMatchObject({ rejected: 2, stopped: false });
  expect(box.update).toHaveBeenCalledWith(expect.objectContaining({ id: "a", status: "rejected", error: "Not yours." }));
});

/* A sign-in that has ended - a password set on another computer, a reset - is
   about the person too (ADM-26). */
it("keeps held work waiting when the sign-in has ended", async () => {
  box.entries = [{ id: "a", status: "waiting" }];
  box.update.mockClear();
  const ended = async () => new Response(JSON.stringify({ error: "Token rejected." }), { status: 401 });
  expect(await drain(ended, "")).toMatchObject({ rejected: 0, stopped: true });
  expect(box.update).not.toHaveBeenCalled();
});
