/** @file Order among the lines of a text. */

import { OrderKeys } from "@waymark/core";

/** A thing to put in order: its number when it stands where it stood, and the key it has. */
export interface Sortable {
  /** Null for what is new here. */
  readonly number: number | null;
  readonly order: string | null;
}

/** Gives lines keys that keep them in order. */
export class LineOrder {
  /**
   * Keys that put things in the order given, null for each that keeps the one it has. The floor is
   * the last key of what is in the same place but not in the text.
   */
  static keysFor(
    items: readonly Sortable[],
    floor: string | null,
  ): (string | null)[] {
    const kept = LineOrder.#longestRise(items.map(({ number }) => number));
    const own = items.map(({ number, order }) =>
      number !== null && kept.has(number) ? order : null,
    );
    const lastKept = own.findLastIndex((order) => order !== null);
    let last: string | null = null;
    let changed = false;
    return items.map((_, index) => {
      const order = own[index] ?? null;
      // Two devices can give the same key; then what follows something new gets one of its own.
      if (order !== null && (!changed || last === null || order > last)) {
        last = order;
        return null;
      }
      changed = true;
      if (index > lastKept) {
        last = LineOrder.lastOf([last, floor].filter((key) => key !== null));
      }
      last = LineOrder.#keyAfter(
        last,
        own.slice(index + 1).find((key) => key !== null) ?? null,
      );
      return last;
    });
  }

  /** The greatest of some keys, or null. */
  static lastOf(keys: readonly string[]): string | null {
    return keys.reduce<string | null>(
      (last, key) => (last === null || key > last ? key : last),
      null,
    );
  }

  /** Which of some numbers to leave where they are, so that the fewest others have to move. */
  static #longestRise(numbers: readonly (number | null)[]): Set<number> {
    // ends[n] is the last of the best rise of n + 1 numbers so far.
    const ends: number[] = [];
    const before = new Map<number, number | undefined>();
    for (const number of numbers) {
      if (number === null) {
        continue;
      }
      const found = ends.findIndex((end) => end >= number);
      const at = found === -1 ? ends.length : found;
      before.set(number, ends[at - 1]);
      ends[at] = number;
    }
    const kept = new Set<number>();
    for (let at = ends.at(-1); at !== undefined; at = before.get(at)) {
      kept.add(at);
    }
    return kept;
  }

  /** A key after one, and before the next where that is after it too. */
  static #keyAfter(last: string | null, next: string | null): string {
    const isNext = last === null || next === null || next > last;
    return OrderKeys.between(last, isNext ? next : null);
  }
}
