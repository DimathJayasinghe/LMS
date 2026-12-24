import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DateFilter } from "./DateFilter";

const field = () => screen.getByLabelText("When");
const type = (value: string) => fireEvent.change(field(), { target: { value } });

describe("DateFilter", () => {
  it("waits for a whole year, so typing one digit does not reload the list and wipe the field", () => {
    const onApply = vi.fn();
    render(<DateFilter type="date" value="" onApply={onApply} label="When" />);
    for (const partial of ["0002-12-24", "0020-12-24", "0202-12-24"]) {
      type(partial);
      expect(field()).toHaveValue(partial);
    }
    expect(onApply).not.toHaveBeenCalled();
    type("2026-12-24");
    expect(onApply).toHaveBeenCalledExactlyOnceWith("2026-12-24");
  });

  it("applies a whole month and a cleared field", () => {
    const onApply = vi.fn();
    render(<DateFilter type="month" value="2026-12" onApply={onApply} label="When" />);
    type("2026-06");
    type("");
    expect(onApply.mock.calls).toEqual([["2026-06"], [""]]);
  });

  it("follows the address when it changes elsewhere", () => {
    const { rerender } = render(<DateFilter type="date" value="2026-12-24" onApply={vi.fn()} label="When" />);
    rerender(<DateFilter type="date" value="" onApply={vi.fn()} label="When" />);
    expect(field()).toHaveValue("");
  });
});
