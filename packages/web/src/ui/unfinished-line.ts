/** @file What is kept of a line that was left unfinished. */

import type { Attachment } from "@waymark/core";

import type { ListTarget, Picks } from "../workspace/index.ts";

/** A line as it was left: its text, and the offsets of words kept as text. */
export interface UnfinishedLine {
  readonly text: string;
  readonly disabled: readonly number[];
  /** Where the words begin that picking a field wrote. */
  readonly written?: readonly number[];
  /** What was typed in the description of the new task. */
  readonly description?: string;
  /** The fields that were picked beside it. */
  readonly picks?: Picks;
  /** The lines of its sub-tasks. */
  readonly subTasks?: readonly string[];
  /** The files that go along. Only kept while the app is open, as the server drops what is not used in a day. */
  readonly files?: readonly Attachment[] | undefined;
  /** For a list of tasks that were spoken: where they go. */
  readonly target?: ListTarget;
  /** For a task already there: what the line and the description were when it was opened. */
  readonly opened?: { readonly text: string; readonly description: string };
}
