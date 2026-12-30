import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { dismissNotice, notify } from "@/lib/notices";
import { Notices } from "./Notices";

const say = (message: string) => act(() => notify(message));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => dismissNotice());
  vi.useRealTimers();
});

describe("Notices", () => {
  it("has a live region before there is anything to say", () => {
    render(<Notices />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows the latest message and removes it after six seconds", () => {
    render(<Notices />);
    say("Module removed.");
    say("Material removed.");

    expect(screen.getByRole("status")).toHaveTextContent("Material removed.");
    expect(screen.queryByText("Module removed.")).toBeNull();
    wait(5999);
    expect(screen.getByText("Material removed.")).toBeInTheDocument();
    wait(1);
    expect(screen.queryByText("Material removed.")).toBeNull();
  });

  it("stays while the pointer or the keyboard is on it", () => {
    render(<Notices />);
    say("Day reconciled.");
    fireEvent.mouseEnter(screen.getByText("Day reconciled.").parentElement!);
    wait(20_000);
    expect(screen.getByText("Day reconciled.")).toBeInTheDocument();

    fireEvent.mouseLeave(screen.getByText("Day reconciled.").parentElement!);
    fireEvent.focus(screen.getByRole("button", { name: "Dismiss message" }));
    wait(20_000);
    expect(screen.getByText("Day reconciled.")).toBeInTheDocument();
  });

  it("hands focus to the page heading when dismissed from the keyboard", () => {
    render(<main><h1>Users</h1><Notices /></main>);
    say("Deactivated.");
    const dismiss = screen.getByRole("button", { name: "Dismiss message" });
    act(() => dismiss.focus());
    fireEvent.click(dismiss);
    expect(screen.getByRole("heading", { name: "Users" })).toHaveFocus();
  });

  it("leaves focus where it was when dismissed without having it", () => {
    render(<main><h1>Users</h1><button type="button">Elsewhere</button><Notices /></main>);
    say("Deactivated.");
    act(() => screen.getByRole("button", { name: "Elsewhere" }).focus());
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
  });

  it("can be dismissed, and a later message still times out after that", () => {
    render(<Notices />);
    say("First.");
    fireEvent.mouseEnter(screen.getByText("First.").parentElement!);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    expect(screen.queryByText("First.")).toBeNull();

    say("Second.");
    wait(6000);
    expect(screen.queryByText("Second.")).toBeNull();
  });
});
