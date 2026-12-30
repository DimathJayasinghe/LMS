import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { PublishResultsButton } from "./PublishResultsButton";

const { post, refresh } = vi.hoisted(() => ({ post: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { post },
}));

const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => vi.clearAllMocks());

describe("PublishResultsButton", () => {
  it("asks first, then publishes and refreshes", async () => {
    post.mockResolvedValueOnce({ data: {} });
    render(<PublishResultsButton examId="e1" />);
    await press("Publish results");
    expect(screen.getByRole("alertdialog", { name: "Publish results to students?" })).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await press("Publish results");

    expect(post).toHaveBeenCalledWith("/submissions/exam/e1/publish", undefined, { headers: { "Idempotency-Key": expect.any(String) } });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("stays open with the server's reason when publishing fails", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "No papers have marks yet.", "NOTHING_TO_PUBLISH"));
    render(<PublishResultsButton examId="e1" />);
    await press("Publish results");
    await press("Publish results");

    expect(screen.getByRole("alert")).toHaveTextContent("No papers have marks yet.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says why when publishing is not available", () => {
    render(<PublishResultsButton examId="e1" disabled disabledHint="Mark every paper first" />);
    expect(screen.getByText("Mark every paper first")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
