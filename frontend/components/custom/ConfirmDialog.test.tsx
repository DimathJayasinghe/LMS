import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { dismissNotice } from "@/lib/notices";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "./ConfirmDialog";
import { Notices } from "./Notices";

function Screen({ onConfirm, onDone, removes = false }: { onConfirm: () => Promise<unknown>; onDone?: () => void; removes?: boolean }) {
  const [gone, setGone] = useState(false);
  return (
    <main>
      <h1>Modules</h1>
      {!gone && (
        <ConfirmDialog
          trigger={<Button>Remove module</Button>}
          title="Remove module Algebra?"
          description="Its 2 files are deleted and cannot be brought back."
          confirmLabel="Remove module"
          success="Module removed."
          fallbackError="Could not remove the module."
          onConfirm={onConfirm}
          onDone={() => {
            onDone?.();
            if (removes) setGone(true);
          }}
        />
      )}
      <Notices />
    </main>
  );
}

const trigger = () => screen.getByRole("button", { name: "Remove module" });
const dialog = () => screen.queryByRole("alertdialog", { name: "Remove module Algebra?" });
const confirm = () => screen.getByRole("button", { name: "Remove module" });
const heading = () => screen.getByRole("heading", { name: "Modules" });
// The page behind an open dialog is hidden from assistive technology, so look there too.
const message = () => screen.getByRole("status", { hidden: true });

afterEach(() => act(() => dismissNotice()));

describe("ConfirmDialog", () => {
  it("says what will happen, with Cancel focused first", async () => {
    render(<Screen onConfirm={vi.fn()} />);
    await userEvent.click(trigger());

    expect(dialog()).toHaveAccessibleDescription("Its 2 files are deleted and cannot be brought back.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("sends nothing on Cancel and returns focus to the button that opened it", async () => {
    const onConfirm = vi.fn();
    render(<Screen onConfirm={onConfirm} />);
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(dialog()).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it("closes, says it worked and focuses the page heading", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onDone = vi.fn();
    render(<Screen onConfirm={onConfirm} onDone={onDone} />);
    await userEvent.click(trigger());
    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onDone).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(message()).toHaveTextContent("Module removed.");
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it("still focuses the heading when success removes the button and the dialog", async () => {
    render(<Screen onConfirm={vi.fn().mockResolvedValue(undefined)} removes />);
    await userEvent.click(trigger());
    await userEvent.click(confirm());

    expect(screen.queryByRole("button", { name: "Remove module" })).toBeNull();
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it.each([
    ["the server's reason", new ApiError(409, "This module changed. Refresh.", "CHANGED"), "This module changed. Refresh."],
    ["the fallback for anything else", new Error("boom"), "Could not remove the module."],
  ])("stays open with %s when it fails, and announces no success", async (_case, failure, text) => {
    const onDone = vi.fn();
    render(<Screen onConfirm={vi.fn().mockRejectedValue(failure)} onDone={onDone} />);
    await userEvent.click(trigger());
    await userEvent.click(confirm());

    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(dialog()).toBeInTheDocument();
    expect(message()).toBeEmptyDOMElement();
    expect(onDone).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(trigger());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("cannot be closed or sent twice while saving", async () => {
    let finish = () => {};
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<Screen onConfirm={onConfirm} />);
    await userEvent.click(trigger());
    await userEvent.click(confirm());

    expect(confirm()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(confirm());
    expect(dialog()).toBeInTheDocument();
    expect(onConfirm).toHaveBeenCalledOnce();

    await act(async () => finish());
    expect(dialog()).toBeNull();
  });
});
