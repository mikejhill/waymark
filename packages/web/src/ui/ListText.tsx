/** @file Text mode for a list: edit a project as text, or add pasted lines as tasks. */

import { useMemo, type ReactElement } from "react";

import { BulkActions, ListChanges, ListMarkup } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import type { UnfinishedText } from "./drafts.ts";
import { ListTexts } from "./list-texts.ts";
import { TextEditor } from "./TextEditor.tsx";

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
      ListTexts.entriesOf({
        kind,
        viewRef,
        opened,
        openedAt,
        list,
        target,
        text: null,
      }),
    [kind, viewRef, opened, openedAt, list, target],
  );
  const editing = kind === "edit";
  return (
    <TextEditor
      title={editing ? `Edit ${list} as Text` : "Add Tasks from Text"}
      initial={unfinished.text ?? ListMarkup.write(entries)}
      isNumbered={editing}
      review={(text) =>
        new ListChanges(controller.context()).apply(target, entries, text)
      }
      saveLabel={(rows) =>
        editing ? "Save" : `Add ${BulkActions.countOf(rows)}`
      }
      onKeep={(text) => {
        props.onKeep({ ...unfinished, text });
      }}
      onSave={(text) => {
        const context = controller.context();
        const { commands, edits } = new ListChanges(context).apply(
          target,
          entries,
          text,
        );
        const closed =
          ListTexts.lostProject(context, unfinished, entries, text) ??
          ListTexts.closedTo(context.state, commands);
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
          controller.run(commands, ListTexts.labelOf(editing, list, added))
        );
      }}
      onClose={props.onClose}
    />
  );
}
