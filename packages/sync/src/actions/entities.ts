/** @file Helpers for any kind of entity: the live ones, and a place after the last. */

import { compareKeys, keyBetween } from "@waymark/core";

/** A key after the last of some ordered siblings. */
export function keyAfterLast(
  siblings: Iterable<{ readonly order: string }>,
): string {
  let last: string | null = null;
  for (const sibling of siblings) {
    if (last === null || compareKeys(sibling.order, last) > 0) {
      last = sibling.order;
    }
  }
  return keyBetween(last, null);
}

/** Live entities of a map. */
export function live<T extends { readonly deletedAt: string | null }>(
  map: ReadonlyMap<string, T>,
): T[] {
  return [...map.values()].filter((entity) => entity.deletedAt === null);
}
