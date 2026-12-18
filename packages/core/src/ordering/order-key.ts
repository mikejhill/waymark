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
  return midpoint(before ?? "", after);
}

/** Compare ordering keys by code point, the order the keys are designed for. */
export function compareKeys(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
