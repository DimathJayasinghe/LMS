import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Pager } from "./Pager";

const href = (page: number) => `/list?page=${page}`;

describe("Pager", () => {
  it("says where the reader is and sends both neighbours to the top of the list", () => {
    render(<Pager label="User pages" page={2} pages={3} count="45 users" href={href} anchor="user-list" />);
    expect(screen.getByRole("navigation", { name: "User pages" })).toHaveTextContent("45 users · page 2 of 3");
    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute("href", "/list?page=1#user-list");
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/list?page=3#user-list");
  });

  it("offers no way past either end", () => {
    const { rerender } = render(<Pager label="Pages" page={1} pages={2} href={href} />);
    expect(screen.queryByRole("link", { name: "Previous" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/list?page=2");
    rerender(<Pager label="Pages" page={2} pages={2} href={href} />);
    expect(screen.queryByRole("link", { name: "Next" })).not.toBeInTheDocument();
  });

  it("still counts a single page", () => {
    render(<Pager label="Pages" page={1} pages={1} count="1 user" href={href} />);
    expect(screen.getByRole("navigation")).toHaveTextContent("1 user · page 1 of 1");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
