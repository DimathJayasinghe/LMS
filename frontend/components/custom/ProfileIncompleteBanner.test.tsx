import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProfileIncompleteBanner } from "./ProfileIncompleteBanner";
import type { User } from "@/lib/types";

const student = { id: "u1", name: "Nimal", role: "STUDENT", setupCompleted: false } as User;

describe("ProfileIncompleteBanner", () => {
  it("tells an incomplete student what is blocked and links to the page that fixes it", () => {
    render(<ProfileIncompleteBanner user={student} />);
    expect(screen.getByRole("status")).toHaveTextContent(/profile is incomplete/i);
    expect(screen.getByRole("link", { name: "Complete your profile" })).toHaveAttribute("href", "/auth/account-setup");
  });

  it("says payment is still open, so nobody thinks the whole site is closed to them", () => {
    render(<ProfileIncompleteBanner user={student} />);
    expect(screen.getByRole("status")).toHaveTextContent(/payments/i);
  });

  it.each([
    ["a student whose profile is complete", { ...student, setupCompleted: true }],
    ["a teacher, for whom the flag is not a gate", { ...student, role: "TEACHER" }],
    ["a front desk user", { ...student, role: "ADMIN" }],
  ])("shows nothing for %s", (_label, user) => {
    const { container } = render(<ProfileIncompleteBanner user={user as User} />);
    expect(container).toBeEmptyDOMElement();
  });
});
