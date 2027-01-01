/** @file What the menu of an open task holds. */

import type { Task } from "@waymark/core";
import { useState, type ReactElement } from "react";

import {
  BulkActions,
  EntityActions,
  FocusActions,
  MoveActions,
  Routes,
  TaskActions,
  type BulkResult,
} from "../workspace/index.ts";
import { CompleteOn, DoneEarlierItem } from "./CompleteOn.tsx";
import { useController } from "./Controller.tsx";
import { Phone } from "./phone.ts";

/** What a day has to do with the task: whether to focus on it, and passing over one of its dates. */
function DayItems(props: {
  readonly task: Task;
  readonly editable: boolean;
  readonly close: () => void;
}): ReactElement {
  const controller = useController();
  const { task, editable, close } = props;
  const run = (build: (actions: BulkActions) => BulkResult): void => {
    const result = build(new BulkActions(controller.context()));
    close();
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
  };
  const isOpen = task.deletedAt === null && task.completedAt === null;
  const isFocused = new FocusActions(controller.context()).holds([task]);
  return (
    <>
      {isOpen ? (
        <button
          type="button"
          className="menu-item"
          title="Key: F"
          onClick={() => {
            run((actions) => actions.toggleFocus([task]));
          }}
        >
          {isFocused ? "Remove from today’s focus" : "Add to today’s focus"}
        </button>
      ) : null}
      {isOpen && editable && (task.due?.recurrence ?? null) !== null ? (
        <button
          type="button"
          className="menu-item"
          title="Move to the next date without completing it"
          onClick={() => {
            run((actions) => actions.skip([task]));
          }}
        >
          Skip to next date
        </button>
      ) : null}
    </>
  );
}

/** What the menu of an open task is about. */
export interface PanelMenuProps {
  readonly task: Task;
  readonly onClose: () => void;
  readonly editable: boolean;
  /** Whether the task's project takes new tasks, which a copy is. */
  readonly accepts: boolean;
  readonly onEditText: () => void;
}

/** What can be done with the whole task, deleting it last. */
export function PanelItems(
  props: PanelMenuProps & { readonly close: () => void },
): ReactElement {
  const controller = useController();
  const { task, editable, accepts, close, onClose, onEditText } = props;
  const [completing, setCompleting] = useState(false);
  const item = (text: string, work: () => void, tip?: string): ReactElement => (
    <button
      type="button"
      title={tip}
      className="menu-item"
      onClick={() => {
        close();
        work();
      }}
    >
      {text}
    </button>
  );
  const trail = Routes.hashOf({ kind: "history", of: "task", id: task.id });
  if (completing) {
    return <CompleteOn tasks={[task]} close={close} />;
  }
  return (
    <>
      <div className="menu-part">
        <DayItems task={task} editable={editable} close={close} />
        <DoneEarlierItem
          tasks={[task]}
          editable={editable}
          onPress={() => {
            setCompleting(true);
          }}
        />
        {accepts ? item("Edit as text", onEditText) : null}
        {accepts
          ? item("Duplicate", () => {
              controller.run(
                new TaskActions(controller.context()).duplicate(task),
                "Duplicated task",
              );
            })
          : null}
        {editable && task.parentId !== null
          ? item("Move out of its parent task", () => {
              controller.run(
                new MoveActions(controller.context()).outdent(task),
                "Moved out of the parent task",
              );
            })
          : null}
        {editable
          ? item(
              task.uncompletable ? "Turn into a task" : "Turn into a note",
              () => {
                controller.run(
                  new TaskActions(controller.context()).update(task, {
                    uncompletable: !task.uncompletable,
                  }),
                  task.uncompletable
                    ? "Turned into a task"
                    : "Turned into a note",
                );
              },
              task.uncompletable
                ? "A task has a checkbox and can be completed."
                : "A note has no checkbox. Use one for a heading, an address, or anything else that is never done.",
            )
          : null}
        <a
          className="menu-item"
          onClick={() => {
            close();
            // Opened over its trail, it only has to go.
            if (Phone.isNarrow() && window.location.hash === trail) {
              onClose();
            }
          }}
          href={trail}
        >
          Audit trail
        </a>
      </div>
      {editable ? (
        <div className="menu-part">
          {item("Delete", () => {
            if (
              controller.run(
                new EntityActions(controller.context()).trash("task", task.id),
                "Deleted task",
              )
            ) {
              onClose();
            }
          })}
        </div>
      ) : null}
    </>
  );
}
