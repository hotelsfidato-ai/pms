import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Combobox } from "./Combobox";

/* VIS-16 (D27-400): the search field drives the list as the command
   palette does - Down, Up, Enter - so a clerk never leaves the keyboard. */
describe("the searchable picker, by keyboard", () => {
  it("moves with Down and Up and chooses with Enter", () => {
    const chose = vi.fn();
    render(<Combobox value="" onChange={chose} searchPlaceholder="Search companies"
      options={[
        { value: "a", label: "Acme Travels" },
        { value: "b", label: "Blue Dart" },
        { value: "c", label: "City Bank" },
      ]} />);
    fireEvent.click(screen.getByRole("button"));
    const search = screen.getByRole("combobox", { name: "Search companies" });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "ArrowUp" });
    const active = search.getAttribute("aria-activedescendant")!;
    expect(document.getElementById(active)?.textContent).toBe("Blue Dart");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(chose).toHaveBeenCalledWith("b");
  });

  it("starts at the top of what was typed, and Enter on nothing chooses nothing", () => {
    const chose = vi.fn();
    render(<Combobox value="" onChange={chose} searchPlaceholder="Search companies"
      options={[{ value: "a", label: "Acme Travels" }, { value: "c", label: "City Bank" }]} />);
    fireEvent.click(screen.getByRole("button"));
    const search = screen.getByRole("combobox", { name: "Search companies" });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.change(search, { target: { value: "city" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(chose).toHaveBeenCalledWith("c");
    chose.mockClear();
    fireEvent.click(screen.getByRole("button"));
    const again = screen.getByRole("combobox", { name: "Search companies" });
    fireEvent.change(again, { target: { value: "zzz" } });
    fireEvent.keyDown(again, { key: "Enter" });
    expect(chose).not.toHaveBeenCalled();
  });
});
