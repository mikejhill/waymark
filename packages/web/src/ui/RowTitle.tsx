/** @file The title of a task as a box in its row: Enter or leaving it saves, and Escape puts it back (P1). */

import type { Task } from "@waymark/core";
import { useEffect, useRef, type ReactElement } from "react";

import { TaskActions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { useFieldDraft } from "./FieldDraft.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { RowTyping } from "./row-work.ts";

/** The box, with the caret at the end of the title. */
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
  useEffect(() => {
    box.current?.focus();
    box.current?.setSelectionRange(-1, -1);
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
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
      aria-label={`Title of ${task.title}`}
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
