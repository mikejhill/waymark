/** @file Tests for what a list to pick from shows. */

import { describe, expect, it } from "vitest";

import { itemsLike, type PickItem } from "../src/ui/pick-list.js";

const ITEMS: readonly PickItem[] = [
  ["a", "Attic"],
  ["b", "Bathroom"],
  ["c", "The bath"],
];

/** The names shown. */
const names = (typed: string, chosen: readonly string[] = []): string[] =>
  itemsLike(ITEMS, typed, chosen).map(([, name]) => name);

describe("itemsLike", () => {
  it("shows what is chosen first, and the rest in order", () => {
    expect(names("", ["c"])).toEqual(["The bath", "Attic", "Bathroom"]);
  });

  it("finds names that hold what was typed, those that begin with it first", () => {
    expect(names("BATH", ["c"])).toEqual(["Bathroom", "The bath"]);
    expect(names("cellar")).toEqual([]);
  });

  it("puts the very name that was typed before longer ones", () => {
    const works = ["Work 1", "Homework", "Work"].map(
      (each) => [each, each] as const,
    );
    expect(itemsLike(works, "work", []).map(([id]) => id)).toEqual([
      "Work",
      "Work 1",
      "Homework",
    ]);
  });
});
