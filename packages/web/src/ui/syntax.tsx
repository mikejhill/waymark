/** @file The legend under an add line: what can be typed in a task, at a glance (P1). */

import type { ReactElement } from "react";

import { hashOf, TASK_SYNTAX } from "../workspace/index.js";

/** The signs a task line understands; Help says more about each. */
export function SyntaxLegend(props: {
  /** Whether tasks here can be given to someone. */
  readonly shared: boolean;
  /** Called when the reader goes to Help. */
  readonly onFollow?: () => void;
}): ReactElement {
  const rows = TASK_SYNTAX.filter(
    ({ kind }) =>
      kind !== "uncompletable" && (kind !== "assignee" || props.shared),
  );
  return (
    <div className="syntax" role="note" aria-label="What You Can Type">
      {rows.map(({ type, word }) => (
        <span key={type}>
          {/* Typed as it is shown: a space after the sign would make it plain text. */}
          <b className="sign">{word === undefined ? type.charAt(0) : type}</b>
          {word === undefined ? type.slice(1) : ` ${word}`}
        </span>
      ))}
      <a href={hashOf({ kind: "help" })} onClick={props.onFollow}>
        More ways to type
      </a>
    </div>
  );
}
