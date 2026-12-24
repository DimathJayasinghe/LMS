import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UrlSearchBox } from "./UrlSearchBox";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => { push.mockReset(); });

const box = (value = "") => <UrlSearchBox value={value} path="/exams" keep={{ status: "ended", course: "" }} label="Search exams" placeholder="Search" />;
const input = () => screen.getByRole("searchbox", { name: "Search exams" });

describe("UrlSearchBox", () => {
  it("applies the trimmed term on Enter and keeps the other filters", async () => {
    render(box());
    await userEvent.type(input(), "  chem {Enter}");
    expect(push).toHaveBeenCalledWith("/exams?status=ended&search=chem", { scroll: false });
  });

  it("clears an applied search and keeps the other filters", async () => {
    render(box("chem"));
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input()).toHaveValue("");
    expect(push).toHaveBeenCalledWith("/exams?status=ended", { scroll: false });
  });

  it("leaves focus in the box after clearing, ready for the next search", async () => {
    render(box("chem"));
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input()).toHaveFocus();
  });

  it("still offers to clear a search in effect after its text is deleted by hand", async () => {
    render(box("chem"));
    await userEvent.clear(input());
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(push).toHaveBeenCalledWith("/exams?status=ended", { scroll: false });
  });

  it("only empties the box when nothing was applied yet", async () => {
    render(box());
    await userEvent.type(input(), "ch");
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input()).toHaveValue("");
    expect(push).not.toHaveBeenCalled();
  });

  it("offers no clear button for an empty box", () => {
    render(box());
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("follows the address when the search changes from outside", () => {
    const { rerender } = render(box("chem"));
    rerender(box(""));
    expect(input()).toHaveValue("");
  });
});
