import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import App from "@/App";
import { HOTEL, go, startSignedIn, signedIn, AGRA_HOTEL } from "@/test/app";

/* ══════════════════════════════════════════════════════════════════
   BARCODES IN THE STORE (305, the owner, 6 December)

   A USB scanner types the code and Enter. On Receive, Issue and the count a
   scan picks the item and puts the cursor on its quantity; a code no item
   has asks "Which item is this?" and links it (the Inventory Manager, hotel
   manager or GM) before carrying on. The reads are fixed; the writes spies.
   ══════════════════════════════════════════════════════════════════ */

const control = vi.hoisted(() => ({
  recorded: [] as unknown[],
  linked: [] as unknown[][],
  removed: [] as unknown[][],
}));

vi.mock("@/modules/stores/data/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/stores/data/stores")>();
  const item = (id: string, name: string, over: Record<string, unknown>) => ({
    id, name, unit: "piece", category: "Housekeeping", onHand: 0,
    levels: {}, lowIn: [], low: false, unitCost: null, value: null, byStore: {},
    cylinder: false, empties: 0, emptiesByStore: {}, cylindersOnDeposit: null,
    depositPerCylinder: null, depositHeld: null, inUse: null,
    lastMovement: null, movements: 0, isActive: true, barcodes: [],
    crockery: false, heldIn: [], today: {}, lastCounted: {}, onOrder: {}, expiry: [], ...over,
  });
  return {
    ...actual,
    getStore: async () => ({
      stores: [{ id: "main", name: "Main store", isActive: true, isMain: true }],
      outlets: [], businessDate: "2026-12-07", people: [], inUse: [],
      expiry: { warnDays: 7, today: "2026-12-07", mayChange: false },
      items: [
        item("towels", "Bath towel", {
          onHand: 50, byStore: { main: 50 }, movements: 1, lastMovement: "2026-12-07",
          barcodes: [{ code: "8901234567890", addedBy: "Asha", addedAt: "2026-12-06T10:00:00Z" }] }),
        item("soap", "Soap", { onHand: 20, byStore: { main: 20 }, movements: 1, lastMovement: "2026-12-07" }),
      ],
    }),
    recordStockMovement: async (_hotel: string, input: unknown) => {
      control.recorded.push(input);
      return { ok: true, id: "98", onHand: 55, onHandHere: 55, emptiesHere: null,
               store: "Main store", unit: "piece", name: "Bath towel" };
    },
    addBarcode: async (...args: unknown[]) => { control.linked.push(args); return { ok: true }; },
    removeBarcode: async (...args: unknown[]) => { control.removed.push(args); return { ok: true }; },
  };
});

const as = (role: string) => signedIn({
  scope: {
    staffId: "33333333-3333-3333-3333-333333333333",
    email: "store-test@fidato.in", fullName: "Store Test", isGroupAdmin: false,
    hotels: [{ hotelId: AGRA_HOTEL, role }],
  },
});

const scan = (field: HTMLElement, code: string) => {
  fireEvent.change(field, { target: { value: code } });
  fireEvent.keyDown(field, { key: "Enter" });
};

beforeEach(() => {
  startSignedIn();
  go(`/h/${HOTEL}/stores`);
  control.recorded.splice(0);
  control.linked.splice(0);
  control.removed.splice(0);
});

