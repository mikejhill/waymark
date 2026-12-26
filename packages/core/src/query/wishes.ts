/** @file What would make a task match a query, for tasks that are dropped on a filter. */

import type { Task } from "../model/index.ts";
import { QueryMatcher } from "./evaluate.ts";
import type { QueryNode } from "./parser.ts";
import type { QueryContext, Wish } from "./terms.ts";

/** Works out what would make a task match a query. */
export class Wishes {
  /** The most ways to keep for one expression, so that a long query does not multiply them. */
  static readonly #maxWays = 16;

  /**
   * The ways to make a task match, each a list of changes, as far as the query says them
   * plainly: one without changes when it matches already, and none when the query does not say,
   * as with a search or "overdue". A way may turn out not to work, as when its changes work
   * against each other, so check the task once they are made.
   */
  static waysToMatch(
    task: Task,
    node: QueryNode,
    context: QueryContext,
  ): readonly (readonly Wish[])[] {
    if (QueryMatcher.matches(task, node, context)) {
      return [[]];
    }
    switch (node.kind) {
      case "and": {
        const right = Wishes.waysToMatch(task, node.right, context);
        return Wishes.waysToMatch(task, node.left, context)
          .flatMap((first) => right.map((second) => [...first, ...second]))
          .slice(0, Wishes.#maxWays);
      }
      case "or":
        return [
          ...Wishes.waysToMatch(task, node.left, context),
          ...Wishes.waysToMatch(task, node.right, context),
        ].slice(0, Wishes.#maxWays);
      case "not":
        return Wishes.#waysOut(node.operand);
      case "term":
        return node.term.wish === undefined ? [] : [[node.term.wish]];
    }
  }

  /** The ways to make a task stop matching an expression; only a label can be taken off plainly. */
  static #waysOut(node: QueryNode): readonly (readonly Wish[])[] {
    return node.kind === "term" && node.term.wish?.kind === "label"
      ? [[{ kind: "unlabel", name: node.term.wish.name }]]
      : [];
  }
}
