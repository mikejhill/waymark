/** @file New tasks that were not finished, kept on this device so that closing the page does not lose them. */

import type { UnfinishedLine } from "./drafts.ts";

/** Keeps each person's unfinished new tasks. */
export class KeptLines {
  /** Where they are kept, for one person. */
  static readonly #prefix = "waymark.unfinished/";

  /** What was kept, by the place it was typed in. */
  static of(userId: string): readonly (readonly [string, UnfinishedLine])[] {
    try {
      const kept: unknown = JSON.parse(
        window.localStorage.getItem(KeptLines.#prefix + userId) ?? "[]",
      );
      return Array.isArray(kept)
        ? kept.filter((each) => KeptLines.#isLine(each))
        : [];
    } catch {
      return [];
    }
  }

  /** Keep these and nothing else. */
  static keep(
    userId: string,
    lines: readonly (readonly [string, UnfinishedLine])[],
  ): void {
    const key = KeptLines.#prefix + userId;
    try {
      if (lines.length === 0) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, JSON.stringify(lines));
      }
    } catch {
      // They still last as long as the page.
    }
  }

  /** Forget them, as when signing out: for one person, or for everyone when nobody is signed in. */
  static forget(userId: string | null): void {
    try {
      const storage = window.localStorage;
      Array.from({ length: storage.length }, (_, index) => storage.key(index))
        .filter((key) => key !== null)
        .filter((key) => key.startsWith(KeptLines.#prefix + (userId ?? "")))
        .forEach((key) => {
          storage.removeItem(key);
        });
    } catch {
      // Nothing was kept.
    }
  }

  /** Whether something read back is a line and where it was typed. */
  static #isLine(each: unknown): each is readonly [string, UnfinishedLine] {
    if (!Array.isArray(each)) {
      return false;
    }
    const [key, line] = each as readonly unknown[];
    return (
      typeof key === "string" &&
      typeof line === "object" &&
      line !== null &&
      "text" in line &&
      typeof line.text === "string" &&
      "disabled" in line &&
      Array.isArray(line.disabled)
    );
  }
}
