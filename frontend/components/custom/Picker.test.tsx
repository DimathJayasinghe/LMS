import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Picker } from "./Picker";

const teachers = ["Amara", "Bandu", "Chathu", "Dilan", "Eranga", "Fathima", "Gayan", "Hiruni", "Isuru"].map(
  (name, i) => ({ value: `t${i}`, label: name }),
);
const box = () => screen.getByRole("combobox", { name: "Teacher" });
const option = (name: string) => screen.getByRole("option", { name });
const search = () => screen.queryByRole("combobox", { name: "Search Teacher" });
const open = () => userEvent.click(box());

const picker = (props: Partial<React.ComponentProps<typeof Picker>> = {}) => (
  <Picker label="Teacher" placeholder="Choose a teacher" options={teachers} {...props} />
);

describe("Picker", () => {
  it("shows the chosen name, or the placeholder", () => {
    const { rerender } = render(picker());
    expect(box()).toHaveTextContent("Choose a teacher");
    rerender(picker({ value: "t2" }));
    expect(box()).toHaveTextContent("Chathu");
  });

  it("filters as the user types and picks with Enter, returning focus to the button", async () => {
    const onValueChange = vi.fn();
    render(picker({ onValueChange }));
    await open();
    expect(search()).toHaveFocus();
    await userEvent.keyboard("hir{Enter}");
    expect(onValueChange).toHaveBeenCalledWith("t7");
    expect(box()).toHaveTextContent("Hiruni");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await vi.waitFor(() => expect(box()).toHaveFocus());
  });

  it("moves with the arrows, Home and End", async () => {
    const onValueChange = vi.fn();
    render(picker({ onValueChange }));
    await open();
    await userEvent.keyboard("{End}{ArrowUp}{Enter}");
    expect(onValueChange).toHaveBeenCalledWith("t7");
  });

  it("opens with the typed letter already searched", async () => {
    render(picker());
    box().focus();
    await userEvent.keyboard("f");
    expect(search()).toHaveValue("f");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("closes on Escape without changing anything", async () => {
    const onValueChange = vi.fn();
    render(picker({ value: "t1", onValueChange }));
    await open();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("says when nothing matches", async () => {
    render(picker());
    await open();
    await userEvent.keyboard("zzz");
    expect(screen.getByText("No matches for “zzz”.")).toBeInTheDocument();
  });

  it("has no search box for a short list, and still works from the keyboard", async () => {
    const onValueChange = vi.fn();
    render(picker({ options: teachers.slice(0, 3), onValueChange }));
    await open();
    expect(search()).not.toBeInTheDocument();
    expect(screen.getByRole("listbox")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown} ");
    expect(onValueChange).toHaveBeenCalledWith("t1");
  });

  it("clears back to All, and marks the current choice", async () => {
    const onValueChange = vi.fn();
    render(picker({ value: "t3", noneLabel: "All teachers", onValueChange }));
    await open();
    expect(option("Dilan")).toHaveAttribute("aria-selected", "true");
    await userEvent.click(option("All teachers"));
    expect(onValueChange).toHaveBeenCalledWith("");
  });

  it("sends the choice with its form and goes back on reset", async () => {
    render(<form aria-label="f">{picker({ name: "teacherId", defaultValue: "t0" })}</form>);
    const form = screen.getByRole("form") as HTMLFormElement;
    await open();
    await userEvent.click(option("Bandu"));
    expect(new FormData(form).get("teacherId")).toBe("t1");
    fireEvent.reset(form);
    expect(new FormData(form).get("teacherId")).toBe("t0");
  });

  it("stops a form with a required choice missing, and says so", async () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(<form onSubmit={onSubmit}>{picker({ name: "teacherId", required: true })}<button type="submit">Save</button></form>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose an option to continue.");
    await vi.waitFor(() => expect(box()).toHaveFocus());
    await open();
    await userEvent.click(option("Amara"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("can hand focus to another field after a choice", async () => {
    const target = { current: null as HTMLInputElement | null };
    render(
      <>
        {picker({ focusAfterPick: target })}
        <input aria-label="Scan code" ref={(node) => { target.current = node; }} />
      </>,
    );
    await open();
    await userEvent.click(option("Amara"));
    await vi.waitFor(() => expect(screen.getByRole("textbox", { name: "Scan code" })).toHaveFocus());
  });

  it("brings the choice under the arrows into view in a long list", async () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = function () { shown.push(this.textContent ?? ""); };
    try {
      render(picker());
      await open();
      await userEvent.keyboard("{End}");
      expect(shown.at(-1)).toBe("Isuru");
      await userEvent.keyboard("{Home}");
      expect(shown.at(-1)).toBe("Amara");
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("takes the cursor back when the browser moves on to a later invalid field", async () => {
    render(<form aria-label="f">{picker({ required: true })}<input aria-label="Time" required /></form>);
    (screen.getByRole("form") as HTMLFormElement).checkValidity();
    screen.getByRole("textbox", { name: "Time" }).focus(); // what a browser does next
    await vi.waitFor(() => expect(box()).toHaveFocus());
  });

  it("leaves the cursor on an earlier invalid field", async () => {
    render(<form aria-label="f"><input aria-label="Time" required />{picker({ required: true })}</form>);
    const time = screen.getByRole("textbox", { name: "Time" });
    (screen.getByRole("form") as HTMLFormElement).checkValidity();
    time.focus(); // what a browser does next
    await new Promise((done) => setTimeout(done, 20));
    expect(time).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose an option to continue.");
  });
});
