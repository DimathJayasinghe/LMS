import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SubmissionList } from "./SubmissionList";
import type { ExamSubmission } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { patch: vi.fn() } }));

const sub = (id: string, name: string, indexNumber: number, marks: number | null, status = "COMPLETED") =>
  ({ id, status, marks, feedback: null, answerPdfUrl: null, answers: null, writtenAnswers: null, user: { id: `u${id}`, name, indexNumber } }) as ExamSubmission;

const kasun = sub("1", "Kasun", 6, null);
const submissions = [kasun, sub("2", "Nimali", 7, 70), sub("3", "Amaya", 8, null, "UPLOADING")];

const list = (rows = submissions) => (
  <SubmissionList submissions={rows} examType="WRITTEN" totalMarks={100} mcqPayload={null} published={false} viewerRole="TEACHER" />
);
const shown = () => ["Kasun", "Nimali", "Amaya"].filter((name) => screen.getByText(name).closest("li")!.hidden === false);
const box = () => screen.getByRole("searchbox", { name: "Search students" });
const chip = (name: string) => screen.getByRole("button", { name });

describe("SubmissionList", () => {
  it("narrows the rows by name or index number as you type", async () => {
    render(list());
    await userEvent.type(box(), "nim");
    expect(shown()).toEqual(["Nimali"]);
    await userEvent.clear(box());
    await userEvent.type(box(), "#8");
    expect(shown()).toEqual(["Amaya"]);
  });

  it("counts each group, and leaves an upload in progress out of 'To grade'", async () => {
    render(list());
    expect(chip("All (3)")).toHaveAttribute("aria-pressed", "true");
    expect(chip("Graded (1)")).toBeInTheDocument();
    await userEvent.click(chip("To grade (1)"));
    expect(shown()).toEqual(["Kasun"]);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 3");
  });

  it("keeps marks typed but not saved while a row is filtered out", async () => {
    render(list());
    await userEvent.click(screen.getByText("Kasun"));
    await userEvent.type(screen.getByLabelText("Marks"), "55");
    await userEvent.type(box(), "nim");
    await userEvent.clear(box());
    expect(screen.getByLabelText("Marks")).toHaveValue(55);
  });

  it("keeps a row in 'To grade' after it is graded, until the filter is chosen again", async () => {
    const { rerender } = render(list());
    await userEvent.click(chip("To grade (1)"));
    rerender(list([{ ...kasun, marks: 55 }, ...submissions.slice(1)]));
    expect(shown()).toEqual(["Kasun"]);
    await userEvent.click(chip("All (3)"));
    await userEvent.click(chip("To grade (0)"));
    expect(shown()).toEqual([]);
  });

  it("says nothing matched and brings everyone back", async () => {
    render(list());
    await userEvent.click(chip("Graded (1)"));
    await userEvent.type(box(), "kasun");
    expect(screen.getByText("No students match.")).toBeInTheDocument();
    await userEvent.click(chip("Show all"));
    expect(shown()).toEqual(["Kasun", "Nimali", "Amaya"]);
    expect(box()).toHaveValue("");
    expect(box()).toHaveFocus();
  });
});
