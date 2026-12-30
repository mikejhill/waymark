/** @file Whether a query is about days, which decides how what it finds is sorted. */

import type { SortMode } from "../views/index.ts";
import type { QueryNode } from "./parser.ts";

/** Finds the terms of a query that ask for days. */
export class QueryDates {
  static readonly #types: ReadonlySet<string> = new Set([
    "due",
    "dueWithin",
    "overdue",
    "noDate",
    "noTime",
  ]);
  static readonly #deadlines: ReadonlySet<string> = new Set([
    "deadline",
    "noDeadline",
  ]);

  /** How to sort what some expressions find: by the days they ask for, and by priority when they ask for none. */
  static orderOf(
    nodes: readonly QueryNode[],
  ): Extract<SortMode, "smart" | "deadline" | "priority"> {
    const asks = (types: ReadonlySet<string>): boolean =>
      nodes.some((node) => QueryDates.#has(node, types));
    if (asks(QueryDates.#types)) {
      return "smart";
    }
    return asks(QueryDates.#deadlines) ? "deadline" : "priority";
  }

  /** Whether any part of an expression is a term of some types. */
  static #has(node: QueryNode, types: ReadonlySet<string>): boolean {
    switch (node.kind) {
      case "and":
      case "or":
        return (
          QueryDates.#has(node.left, types) ||
          QueryDates.#has(node.right, types)
        );
      case "not":
        return QueryDates.#has(node.operand, types);
      case "term":
        return types.has(node.term.type);
    }
  }
}
