/** @file The title of a task as a box in its row: Enter or leaving it saves, and Escape puts it back (P1). */

import { InlineText, type Task } from "@waymark/core";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { TaskActions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { useFieldDraft } from "./FieldDraft.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { RowTyping } from "./row-work.ts";
import { useTitleCaret } from "./RowWork.tsx";

/** The box, with the caret where the title was pressed, or else at its end. */
export function RowTitle(props: {
  readonly task: Task;
  /** The key of the group the row is in. */
  readonly group: string;
}): ReactElement {
  const controller = useController();
  const { task, group } = props;
  // Shared with the title in the task's details: one of them is typed in at a time.
  const { draft, setDraft, settle } = useFieldDraft(`title/${task.id}`);
  const dropped = useRef(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // Only where it starts: pressing elsewhere in the box moves it by itself.
  const [caret] = useState(useTitleCaret() ?? -1);
  useEffect(() => {
    box.current?.focus();
    box.current?.setSelectionRange(caret, caret);
    box.current?.scrollIntoView({ block: "nearest" });
  }, [caret]);
  const save = (): void => {
    const title = draft?.trim() ?? "";
    const isKept =
      dropped.current ||
      title === "" ||
      title === task.title ||
      controller.run(
        new TaskActions(controller.context()).update(task, { title }),
        "Renamed task",
        { silent: true },
      );
    settle(isKept);
    controller.workOn(null);
  };
  return (
    <textarea
      className="row-title"
      aria-label={`Title of ${InlineText.plain(task.title)}`}
      ref={box}
      rows={1}
      value={draft ?? task.title}
      onChange={(event) => {
        setDraft(Drafts.oneLine(event.target.value));
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          (event.key !== "Enter" && event.key !== "Escape")
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        dropped.current = event.key === "Escape";
        event.currentTarget.blur();
        if (group === RowTyping.panel) {
          FocusReturns.soon(() => {
            RowTyping.focusInPanel(task.id);
          });
        }
      }}
    />
  );
}
