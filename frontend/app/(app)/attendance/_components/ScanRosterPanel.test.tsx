import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ScanRosterPanel } from "./ScanRosterPanel";
import type { AttendanceRecord } from "@/lib/types";

vi.mock("@/components/custom/VoidAttendanceButton", () => ({ VoidAttendanceButton: () => <button type="button">Undo</button> }));

/** Oldest first, as the session list is answered. */
const roster = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `a${i + 1}`, source: "BARCODE", user: { name: `Student ${i + 1}`, indexNumber: i + 1 },
  lastSeenAt: `2026-12-01T03:${String(i).padStart(2, "0")}:00.000Z`,
})) as unknown as AttendanceRecord[];

const panel = (count: number) => render(<ScanRosterPanel sessionPicked ready roster={roster(count)} recent={[]} onVoided={() => {}} classId="c1" sessionId="s1" />);

describe("ScanRosterPanel check-ins", () => {
  it("shows the newest twenty, counts them all and links to the rest in a new tab", () => {
    panel(25);
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(20);
    expect(within(rows[0]!).getByText("Student 25")).toBeInTheDocument();
    expect(screen.queryByText("Student 5")).not.toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
    const all = screen.getByRole("link", { name: /View all check-ins \(25\)/ });
    expect(all).toHaveAttribute("href", "/classes/c1/attendance?session=s1");
    expect(all).toHaveAttribute("target", "_blank");
  });

  it("needs no link when every check-in is on screen", () => {
    panel(20);
    expect(screen.getAllByRole("listitem")).toHaveLength(20);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
