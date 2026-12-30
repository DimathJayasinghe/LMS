import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import LivePage from "./page";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "c" }) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn(), unstable_rethrow: vi.fn() }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({ guard401: <T,>(p: Promise<T>) => p, requireUser: vi.fn() }));
vi.mock("./_components/LiveClassRoom", () => ({ LiveClassRoom: () => <div>room</div> }));

const show = async (cancelledAt: string | null) => {
  get.mockResolvedValue({ data: { id: "s1", title: "Waves", classType: "ONLINE", liveScheduled: true, cancelledAt } });
  render(await LivePage({ params: Promise.resolve({ classId: "c1", sessionId: "s1" }) }));
};

describe("live class page", () => {
  it("opens the room for a class that is on", async () => {
    await show(null);
    expect(screen.getByText("room")).toBeInTheDocument();
  });

  it("says a cancelled class is cancelled instead of opening the room", async () => {
    await show("2026-12-01T00:00:00.000Z");
    expect(screen.queryByText("room")).not.toBeInTheDocument();
    expect(screen.getByText("This class was cancelled.")).toBeInTheDocument();
  });
});
