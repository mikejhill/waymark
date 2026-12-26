/** @file Text mode for a list: edit a project as text, or add pasted lines as tasks. */

import { TaskLineParser, type Project } from "@waymark/core";
import { Lookup, type Command, type WorkspaceState } from "@waymark/sync";
import { useMemo, type ReactElement } from "react";

import {
  acceptsTasks,
  applyListText,
  countOf,
  listEntries,
  readList,
  rowContext,
  writeList,
  type ActionContext,
  type ListEntry,
} from "../workspace/index.ts";
import { useController } from "./controller.ts";
import type { UnfinishedText } from "./drafts.ts";
import { TextEditor } from "./text-editor.tsx";

/** What was in the list when its text was opened; nothing for lines to add. */
function entriesOf({
  kind,
  viewRef,
  opened,
  openedAt,
}: UnfinishedText): readonly ListEntry[] {
  return kind === "add"
    ? []
    : listEntries(viewRef, { state: opened, now: openedAt });
}

/**
 * The name of a project that a new or changed line named when the text was begun, and that the
 * line would now miss, as the project was archived, deleted, or renamed meanwhile.
 */
function lostProject(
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
      rowContext({ ...context, state }, target.projectId, 0),
    );
    return projectName === null
      ? null
      : (new Lookup(state).projectNamed(projectName, target.projectId) ?? null);
  };
  for (const line of readList(text).lines) {
    if (line.kind === "task" && line.depth === 0 && !asShown.has(line.text)) {
      const meant = named(line.text, opened);
      if (meant !== null && named(line.text, context.state)?.id !== meant.id) {
        return meant.name;
      }
    }
  }
  return null;
}

/** The name of a project that text would put a task in though it takes none, as it was archived meanwhile. */
function closedTo(
  state: WorkspaceState,
  commands: readonly Command[],
): string | null {
  for (const command of commands) {
    const projectId = destinationOf(state, command);
    if (projectId !== null && !acceptsTasks(state, projectId)) {
      return state.project.get(projectId)?.name ?? "a project that is gone";
    }
  }
  return null;
}

/** The project a command puts a task in that was not there before, if it does. */
function destinationOf(state: WorkspaceState, command: Command): string | null {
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

/** What to say of a text that was saved or added. */
function labelOf(isEdit: boolean, list: string, added: number): string {
  return isEdit ? `Edited ${list} as text` : `Added ${countOf(added)}`;
}

/** The text mode for a view. */
export function ListText(props: {
  readonly unfinished: UnfinishedText;
  readonly onKeep: (unfinished: UnfinishedText) => void;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { unfinished } = props;
  const { list, target, kind, viewRef, opened, openedAt } = unfinished;
  const entries = useMemo(
    () =>
      entriesOf({ kind, viewRef, opened, openedAt, list, target, text: null }),
    [kind, viewRef, opened, openedAt, list, target],
  );
  const editing = kind === "edit";
  return (
    <TextEditor
      title={editing ? `Edit ${list} as Text` : "Add Tasks from Text"}
      initial={unfinished.text ?? writeList(entries)}
      isNumbered={editing}
      review={(text) =>
        applyListText(controller.context(), target, entries, text)
      }
      saveLabel={(rows) => (editing ? "Save" : `Add ${countOf(rows)}`)}
      onKeep={(text) => {
        props.onKeep({ ...unfinished, text });
      }}
      onSave={(text) => {
        const context = controller.context();
        const { commands, edits } = applyListText(
          context,
          target,
          entries,
          text,
        );
        const closed =
          lostProject(context, unfinished, entries, text) ??
          closedTo(context.state, commands);
        if (closed !== null) {
          controller.notify(
            `Not saved: a task would go to ${closed}, which takes no tasks now.`,
          );
          return false;
        }
        const added = edits.filter(
          (edit) => edit.kind === "added" && edit.detail !== "section",
        ).length;
        return (
          commands.length === 0 ||
          controller.run(commands, labelOf(editing, list, added))
        );
      }}
      onClose={props.onClose}
    />
  );
}
