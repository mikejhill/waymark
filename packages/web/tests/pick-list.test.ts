/** @file Tests for what a list to pick from shows. */

import { describe, expect, it } from "vitest";

import { PickItems, type PickItem } from "../src/ui/PickList.tsx";

/** Things to pick from. */
class Rooms {
  static readonly #items: readonly PickItem[] = [
    ["a", "Attic"],
    ["b", "Bathroom"],
    ["c", "The bath"],
  ];

  /** The names shown. */
  static names(typed: string): string[] {
    return PickItems.like(Rooms.#items, typed).map(([, name]) => name);
  }
}

describe("itemsLike", () => {
  it("keeps the order while nothing is typed", () => {
    expect(Rooms.names(" ")).toStrictEqual(["Attic", "Bathroom", "The bath"]);
  });

  it("finds names that hold what was typed, those that begin with it first", () => {
    expect(Rooms.names("BATH")).toStrictEqual(["Bathroom", "The bath"]);
    expect(Rooms.names("cellar")).toStrictEqual([]);
  });

  it("puts the very name that was typed before longer ones", () => {
    const works = ["Work 1", "Homework", "Work"].map(
      (each) => [each, each] as const,
    );
    expect(PickItems.like(works, "work").map(([id]) => id)).toStrictEqual([
      "Work",
      "Work 1",
      "Homework",
    ]);
  });
});

describe("fewOf", () => {
  const many = Array.from(
    { length: 12 },
    (_, at) => [String(at), `Item ${String(at)}`] as const,
  );
  const few = (count: number, chosen: readonly string[]): string =>
    PickItems.fewOf(many.slice(0, count), chosen)
      .map(([id]) => id)
      .join(" ");

  it("shows the first ones in their order, whichever is chosen", () => {
    expect(few(12, ["3"])).toBe("0 1 2 3 4 5 6 7");
    expect(few(4, ["2"])).toBe("0 1 2 3");
  });

  it("shows one more rather than a line about it", () => {
    expect(few(9, [])).toBe("0 1 2 3 4 5 6 7 8");
  });

  it("keeps what is chosen in sight, in its place", () => {
    expect(few(12, ["11", "9"])).toBe("0 1 2 3 4 5 9 11");
  });

  it("shows all that are chosen, however many", () => {
    const most = ["0", "1", "2", "3", "5", "6", "8", "9", "11"];
    expect(few(12, most)).toBe(most.join(" "));
  });
});
