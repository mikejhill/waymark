/** @file The legend under the capture line: what can be typed in a task, at a glance (P1). */

import type { ReactElement } from "react";

import { hashOf, TASK_SYNTAX } from "../workspace/index.js";

/** The signs a task line understands; Help says more about each. */
export function SyntaxLegend(props: {
  /** Whether tasks here can be given to someone. */
  readonly shared: boolean;
}): ReactElement {
  const rows = TASK_SYNTAX.filter(
    ({ kind }) =>
      kind !== "uncompletable" && (kind !== "assignee" || props.shared),
  );
  return (
    <div className="syntax" role="note" aria-label="What You Can Type">
      {rows.map(({ type, kind, word }) => (
        <span key={type}>
          <code className={`sign tok-${kind}`}>{type}</code>
          {word === undefined ? null : ` ${word}`}
        </span>
      ))}
      <a href={hashOf({ kind: "help" })}>All the ways to type a task</a>
    </div>
  );
}
