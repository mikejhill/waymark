/** @file Evaluate parsed queries against tasks. */

import type { Task } from "../model/index.ts";
import type { QueryNode } from "./parser.ts";
import type { QueryContext } from "./terms.ts";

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
