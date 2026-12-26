/** @file Places in an order for things that join others. */

import { Comparison, OrderKeys } from "@waymark/core";

/** Finds places after what is already there. */
export class Places {
  /** Put things after those already there, in the order they had among themselves. */
  static after<T extends { readonly id: string; readonly order: string }>(
    incoming: readonly T[],
    existing: Iterable<{ readonly order: string }>,
  ): T[] {
    let last = Places.#lastOrder(existing);
    return [...incoming]
      .sort((a, b) =>
        Comparison.first(
          OrderKeys.compare(a.order, b.order),
          a.id.localeCompare(b.id),
        ),
      )
      .map((item) => {
        last = OrderKeys.between(last, null);
        return { ...item, order: last };
      });
  }

  /** The last place among some ordered things. */
  static #lastOrder(
    siblings: Iterable<{ readonly order: string }>,
  ): string | null {
    return (
      [...siblings]
        .map(({ order }) => order)
        .sort((a, b) => OrderKeys.compare(a, b))
        .at(-1) ?? null
    );
  }
}
