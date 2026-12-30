// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusPageHeading } from "./focus";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("focusPageHeading", () => {
  it("focuses the page heading without scrolling to it", () => {
    document.body.innerHTML = "<main><h1>Users</h1></main>";
    const heading = document.querySelector("h1")!;
    const focus = vi.spyOn(heading, "focus");

    focusPageHeading();
    expect(document.activeElement).toBe(heading);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(heading.getAttribute("tabindex")).toBe("-1");
  });

  it("falls back to the page area, and does nothing without one", () => {
    document.body.innerHTML = "<main><p>No heading</p></main>";
    focusPageHeading();
    expect(document.activeElement).toBe(document.querySelector("main"));

    document.body.innerHTML = "<p>Bare</p>";
    expect(() => focusPageHeading()).not.toThrow();
  });
});
