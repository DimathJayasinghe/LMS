import { describe, expect, it } from "vitest";
import { moveHighlight, pickerChoices, pickerSections } from "./picker";

const options = [
  { value: "1", label: "Chemistry · 2027" },
  { value: "2", label: "Physics · 2027", group: "Science" },
  { value: "3", label: "Physics · 2028", group: "Science" },
];
const labels = (list: { label: string }[]) => list.map((item) => item.label);

describe("pickerChoices", () => {
  it("lists the All choice first until something is typed", () => {
    expect(labels(pickerChoices(options, "", "All classes"))[0]).toBe("All classes");
    expect(labels(pickerChoices(options, "phys", "All classes"))).toEqual(["Physics · 2027", "Physics · 2028"]);
  });

  it("needs every typed word, in any order, and matches the area name too", () => {
    expect(labels(pickerChoices(options, "2028 phys"))).toEqual(["Physics · 2028"]);
    expect(labels(pickerChoices(options, "science"))).toEqual(["Physics · 2027", "Physics · 2028"]);
  });
});

describe("moveHighlight", () => {
  it("stops at both ends and jumps with Home and End", () => {
    expect(moveHighlight("ArrowDown", 2, 3)).toBe(2);
    expect(moveHighlight("ArrowUp", 0, 3)).toBe(0);
    expect(moveHighlight("End", 0, 3)).toBe(2);
    expect(moveHighlight("Home", 2, 3)).toBe(0);
  });

  it("does nothing for other keys or an empty list", () => {
    expect(moveHighlight("a", 1, 3)).toBeNull();
    expect(moveHighlight("ArrowDown", 0, 0)).toBeNull();
  });
});

describe("pickerSections", () => {
  it("keeps the order and each choice's place in the whole list", () => {
    const sections = pickerSections(options);
    expect(sections.map((section) => [section.group, section.items.map((item) => item.index)])).toEqual([
      [undefined, [0]],
      ["Science", [1, 2]],
    ]);
  });
});
