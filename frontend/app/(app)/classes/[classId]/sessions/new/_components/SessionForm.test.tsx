import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SessionForm } from "./SessionForm";

const { push, post } = vi.hoisted(() => ({ push: vi.fn(), post: vi.fn(() => Promise.resolve({ status: "success" })) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { post } }));

describe("SessionForm", () => {
  it("lands on the class's sessions, where the new one is listed", async () => {
    render(<SessionForm classId="c1" />);
    await userEvent.type(screen.getByLabelText("Title"), "Waves");
    fireEvent.change(screen.getByLabelText("Date & time"), { target: { value: "2026-12-30T16:00" } });
    await userEvent.click(screen.getByRole("button", { name: /session/i }));
    expect(push).toHaveBeenCalledWith("/classes/c1/sessions");
  });
});
