/** @file What saving the text of a list would do. */

import { TaskLineParser, type Project } from "@waymark/core";
import { Lookup, type Command, type WorkspaceState } from "@waymark/sync";

import {
  BulkActions,
  ListEntries,
  ListMarkup,
  ViewContents,
  type ActionContext,
  type ListEntry,
} from "../workspace/index.ts";
import type { UnfinishedText } from "./drafts.ts";

/** What saving a text would do, and why it cannot be saved. */
export class ListTexts {
  /** What was in the list when its text was opened; nothing for lines to add. */
  static entriesOf({
    kind,
    viewRef,
    opened,
    openedAt,
  }: UnfinishedText): readonly ListEntry[] {
    return kind === "add"
      ? []
      : ListEntries.of(viewRef, { state: opened, now: openedAt });
  }

  /**
   * The name of a project that a new or changed line named when the text was begun, and that the
   * line would now miss, as the project was archived, deleted, or renamed meanwhile.
   */
  static lostProject(
    context: ActionContext,
    { opened, target }: UnfinishedText,
    entries: readonly ListEntry[],
    text: string,
  ): string | null {
    const asShown = new Set(
      entries.map((entry) => (entry.kind === "task" ? entry.text : "")),
    );
    const named = (line: string, state: WorkspaceState): Project | null => {
      const { projectName } = TaskLineParser.parse(
        line,
        ListEntries.rowContext({ ...context, state }, target.projectId, 0),
      );
      return projectName === null
        ? null
        : (new Lookup(state).projectNamed(projectName, target.projectId) ??
            null);
    };
    for (const line of ListMarkup.read(text).lines) {
      if (line.kind === "task" && line.depth === 0 && !asShown.has(line.text)) {
        const meant = named(line.text, opened);
        if (
          meant !== null &&
          named(line.text, context.state)?.id !== meant.id
        ) {
          return meant.name;
        }
      }
    }
    return null;
  }

  /** The name of a project that text would put a task in though it takes none, as it was archived meanwhile. */
  static closedTo(
    state: WorkspaceState,
    commands: readonly Command[],
  ): string | null {
    for (const command of commands) {
      const projectId = ListTexts.#destinationOf(state, command);
      if (
        projectId !== null &&
        !new ViewContents(state).areTakenBy(projectId)
      ) {
        return state.project.get(projectId)?.name ?? "a project that is gone";
      }
    }
    return null;
  }

  /** What to say of a text that was saved or added. */
  static labelOf(isEdit: boolean, list: string, added: number): string {
    return isEdit
      ? `Edited ${list} as text`
      : `Added ${BulkActions.countOf(added)}`;
  }

  /** The project a command puts a task in that was not there before, if it does. */
  static #destinationOf(
    state: WorkspaceState,
    command: Command,
  ): string | null {
    if (command.type !== "put" && command.type !== "update") {
      return null;
    }
    const { target } = command;
    if (target.kind !== "task") {
      return null;
    }
    if ("value" in target) {
      return target.value.projectId;
    }
    const { projectId } = target.changes;
    return projectId === undefined ||
      projectId === state.task.get(target.id)?.projectId
      ? null
      : projectId;
  }
}
