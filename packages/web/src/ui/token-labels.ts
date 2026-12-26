/** @file Short labels for recognized parts of a task line. */

import type { LineToken, TokenKind } from "@waymark/core";

/** Names what was recognized in a line. */
export class TokenLabels {
  static readonly #names: Readonly<Record<TokenKind, string>> = {
    due: "Date",
    priority: "Priority",
    project: "Project",
    section: "Section",
    label: "Label",
    assignee: "Assignee",
    deadline: "Deadline",
    duration: "Duration",
    reminder: "Reminder",
    uncompletable: "Note",
  };

  /** "Date: tomorrow 9am", "Project: #Work". */
  static of(token: LineToken): string {
    return token.kind === "uncompletable"
      ? TokenLabels.#names.uncompletable
      : `${TokenLabels.#names[token.kind]}: ${token.text.trim()}`;
  }
}
