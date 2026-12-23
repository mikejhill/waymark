/** @file Short labels for recognized parts of a task line. */

import type { LineToken, TokenKind } from "@waymark/core";

const NAMES: Readonly<Record<TokenKind, string>> = {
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
export function tokenLabel(token: LineToken): string {
  return token.kind === "uncompletable"
    ? NAMES.uncompletable
    : `${NAMES[token.kind]}: ${token.text.trim()}`;
}
