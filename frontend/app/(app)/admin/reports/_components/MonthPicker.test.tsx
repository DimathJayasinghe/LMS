import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MonthPicker } from "./MonthPicker";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

describe("MonthPicker", () => {
  const type = (value: string) => fireEvent.change(screen.getByLabelText("Report month"), { target: { value } });

  it("loads a whole month only, and the current month without a query", () => {
    render(<MonthPicker month="2026-11" current="2026-12" />);
    type("0002-10");
    expect(push).not.toHaveBeenCalled();
    type("2026-10");
    type("2026-12");
    expect(push.mock.calls).toEqual([["/admin/reports?month=2026-10"], ["/admin/reports"]]);
  });
});
