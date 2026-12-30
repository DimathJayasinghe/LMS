import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import EnrollPanel from "./EnrollPanel";

const { del, refresh } = vi.hoisted(() => ({ del: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/custom/PayhereScript", () => ({ PayhereScript: () => null }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { del },
}));

const show = () => render(
  <EnrollPanel courseId="c1" timezone="Asia/Colombo" monthlyFee="2500.00" active={{ id: "n1", classType: "ONLINE" }} isStudent />,
);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => vi.clearAllMocks());

describe("EnrollPanel: dropping a class", () => {
  it("asks first and says what stops and what is kept", async () => {
    show();
    await press("Drop this class");
    expect(screen.getByRole("alertdialog", { name: "Drop this class?" })).toHaveAccessibleDescription(/close straight away.*not refunded/);
    await press("Cancel");
    expect(del).not.toHaveBeenCalled();
  });

  it("drops after confirming and refreshes", async () => {
    del.mockResolvedValueOnce({});
    show();
    await press("Drop this class");
    await press("Drop class");
    expect(del).toHaveBeenCalledWith("/enrollments/n1");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("stays open with the reason when it fails", async () => {
    del.mockRejectedValueOnce(new ApiError(404, "Enrollment not found.", "ENROLLMENT_NOT_FOUND"));
    show();
    await press("Drop this class");
    await press("Drop class");
    expect(screen.getByRole("alert")).toHaveTextContent("Enrollment not found.");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("EnrollPanel: staff", () => {
  const staff = (archived?: boolean) => render(<EnrollPanel courseId="c1" timezone="Asia/Colombo" monthlyFee="2500.00" active={null} isStudent={false} archived={archived} />);

  it("says an archived class takes nobody and no money", () => {
    staff(true);
    expect(screen.getByText(/archived: students cannot see it, join it or pay for it/i)).toBeInTheDocument();
    expect(screen.queryByText(/available to students/i)).toBeNull();
  });
});
