/** @file Text mode for a list: edit a project as text, or add pasted lines as tasks. */

import { useState, type ReactElement } from "react";

import { inboxOf, type WorkspaceState } from "@waymark/sync";

import {
  applyListText,
  countOf,
  listEntries,
  resolveView,
  type ActionContext,
  type ListEntry,
  type ListTarget,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { TextModeDialog } from "./text-mode-dialog.js";

/** What the text mode dialog is doing: editing the project shown, or adding pasted lines. */
export type TextMode =
  { readonly kind: "edit" } | { readonly kind: "add"; readonly text: string };

/** Where new rows go for a view: its defaults, or the Inbox. */
function targetOf(view: ResolvedView, state: WorkspaceState): ListTarget {
  return {
    projectId: view.defaults.projectId ?? inboxOf(state)?.id ?? "",
    sectionId: view.defaults.sectionId,
    dueToday: view.defaults.due === "today",
    labels: view.defaults.labels,
  };
}

/** The text mode dialog for a view. */
export function ListText(props: {
  readonly mode: TextMode;
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { mode, state, now } = props;
  const editing = mode.kind === "edit";
  // Text mode always shows the project's own order and sections, whatever the display options.
  const source = editing ? resolveView(state, props.viewRef, now) : props.view;
  const context: ActionContext = {
    state,
    now,
    newId: () => crypto.randomUUID(),
  };
  // The rows as they were when the text was opened: what others change meanwhile is not an edit.
  const [entries] = useState<readonly ListEntry[]>(() =>
    editing ? listEntries(source, context) : [],
  );
  const target = targetOf(source, state);
  return (
    <TextModeDialog
      title={editing ? `Edit ${source.title} as Text` : "Add Tasks from Text"}
      initial={
        editing ? entries.map((entry) => entry.line).join("\n") : mode.text
      }
      saveLabel={(rows) => (editing ? "Save" : `Add ${countOf(rows)}`)}
      onSave={(text) => {
        const change = applyListText(
          controller.context(),
          target,
          entries,
          text,
        );
        if (change.commands.length === 0) {
          return true;
        }
        const label = editing
          ? `Edited ${source.title} as text`
          : `Added ${countOf(change.added)}`;
        return controller.run(change.commands, label);
      }}
      onClose={props.onClose}
    />
  );
}
