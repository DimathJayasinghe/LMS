import { describe, expect, it } from "vitest";
import { MAX_SEARCH_LENGTH, matchesSearch, searchTerm, matchesStudent } from "./search";

describe("searchTerm", () => {
  it("is empty when there is no parameter", () => {
    expect(searchTerm(undefined)).toBe("");
  });

  it("trims, takes the first of a repeated parameter, and caps the length", () => {
    expect(searchTerm("  chem  ")).toBe("chem");
    expect(searchTerm(["phys", "chem"])).toBe("phys");
    expect(searchTerm("a".repeat(150))).toHaveLength(MAX_SEARCH_LENGTH);
  });
});

describe("matchesSearch", () => {
  it("matches everything when the term is empty", () => {
    expect(matchesSearch("", "Physics")).toBe(true);
  });

  it("ignores case and needs every word, in any of the values and in any order", () => {
    expect(matchesSearch("paper PHYS", "Paper 3", "Physics 2026")).toBe(true);
    expect(matchesSearch("paper biology", "Paper 3", "Physics 2026")).toBe(false);
  });

  it("finds an index number written with or without the hash", () => {
    expect(matchesSearch("#12", "Nimali", "#12")).toBe(true);
    expect(matchesSearch("12", "Nimali", "#12")).toBe(true);
  });

  it("skips values that are missing", () => {
    expect(matchesSearch("null", "Physics", null, undefined)).toBe(false);
  });
});

describe("matchesStudent", () => {
  it("follows the same rule as the API: every word in the name, or the whole index number", () => {
    expect(matchesStudent("silva nima", "Nimali Silva", 12)).toBe(true);
    expect(matchesStudent("#12", "Nimali Silva", 12)).toBe(true);
    expect(matchesStudent("12", "Nimali Silva", 12)).toBe(true);
    expect(matchesStudent("1", "Nimali Silva", 12)).toBe(false);
    expect(matchesStudent("#", "Nimali Silva", undefined)).toBe(false);
    expect(matchesStudent("", "Nimali Silva", undefined)).toBe(true);
  });
});
