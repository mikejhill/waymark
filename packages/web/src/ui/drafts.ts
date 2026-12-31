/** @file Lines left unfinished, so going somewhere else and back loses nothing that was typed. */

import type { WorkspaceState } from "@waymark/sync";

import type { AskedTask } from "../shared/quick-add-address.ts";
import type { ListTarget, Picks, ViewRef } from "../workspace/index.ts";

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
  /** For a task already there: what the line and the description were when it was opened. */
  readonly opened?: { readonly text: string; readonly description: string };
}

/** A list being written as text: where it goes is settled when it is opened, not when it is saved. */
export interface UnfinishedText {
  /** Whether the text stands for tasks already there, or only adds some. */
  readonly kind: "edit" | "add";
  /** The name of the list. */
  readonly list: string;
  /** Null while it is as it was opened. */
  readonly text: string | null;
  readonly viewRef: ViewRef;
  readonly target: ListTarget;
  /**
   * Everything as it was when the text was opened: what others change meanwhile is not an edit,
   * and a line's `#Project` means the one it named when it was written.
   */
  readonly opened: WorkspaceState;
  readonly openedAt: Date;
}

/** Keeps what was left in each add line until the app is closed. */
export class Drafts {
  /** A line nobody has typed in. */
  static readonly nothing: UnfinishedLine = { text: "", disabled: [] };

  /** Where the line of quick add is kept. */
  static readonly quickAdd = "quick-add";

  readonly #lines = new Map<string, UnfinishedLine>();
  readonly #texts = new Map<string, UnfinishedText>();

  /** The lines for a page that was opened with something shared, which quick add goes on with. */
  static startedWith(asked: AskedTask | null): Drafts {
    const drafts = new Drafts();
    if (asked !== null) {
      drafts.keep(Drafts.quickAdd, {
        text: asked.title,
        disabled: [],
        description: asked.description,
      });
    }
    return drafts;
  }

  /** Text for a field of one line: what was pasted on several is joined with spaces. */
  static oneLine(text: string): string {
    return text.includes("\n")
      ? text
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "")
          .join(" ")
      : text;
  }

  /** What was left in a line; empty when nothing was. */
  of(key: string): UnfinishedLine {
    return this.#lines.get(key) ?? Drafts.nothing;
  }

  /** Remember a line as it is left. */
  keep(key: string, line: UnfinishedLine): void {
    if (Drafts.isEmpty(line)) {
      this.#lines.delete(key);
    } else {
      this.#lines.set(key, line);
    }
  }

  /** The text left unfinished in a view, if any. */
  textOf(view: string): UnfinishedText | null {
    return this.#texts.get(view) ?? null;
  }

  /** Remember a view's text as it is written, or forget it for null. */
  keepText(view: string, text: UnfinishedText | null): void {
    if (text === null) {
      this.#texts.delete(view);
    } else {
      this.#texts.set(view, text);
    }
  }
  /** Whether nothing is typed in a line, its description, or its sub-tasks, or picked beside it. Emptying a task's own line is an edit. */
  static isEmpty(line: UnfinishedLine): boolean {
    return (
      line.opened === undefined &&
      line.text === "" &&
      (line.description ?? "") === "" &&
      Object.keys(line.picks ?? {}).length === 0 &&
      (line.subTasks ?? []).every((subTask) => subTask.trim() === "")
    );
  }

  /** Where the line of a task that is being edited as text is kept. */
  static taskKey(taskId: string): string {
    return `task-line/${taskId}`;
  }
}