describe("barcodes in the store (305)", () => {
  it("the card shows its barcode", async () => {
    as("stores");
    render(<App />);
    expect(await screen.findByText(/barcode 8901234567890/)).toBeTruthy();
  });

  it("Scan to receive: the scan picks the item, the cursor is on how many, and the next scan waits", async () => {
    as("stores");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Scan to receive/ }));
    const first = await screen.findByRole("dialog", { name: "Receive - scan the item" });
    scan(within(first).getByLabelText("Barcode"), "8901234567890");

    const receive = await screen.findByRole("dialog", { name: "Receive - Bath towel" });
    const howMany = within(receive).getByLabelText(/How many piece/);
    await waitFor(() => expect(document.activeElement).toBe(howMany));
    fireEvent.change(howMany, { target: { value: "5" } });
    fireEvent.click(within(receive).getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(control.recorded).toHaveLength(1));
    expect(control.recorded[0]).toMatchObject({ itemId: "towels", kind: "receipt", quantity: 5 });
    expect(await screen.findByRole("dialog", { name: "Receive - scan the item" })).toBeTruthy();
  });

  it("Scan to issue: the scan picks the item and the cursor is on how many", async () => {
    as("stores");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Scan to issue/ }));
    scan(within(await screen.findByRole("dialog")).getByLabelText("Barcode"), "8901234567890");
    const issue = await screen.findByRole("dialog", { name: "Issue - Bath towel" });
    await waitFor(() => expect(document.activeElement).toBe(within(issue).getByLabelText(/How many piece/)));
  });

  it("an unknown code asks which item it is, links it, and carries on", async () => {
    as("stores");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Scan to receive/ }));
    scan(within(await screen.findByRole("dialog")).getByLabelText("Barcode"), "ABC123");
    const ask = await screen.findByRole("dialog");
    expect(within(ask).getByText("No item has the barcode ABC123.")).toBeTruthy();
    const link = within(ask).getByRole("button", { name: "Link it and carry on" }) as HTMLButtonElement;
    expect(link.disabled).toBe(true);
    fireEvent.click(within(ask).getByRole("button", { name: /Which item is this/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Soap/ }));
    fireEvent.click(link);

    await waitFor(() => expect(control.linked).toEqual([[HOTEL, "soap", "ABC123"]]));
    const receive = await screen.findByRole("dialog", { name: "Receive - Soap" });
    await waitFor(() => expect(document.activeElement).toBe(within(receive).getByLabelText(/How many piece/)));
  });

  it("the kitchen manager carries on with an unknown code, and it is not linked", async () => {
    as("kitchen_manager");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Scan to issue/ }));
    scan(within(await screen.findByRole("dialog")).getByLabelText("Barcode"), "ABC123");
    const ask = await screen.findByRole("dialog");
    expect(within(ask).getByText(/so this one is not kept/)).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: /Which item is this/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Soap/ }));
    fireEvent.click(within(ask).getByRole("button", { name: "Carry on" }));
    expect(await screen.findByRole("dialog", { name: "Issue - Soap" })).toBeTruthy();
    expect(control.linked).toEqual([]);
  });

  it("the count: a scan puts the cursor on that item's count, and Enter there goes back to the scan", async () => {
    as("stores");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Count a store/ }));
    const field = await screen.findByLabelText("Scan");
    scan(field, "8901234567890");
    const towels = screen.getByLabelText("Counted, Bath towel, in piece");
    expect(document.activeElement).toBe(towels);
    fireEvent.keyDown(towels, { key: "Enter" });
    expect(document.activeElement).toBe(field);
  });

  it("the item's barcodes: who added each and when, take one off, scan one on", async () => {
    as("stores");
    render(<App />);
    await screen.findByText("Bath towel");
    const trigger = within(screen.getByText("Bath towel").closest("li") as HTMLElement)
      .getByRole("button", { name: /More/ });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Barcodes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Barcodes - Bath towel" });
    expect(within(dialog).getByText(/Added by Asha on/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Take off" }));
    await waitFor(() => expect(control.removed).toEqual([[HOTEL, "towels", "8901234567890"]]));
    scan(within(dialog).getByLabelText("Add a barcode"), "5000112637922");
    await waitFor(() => expect(control.linked).toEqual([[HOTEL, "towels", "5000112637922"]]));
  });

  it("the kitchen manager sees no Barcodes to change", async () => {
    as("kitchen_manager");
    render(<App />);
    await screen.findByText("Bath towel");
    const trigger = within(screen.getByText("Bath towel").closest("li") as HTMLElement)
      .getByRole("button", { name: /More/ });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(within(await screen.findByRole("menu")).queryByRole("menuitem", { name: /Barcodes/ })).toBeNull();
  });
});
