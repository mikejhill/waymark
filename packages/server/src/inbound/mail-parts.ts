/** @file What is kept of a message that is being taken. */

import type { Attachment } from "@waymark/core";

import type { MailCursor } from "./mailbox.ts";

/** How far the message that is being taken has come. */
export interface Taken extends MailCursor {
  /** The addresses it became a task for. */
  readonly secrets: readonly string[];
  /** How often it was tried without becoming a task for all of them. */
  readonly tries: number;
}

/** A message's files: those that were kept, and the names of the others. */
export interface Kept {
  readonly attachments: readonly Attachment[];
  readonly leftOut: readonly string[];
}

/** What a message says, as the task it becomes. */
export interface Written {
  readonly line: string;
  readonly description: string;
  readonly attachments: readonly Attachment[];
}
