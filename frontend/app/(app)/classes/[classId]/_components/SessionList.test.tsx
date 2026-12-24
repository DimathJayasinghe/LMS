import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SessionList } from "./SessionList";
import type { ClassSession } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const session = (over: Partial<ClassSession> = {}) =>
  ({ id: "s1", title: "Waves", date: "2026-12-12T10:30:00.000Z", durationMinutes: 90, classType: null, liveScheduled: true, deletedAt: null, ...over }) as ClassSession;

describe("SessionList", () => {
  it("shows when a class is in Sri Lanka time and lets a student join", () => {
    render(<SessionList classId="c1" sessions={[session()]} isStaff={false} />);
    expect(screen.getByRole("listitem")).toHaveTextContent(/Sat,.*12.*4:00.PM · 90 min/);
    expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/classes/c1/live/s1");
  });

  it("marks a removed session and offers nothing on it", () => {
    render(<SessionList classId="c1" sessions={[session({ deletedAt: "2026-12-01T00:00:00.000Z" })]} isStaff />);
    expect(screen.getByText("Removed")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
