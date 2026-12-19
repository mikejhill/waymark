/** @file Text mode for a list: edit a project as text, or add pasted lines as tasks. */

import type { ReactElement } from "react";

import { parseTaskLine, type Project } from "@waymark/core";
import {
  inboxOf,
  projectNamed,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  acceptsTasks,
  applyListText,
  countOf,
  lineContextFor,
  listEntries,
  parseListText,
  resolveView,
  type ActionContext,
  type ListTarget,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import type { UnfinishedText } from "./drafts.js";
import { TextEditor } from "./text-editor.js";

/** Where new rows go for a view: its defaults, or the Inbox. */
function targetOf(view: ResolvedView, state: WorkspaceState): ListTarget {
  return {
    projectId: view.defaults.projectId ?? inboxOf(state)?.id ?? "",
    sectionId: view.defaults.sectionId,
    dueToday: view.defaults.due === "today",
    labels: view.defaults.labels,
  };
}

/** A project as text, in its own order and sections whatever the display options. */
export function textOfList(
  context: ActionContext,
  viewRef: ViewRef,
): UnfinishedText {
  const source = resolveView(context.state, viewRef, context.now);
  const entries = listEntries(source, context);
  return {
    kind: "edit",
    list: source.title,
    text: entries.map((entry) => entry.line).join("\n"),
    entries,
    target: targetOf(source, context.state),
    opened: context.state,
  };
}

/** Pasted lines to add to a view, or to the section they were pasted into. */
export function textToAdd(
  state: WorkspaceState,
  view: ResolvedView,
  text: string,
  sectionId: string | null,
): UnfinishedText {
  const usual = targetOf(view, state);
  return {
    kind: "add",
    list: view.title,
    text,
    entries: [],
    target: sectionId === null ? usual : { ...usual, sectionId },
    opened: state,
  };
}

/**
 * The name of a project that a new or changed line named when the text was begun, and that the
 * line would now miss, as the project was archived, deleted, or renamed meanwhile.
 */
function lostProject(
  context: ActionContext,
  { opened, entries, target }: UnfinishedText,
  text: string,
): string | null {
  const asShown = new Set(entries.map((entry) => entry.line.trim()));
  const named = (line: string, state: WorkspaceState): Project | null => {
    const { projectName } = parseTaskLine(
      line,
      lineContextFor(state, context.now, [], target.projectId),
    );
    return projectName === null
      ? null
      : (projectNamed(state, projectName, target.projectId) ?? null);
  };
  for (const line of parseListText(text)) {
    if (line.kind === "task" && !asShown.has(line.text)) {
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

/** The text mode for a view. */
export function ListText(props: {
  readonly unfinished: UnfinishedText;
  readonly onKeep: (unfinished: UnfinishedText) => void;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { unfinished } = props;
  const { list, target, entries } = unfinished;
  const editing = unfinished.kind === "edit";
  return (
    <TextEditor
      title={editing ? `Edit ${list} as Text` : "Add Tasks from Text"}
      initial={unfinished.text}
      saveLabel={(rows) => (editing ? "Save" : `Add ${countOf(rows)}`)}
      onKeep={(text) => {
        props.onKeep({ ...unfinished, text });
      }}
      onSave={(text) => {
        const change = applyListText(
          controller.context(),
          target,
          entries,
          text,
        );
        const context = controller.context();
        const closed =
          lostProject(context, unfinished, text) ??
          closedTo(context.state, change.commands);
        if (closed !== null) {
          controller.notify(
            `Not saved: a task would go to ${closed}, which takes no tasks now.`,
          );
          return false;
        }
        const label = editing
          ? `Edited ${list} as text`
          : `Added ${countOf(change.added)}`;
        return controller.run(change.commands, label);
      }}
      onClose={props.onClose}
    />
  );
}
