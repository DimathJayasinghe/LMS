import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionBranch } from "./CollectionBranch";

const institutes = [{ id: "i1", name: "Kandy" }, { id: "i2", name: "Galle" }];

describe("CollectionBranch", () => {
  it("shows nothing when there are no branches to choose from", () => {
    const { container } = render(<CollectionBranch institutes={[]} value="" onChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists the branches with a no-branch choice and reports the pick", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<CollectionBranch institutes={institutes} value="" onChange={onChange} />);
    expect(screen.getByRole("option", { name: "No branch" })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Collecting at"), "i1");
    expect(onChange).toHaveBeenCalledWith("i1");
  });
});
