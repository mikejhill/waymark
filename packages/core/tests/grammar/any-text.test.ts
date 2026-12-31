/** @file Tests that anything a person may type is read, with nothing lost and nothing thrown. */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { QueryError, QueryParser, TaskLineParser } from "../../src/index.ts";
import { Sample } from "../context.ts";

/** Makes lines out of words that mean something, words that nearly do, and any others. */
class Typing {
  static readonly #words = [
    ...["#Home", "#", "/Errands", "@phone", "@", "+Ann", "p1", "p5", "!!1"],
    ...["today", "tomorrow", "every", "every!", "every 2 weeks", "fri", "9am"],
    ...["25:99", "{jan 5}", "{", "}", "for 45m", "!30m", "jan 32", "*", "\\"],
  ];

  static readonly line = fc
    .array(
      fc.oneof(
        fc.constantFrom(...Typing.#words),
        fc.string({ unit: "grapheme", maxLength: 12 }),
      ),
      { maxLength: 8 },
    )
    .map((words) => words.join(" "));

  static readonly query = fc
    .array(
      fc.constantFrom(
        ...["today", "p1", "#Home", "@phone", "&", "|", "!", "(", ")", ","],
        ...["search:", "word", "due before:", "created:", "-3 days", "no date"],
      ),
      { maxLength: 8 },
    )
    .map((words) => words.join(" "));

  /** Where a query is said to be wrong; null when it can be read. */
  static errorAt(query: string): number | null {
    try {
      QueryParser.parse(query, Sample.lineContext());
      return null;
    } catch (error: unknown) {
      if (error instanceof QueryError) {
        return error.position;
      }
      throw error;
    }
  }
}

describe("any text", () => {
  it("is read as a task line, whose parts are in it and do not overlap", () => {
    expect(() => {
      void fc.assert(
        fc.property(Typing.line, (line) => {
          const { tokens } = TaskLineParser.parse(line, Sample.lineContext());
          const parts = tokens.toSorted((a, b) => a.start - b.start);
          let end = 0;
          for (const part of parts) {
            expect(part.start).toBeGreaterThanOrEqual(end);
            expect(part.end).toBeGreaterThan(part.start);
            ({ end } = part);
          }
          expect(end).toBeLessThanOrEqual(line.length);
        }),
        { numRuns: 500 },
      );
    }).not.toThrow();
  });

  it("keeps every word as the title when each part is turned off", () => {
    expect(() => {
      void fc.assert(
        fc.property(Typing.line, (line) => {
          // Turning one off may let another be read where it stood.
          const disabled = Array.from({ length: line.length }, (_, at) => at);
          const { title, tokens } = TaskLineParser.parse(line, {
            ...Sample.lineContext(),
            disabled,
          });
          expect(tokens).toStrictEqual([]);
          expect(title.replaceAll(/\s/gu, "")).toBe(
            line.replaceAll(/\s/gu, ""),
          );
        }),
        { examples: [[String.raw`\ !`]] },
      );
    }).not.toThrow();
  });

  it("is read as a query, or refused at a place in it", () => {
    expect(() => {
      void fc.assert(
        fc.property(Typing.query, (query) => {
          const at = Typing.errorAt(query) ?? 0;
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThanOrEqual(query.length);
        }),
        { numRuns: 500 },
      );
    }).not.toThrow();
  });
});
