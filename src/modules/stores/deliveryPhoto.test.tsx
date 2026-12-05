import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DeliveryPhoto } from "@/modules/stores";

/* THE SUPPLIER'S BILL ON A DELIVERY (the owner, 5 December): the row's
   button opens the photo; a delivery without one offers to add it to whoever
   may receive, and says "No photo" to everybody else. */

const calls = vi.hoisted(() => ({ attached: [] as string[] }));
vi.mock("@/modules/stores/data/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/stores/data/stores")>()),
  attachDeliveryPhoto: async (_h: string, id: string) => { calls.attached.push(id); return { ok: true }; },
  deliveryPhoto: async () => ({ ok: true, url: "blob:bill" }),
}));

const photo = (has: boolean, mayAttach: boolean, onAttached = () => {}) => render(
  <DeliveryPhoto code="5EL" deliveryId="d1" has={has} mayAttach={mayAttach}
                 title="Bill for 5 kg of rice" onAttached={onAttached} />);

describe("the bill's photo on a delivery", () => {
  it("opens the photo when there is one", async () => {
    photo(true, false);
    fireEvent.click(screen.getByRole("button", { name: "Photo of the bill" }));
    expect((await screen.findByRole("img", { name: "Bill for 5 kg of rice" })).getAttribute("src")).toBe("blob:bill");
  });

  it("lets a receiver add one to a delivery that has none", async () => {
    const onAttached = vi.fn();
    photo(false, true, onAttached);
    expect(screen.getByRole("button", { name: "Add the bill's photo" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Photo of the bill"),
      { target: { files: [new File(["x"], "bill.png", { type: "image/png" })] } });
    await waitFor(() => expect(onAttached).toHaveBeenCalled());
    expect(calls.attached).toEqual(["d1"]);
  });

  it("says No photo to somebody who may only look", () => {
    photo(false, false);
    expect(screen.getByText("No photo")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
