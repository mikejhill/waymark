/** @file Tests for fractional ordering keys. */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { OrderKeys, ValidationError } from "../../src/index.ts";

describe("ordering keys", () => {
  it("creates a first key with room on both sides", () => {
    const first = OrderKeys.between(null, null);
    expect(OrderKeys.compare(OrderKeys.between(null, first), first)).toBe(-1);
    expect(OrderKeys.compare(OrderKeys.between(first, null), first)).toBe(1);
  });

  it.each([
    ["V", "V1"],
    [null, "V"],
    ["V", null],
    [null, null],
  ])("gives a thousand short keys in order between %s and %s", (low, high) => {
    const keys = OrderKeys.manyBetween(low, high, 1000);
    expect(new Set(keys).size).toBe(1000);
    const all = [low ?? "", ...keys, high ?? "zzzzzzzz"];
    expect(all).toStrictEqual(all.toSorted((a, b) => OrderKeys.compare(a, b)));
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThan(20);
  });

  it("gives no keys when none are asked for", () => {
    expect(OrderKeys.manyBetween("V", "W", 0)).toStrictEqual([]);
  });

  it("always finds a key strictly between two keys", () => {
    void fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 60 }),
        (choices) => {
          let low: string | null = null;
          let high: string | null = null;
          for (const goLow of choices) {
            const key = OrderKeys.between(low, high);
            expect(low === null || low < key).toBe(true);
            expect(high === null || key < high).toBe(true);
            expect(key.endsWith("0")).toBe(false);
            if (goLow) {
              high = key;
            } else {
              low = key;
            }
          }
        },
      ),
    );
  });

  it.each([
    ["end", (key: string) => OrderKeys.between(key, null), 1],
    ["start", (key: string) => OrderKeys.between(null, key), -1],
  ] as const)(
    "stays short when thousands are added at the %s",
    (_, next, direction) => {
      let key = OrderKeys.between(null, null);
      for (let count = 0; count < 20_000; count++) {
        const added = next(key);
        expect(OrderKeys.compare(added, key)).toBe(direction);
        key = added;
      }
      expect(key.length).toBeLessThanOrEqual(8);
    },
  );

  it("goes on from the long keys older versions made", () => {
    const long = "z".repeat(60) + "V";
    const next = OrderKeys.between(long, null);
    expect(OrderKeys.compare(next, long)).toBe(1);
    expect(next.length).toBe(64);
  });

  it("refuses bounds in the wrong order", () => {
    expect(() => OrderKeys.between("b", "a")).toThrow(ValidationError);
  });
});
