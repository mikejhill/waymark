/** @file Comparisons by one thing after another. */

/** Compares things by one thing after another, for sorting. */
export class Comparison {
  /** The first result that tells two things apart, or zero. */
  static first(...results: readonly number[]): number {
    return results.find((result) => result !== 0) ?? 0;
  }
}
