/** @file Tests for what is remembered of the things opened lately. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetRecents, noteRecent, recentKeys } from "../src/ui/recents.ts";

/** As much of a browser's storage as is used, in memory. */
class MemoryStorage {
  readonly #kept = new Map<string, string>();

  /** How many things are kept. */
  get length(): number {
    return this.#kept.size;
  }

  /** The name of one of them. */
  key(index: number): string | null {
    return [...this.#kept.keys()][index] ?? null;
  }

  /** What is kept under a name. */
  getItem(key: string): string | null {
    return this.#kept.get(key) ?? null;
  }

  /** Keep something. */
  setItem(key: string, value: string): void {
    this.#kept.set(key, value);
  }

  /** Forget something. */
  removeItem(key: string): void {
    this.#kept.delete(key);
  }
}

describe("recents", () => {
  let localStorage: MemoryStorage;

  beforeEach(() => {
    localStorage = new MemoryStorage();
    vi.stubGlobal("window", { localStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts what was opened last first, once", () => {
    for (const key of ["a", "b", "a"]) {
      noteRecent("ann", key);
    }
    expect(recentKeys("ann")).toStrictEqual(["a", "b"]);
  });

  it("forgets one person's, and everyone's when nobody is signed in", () => {
    localStorage.setItem("waymark.other", "kept");
    for (const user of ["ann", "ben", "cat"]) {
      noteRecent(user, "a");
    }
    forgetRecents("ann");
    expect(recentKeys("ann")).toStrictEqual([]);
    expect(recentKeys("ben")).toStrictEqual(["a"]);
    forgetRecents(null);
    expect(localStorage.length).toBe(1);
  });
});
