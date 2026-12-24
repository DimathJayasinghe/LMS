import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SessionsPreview } from "./SessionsPreview";
import type { ClassSession } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const day = 86_400_000;
const session = (n: number) =>
  ({ id: `s${n}`, title: `Lesson ${n}`, date: new Date(Date.now() + n * day).toISOString(), durationMinutes: 60, classType: "PHYSICAL", liveScheduled: false, deletedAt: null }) as ClassSession;
const listed = (data: ClassSession[], over = {}) => ({ data, count: data.length, gated: false, failed: false, ...over });

describe("SessionsPreview", () => {
  it("shows the next five and links to all of them", () => {
    render(<SessionsPreview classId="c1" isStaff={false} sessions={listed([-2, -1, 7, 1, 2, 3, 4, 5, 6].map(session))} />);
    expect(screen.getByRole("heading", { name: "Upcoming sessions" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent?.match(/Lesson -?\d/)?.[0])).toEqual(["Lesson 1", "Lesson 2", "Lesson 3", "Lesson 4", "Lesson 5"]);
    expect(screen.getByRole("link", { name: "View all sessions (9)" })).toHaveAttribute("href", "/classes/c1/sessions");
  });

  it("falls back to the latest finished classes and has no link when all are shown", () => {
    render(<SessionsPreview classId="c1" isStaff={false} sessions={listed([-9, -3].map(session))} />);
    expect(screen.getByRole("heading", { name: "Recent sessions" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Lesson -3");
    expect(screen.queryByRole("link", { name: /View all/ })).not.toBeInTheDocument();
  });

  it("says a failure is a failure, not an empty timetable", () => {
    render(<SessionsPreview classId="c1" isStaff={false} sessions={listed([], { failed: true })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    expect(screen.queryByText("No sessions have been scheduled yet.")).not.toBeInTheDocument();
  });
});
