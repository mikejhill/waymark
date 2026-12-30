/** @file Tests that hold for every rule of repeating: it goes forward, and lands on its own days. */

import * as fc from "fast-check";
import { assert, describe, expect, it } from "vitest";

import {
  Dates,
  DateText,
  type Due,
  TaskLineParser,
  TimeOfDay,
  TimeZone,
  Recurrence,
  type RecurrenceRule,
  type Weekday,
} from "../../src/index.ts";
import { Sample } from "../context.ts";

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

  /** Every kind of rule, also one by the hour, from completion, or with an end. */
  static readonly written: fc.Arbitrary<RecurrenceRule> = fc
    .tuple(
      Any.rule,
      fc.constantFrom("schedule", "completion"),
      fc.boolean(),
      fc.option(Any.day.map((day) => Dates.format(day))),
    )
    .map(([rule, basis, isHourly, until]) => ({
      ...rule,
      basis,
      until,
      ...(isHourly
        ? { frequency: "hour" as const, weekdays: [], monthDays: [] }
        : {}),
    }));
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

  it("is the same rule once written as text and read again, wherever its date was moved", () => {
    const nextOf = (due: Due): readonly unknown[] => {
      const rule = due.recurrence;
      assert.ok(rule !== null, "The repeat is lost");
      const time = due.time === null ? null : TimeOfDay.parse(due.time);
      // Done some days early, as that is when a fixed day and a count from completion differ.
      const today = Dates.addDays(Dates.parse(due.date), -5);
      const zone = new TimeZone("UTC");
      const next = new Recurrence(rule).advance(Dates.parse(due.date), time, {
        today,
        at: zone.instant(today, 0),
        zone,
      });
      return [due.date, due.time, rule.until, next?.date, next?.time];
    };
    expect(() => {
      void fc.assert(
        fc.property(Any.written, Any.day, (rule, day) => {
          // A yearly repeat is on one day of the year.
          const recurrence =
            rule.frequency === "year" ? { ...rule, monthDays: [] } : rule;
          const due: Due = {
            date: Dates.format(day),
            time: "09:00",
            recurrence,
            text: "",
          };
          const again = TaskLineParser.parse(
            DateText.due(due),
            Sample.lineContext(),
          );
          expect(again.title).toBe("");
          assert.ok(again.due !== null, "The date is lost");
          expect(nextOf(again.due)).toStrictEqual(nextOf(due));
        }),
        { numRuns: 500 },
      );
    }).not.toThrow();
  });
});
