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
