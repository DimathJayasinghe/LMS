import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import BulkUploadPage from "./page";

const { get, redirect } = vi.hoisted(() => ({ get: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirected to ${to}`); }) }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "cookie" }) }));
vi.mock("next/navigation", () => ({ redirect, unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get } }));

const as = (role: string) => get.mockResolvedValue({ data: { id: "u1", role } });

describe("bulk upload page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("gives the owner the upload tool and a way back", async () => {
    as("SUPER_ADMIN");
    render(await BulkUploadPage());
    expect(screen.getByRole("heading", { level: 1, name: "Bulk upload" })).toBeInTheDocument();
    expect(screen.getByLabelText("Bulk payment file")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All payments" })).toHaveAttribute("href", "/payments");
  });

  it.each(["ADMIN", "TEACHER", "STUDENT", "MARKER"])("sends a %s back to payments", async (role) => {
    as(role);
    await expect(BulkUploadPage()).rejects.toThrow("redirected to /payments");
  });
});
