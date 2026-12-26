/** @file Evaluate parsed queries against tasks. */

import type { Task } from "../model/index.ts";
import type { QueryNode } from "./parser.ts";
import type { QueryContext } from "./terms.ts";

/** Tests tasks against parsed queries. */
export class QueryMatcher {
  /** True when the task matches the expression. */
  static matches(task: Task, node: QueryNode, context: QueryContext): boolean {
    switch (node.kind) {
      case "and":
        return (
          QueryMatcher.matches(task, node.left, context) &&
          QueryMatcher.matches(task, node.right, context)
        );
      case "or":
        return (
          QueryMatcher.matches(task, node.left, context) ||
          QueryMatcher.matches(task, node.right, context)
        );
      case "not":
        return !QueryMatcher.matches(task, node.operand, context);
      case "term":
        return node.term.test(task, context);
    }
  }
}
