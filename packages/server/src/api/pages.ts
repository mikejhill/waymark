/** @file Lists, one page at a time. */

import type { z } from "zod";

import type { ApiSchemas, Page } from "./schemas.ts";

/** Answers with a page of things at a time. */
export class Pages {
  /** One page of items in the order they were made, which does not change while paging. */
  static of<T extends { readonly createdAt: string; readonly id: string }, V>(
    items: readonly T[],
    { limit, cursor }: z.output<typeof ApiSchemas.pageFilter>,
    view: (item: T) => V,
  ): Page<V> {
    const after =
      cursor === undefined ? "" : Buffer.from(cursor, "base64url").toString();
    const rest = items
      .map((item) => [Pages.#keyOf(item), item] as const)
      .filter(([key]) => key > after)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    const last = rest[limit - 1];
    return {
      items: rest.slice(0, limit).map(([, item]) => view(item)),
      nextCursor:
        last === undefined || rest.length <= limit
          ? null
          : Buffer.from(last[0]).toString("base64url"),
    };
  }

  /** Where an item sorts: oldest first, and by id within one instant. */
  static #keyOf(item: {
    readonly createdAt: string;
    readonly id: string;
  }): string {
    return `${item.createdAt} ${item.id}`;
  }
}
