/** @file Fractional ordering keys: strings that sort between any two neighbors without renumbering. */

import { ValidationError } from "../shared/errors.js";

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

/** The value of one key digit. */
function digitValue(char: string): number {
  const value = DIGITS.indexOf(char);
  if (value === -1) {
    throw new ValidationError(`"${char}" is not an ordering key digit`);
  }
  return value;
}

/** The digit for a value. */
function digit(value: number): string {
  return DIGITS.charAt(value);
}

/**
 * A key strictly between `low` and `high` (`""` is the lowest bound, null is no upper bound).
 * Keys never end in "0", so there is always room below them.
 */
function midpoint(low: string, high: string | null): string {
  if (high !== null) {
    let shared = 0;
    while ((low.charAt(shared) || "0") === high.charAt(shared)) {
      shared++;
    }
    if (shared > 0) {
      return (
        high.slice(0, shared) + midpoint(low.slice(shared), high.slice(shared))
      );
    }
  }
  const lowDigit = low === "" ? 0 : digitValue(low.charAt(0));
  const highDigit = high === null ? BASE : digitValue(high.charAt(0));
  if (highDigit - lowDigit > 1) {
    return digit(Math.round((lowDigit + highDigit) / 2));
  }
  if (high !== null && high.length > 1) {
    return high.charAt(0);
  }
  return digit(lowDigit) + midpoint(low.slice(1), null);
}

/**
 * The key one step beyond `key`, up or down. Halving the room left would add a digit every
 * few steps; counting instead keeps keys to a few digits however long a list grows. The run
 * of digits at the very end of the range is kept, so a longer run means a wider counter.
 */
function stepFrom(key: string, step: 1 | -1): string {
  const edge = step === 1 ? digit(BASE - 1) : digit(0);
  let run = 0;
  while (key.charAt(run) === edge) {
    run++;
  }
  const width = run === 0 ? 2 : 4;
  const counter = key.slice(run, run + width).padEnd(width, digit(0));
  let value = 0;
  for (let place = 0; place < width; place++) {
    value = value * BASE + digitValue(counter.charAt(place));
  }
  do {
    value += step;
  } while (value % BASE === 0);
  let digits = "";
  for (let place = 0; place < width; place++) {
    digits = digit(value % BASE) + digits;
    value = Math.floor(value / BASE);
  }
  return key.slice(0, run) + digits;
}

/**
 * A key that sorts after `before` and before `after`. Pass null for an open end.
 * @throws ValidationError when `before` does not sort before `after`.
 */
export function keyBetween(
  before: string | null,
  after: string | null,
): string {
  if (before !== null && after !== null && before >= after) {
    throw new ValidationError(`"${before}" must sort before "${after}"`);
  }
  if (before !== null && after === null) {
    return stepFrom(before, 1);
  }
  if (before === null && after !== null) {
    return stepFrom(after, -1);
  }
  return midpoint(before ?? "", after);
}

/** Keys for several things in a row between two neighbors, as short as halving the room allows. */
export function keysBetween(
  before: string | null,
  after: string | null,
  count: number,
): string[] {
  if (count <= 0) {
    return [];
  }
  if (after === null) {
    const key = keyBetween(before, after);
    const keys = [key];
    while (keys.length < count) {
      keys.push(keyBetween(keys.at(-1) ?? key, null));
    }
    return keys;
  }
  const left = Math.floor((count - 1) / 2);
  const middle = keyBetween(before, after);
  return [
    ...keysBetween(before, middle, left),
    middle,
    ...keysBetween(middle, after, count - 1 - left),
  ];
}

/** Compare ordering keys by code point, the order the keys are designed for. */
export function compareKeys(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
