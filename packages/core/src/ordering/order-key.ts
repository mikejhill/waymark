/** @file Fractional ordering keys: strings that sort between any two neighbors without renumbering. */

import { ValidationError } from "../shared/errors.ts";

/** Makes text keys that sort between their neighbors, so that moving one thing changes one key. */
export class OrderKeys {
  static readonly #digits =
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  static readonly #base = OrderKeys.#digits.length;

  /**
   * A key that sorts after `before` and before `after`. Pass null for an open end.
   * @throws ValidationError when `before` does not sort before `after`.
   */
  static between(before: string | null, after: string | null): string {
    if (before !== null && after !== null && before >= after) {
      throw new ValidationError(`"${before}" must sort before "${after}"`);
    }
    if (before !== null && after === null) {
      return OrderKeys.#stepFrom(before, 1);
    }
    if (before === null && after !== null) {
      return OrderKeys.#stepFrom(after, -1);
    }
    return OrderKeys.#midpoint(before ?? "", after);
  }

  /** Keys for several things in a row between two neighbors, as short as halving the room allows. */
  static manyBetween(
    before: string | null,
    after: string | null,
    count: number,
  ): string[] {
    if (count <= 0) {
      return [];
    }
    if (after === null) {
      const key = OrderKeys.between(before, after);
      const keys = [key];
      while (keys.length < count) {
        keys.push(OrderKeys.between(keys.at(-1) ?? key, null));
      }
      return keys;
    }
    const left = Math.floor((count - 1) / 2);
    const middle = OrderKeys.between(before, after);
    return [
      ...OrderKeys.manyBetween(before, middle, left),
      middle,
      ...OrderKeys.manyBetween(middle, after, count - 1 - left),
    ];
  }

  /** Compare ordering keys by code point, the order the keys are designed for. */
  static compare(a: string, b: string): number {
    if (a === b) {
      return 0;
    }
    return a < b ? -1 : 1;
  }

  /** The value of one key digit. */
  static #digitValue(char: string): number {
    const value = OrderKeys.#digits.indexOf(char);
    if (value === -1) {
      throw new ValidationError(`"${char}" is not an ordering key digit`);
    }
    return value;
  }

  /** The digit for a value. */
  static #digit(value: number): string {
    return OrderKeys.#digits.charAt(value);
  }

  /**
   * A key strictly between `low` and `high` (`""` is the lowest bound, null is no upper bound).
   * Keys never end in "0", so there is always room below them.
   */
  static #midpoint(low: string, high: string | null): string {
    if (high !== null) {
      let shared = 0;
      const start = low.padEnd(high.length, "0");
      while (shared < high.length && start[shared] === high[shared]) {
        shared++;
      }
      if (shared > 0) {
        return (
          high.slice(0, shared) +
          OrderKeys.#midpoint(low.slice(shared), high.slice(shared))
        );
      }
    }
    const lowDigit = low === "" ? 0 : OrderKeys.#digitValue(low.charAt(0));
    const highDigit =
      high === null ? OrderKeys.#base : OrderKeys.#digitValue(high.charAt(0));
    if (highDigit - lowDigit > 1) {
      return OrderKeys.#digit(Math.round((lowDigit + highDigit) / 2));
    }
    if (high !== null && high.length > 1) {
      return high.charAt(0);
    }
    return OrderKeys.#digit(lowDigit) + OrderKeys.#midpoint(low.slice(1), null);
  }

  /**
   * The key one step beyond `key`, up or down. Halving the room left would add a digit every
   * few steps; counting instead keeps keys to a few digits however long a list grows. The run
   * of digits at the very end of the range is kept, so a longer run means a wider counter.
   */
  static #stepFrom(key: string, step: 1 | -1): string {
    const edge =
      step === 1 ? OrderKeys.#digit(OrderKeys.#base - 1) : OrderKeys.#digit(0);
    let run = 0;
    while (key.charAt(run) === edge) {
      run++;
    }
    const width = run === 0 ? 2 : 4;
    const counter = key
      .slice(run, run + width)
      .padEnd(width, OrderKeys.#digit(0));
    let value = 0;
    for (let place = 0; place < width; place++) {
      value =
        value * OrderKeys.#base + OrderKeys.#digitValue(counter.charAt(place));
    }
    do {
      value += step;
    } while (value % OrderKeys.#base === 0);
    let digits = "";
    for (let place = 0; place < width; place++) {
      digits = OrderKeys.#digit(value % OrderKeys.#base) + digits;
      value = Math.floor(value / OrderKeys.#base);
    }
    return key.slice(0, run) + digits;
  }
}
