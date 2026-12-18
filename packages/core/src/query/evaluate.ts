/** @file Evaluate parsed queries against tasks. */

import type { Task } from "../model/index.js";

import type { QueryNode } from "./parser.js";
import type { QueryContext } from "./terms.js";

/** True when the task matches the expression. */
export function matches(
  task: Task,
  node: QueryNode,
  context: QueryContext,
): boolean {
  switch (node.kind) {
    case "and":
      return (
        matches(task, node.left, context) && matches(task, node.right, context)
      );
    case "or":
      return (
        matches(task, node.left, context) || matches(task, node.right, context)
      );
    case "not":
      return !matches(task, node.operand, context);
    case "term":
      return node.term.test(task, context);
  }
}
