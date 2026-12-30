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

describe("SessionList: cancelling", () => {
  const soon = () => new Date(Date.now() + 3_600_000).toISOString();
  const over = "2026-01-05T10:30:00.000Z";
  const cancel = () => screen.queryByRole("button", { name: /^Cancel Waves/ });
  const cancelled = { cancelledAt: "2026-12-01T00:00:00.000Z", cancelReason: "Teacher is ill" };

  it("marks a cancelled class, gives staff the reason and takes the live class away", () => {
    render(<SessionList classId="c1" sessions={[session({ ...cancelled, date: soon() })]} isStaff={false} cancelAs="staff" />);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Teacher is ill");
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Restore Waves/ })).toBeInTheDocument();
  });

  it("offers a student nothing to cancel or restore", () => {
    render(<SessionList classId="c1" sessions={[session({ cancelledAt: cancelled.cancelledAt, cancelReason: null, date: soon() })]} isStaff={false} />);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lets staff cancel until the class has ended, and the owner also afterwards", () => {
    const { unmount } = render(<SessionList classId="c1" sessions={[session({ date: soon() })]} isStaff={false} cancelAs="staff" />);
    expect(cancel()).toBeInTheDocument();
    unmount();
    const ended = render(<SessionList classId="c1" sessions={[session({ date: over })]} isStaff={false} cancelAs="staff" />);
    expect(cancel()).not.toBeInTheDocument();
    ended.unmount();
    render(<SessionList classId="c1" sessions={[session({ date: over })]} isStaff cancelAs="owner" />);
    expect(cancel()).toBeInTheDocument();
  });
});
