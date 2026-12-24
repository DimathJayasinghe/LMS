import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BackLink } from "./BackLink";

describe("BackLink", () => {
  it("names where it goes", () => {
    render(<BackLink href="/classes">All classes</BackLink>);
    expect(screen.getByRole("link", { name: "All classes" })).toHaveAttribute("href", "/classes");
  });
});
