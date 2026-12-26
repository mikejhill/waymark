/** @file Tests that hold for every rule of repeating: it goes forward, and lands on its own days. */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  Dates,
  Recurrence,
  type RecurrenceRule,
  type Weekday,
} from "../../src/index.ts";

/** Makes rules and days. */
class Any {
  static readonly #weekday = fc.constantFrom<Weekday>(0, 1, 2, 3, 4, 5, 6);

  static readonly day = fc
    .integer({ min: 0, max: 3_000 })
    .map((days) => Dates.addDays(Dates.of(2026, 1, 1), days));

  static readonly rule: fc.Arbitrary<RecurrenceRule> = fc.record({
    basis: fc.constant("schedule"),
    frequency: fc.constantFrom("day", "week", "month", "year"),
    interval: fc.integer({ min: 1, max: 6 }),
    weekdays: fc.uniqueArray(Any.#weekday, { maxLength: 3 }),
    monthDays: fc.uniqueArray(
      fc.oneof(fc.constant(-1), fc.integer({ min: 1, max: 31 })),
      { maxLength: 2 },
    ),
    nthWeekday: fc.constant(null),
    month: fc.constant(null),
    anchor: Any.day.map((day) => Dates.format(day)),
    until: fc.constant(null),
  });
}

describe("any rule of repeating", () => {
  it("goes to a later day that it occurs on, and leaves none out between", () => {
    expect(() => {
      void fc.assert(
        fc.property(Any.rule, Any.day, (rule, after) => {
          const repeat = new Recurrence(rule);
          const next = repeat.next(after);
          expect(next).not.toBeNull();
          const day = next ?? after;
          expect(repeat.isOccurrence(day)).toBe(true);
          let between = Dates.addDays(after, 1);
          while (Dates.format(between) < Dates.format(day)) {
            expect(repeat.isOccurrence(between)).toBe(false);
            between = Dates.addDays(between, 1);
          }
          expect(Dates.format(between)).toBe(Dates.format(day));
        }),
        { numRuns: 200 },
      );
    }).not.toThrow();
  });
});
