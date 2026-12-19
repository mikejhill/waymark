/** @file One task in a list: checkbox, title, and the details that matter at a glance (P6). */

import type { ComponentProps, ReactElement } from "react";

import { parseIsoDate, type PlainDate, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  assigneeName,
  dateTextOf,
  restore,
  toggleComplete,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { useIsLeaving } from "./leaving.js";

/** The drag payload's type, so drops from other pages or apps are ignored. */
export const DRAG_TYPE = "application/x-waymark-task";

/** Task row settings. */
export interface TaskRowProps {
  readonly task: Task;
  readonly depth: number;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly selected: boolean;
  readonly marked: boolean;
  readonly showProject: boolean;
  readonly trashed: boolean;
  /** Show the drop marker above this row. */
  readonly dropBefore?: boolean;
  /** The drag payload (`taskId|groupKey`), or null when the row cannot be dragged. */
  readonly dragKey?: string | null;
  /** How many tasks a drag of this row takes along. */
  readonly dragCount?: number;
}

/** The checkbox that completes a task: a square with a faint check, outlined in the priority paint. */
export function Check(props: { readonly task: Task }): ReactElement | null {
  const controller = useController();
  const { task } = props;
  const leaving = useIsLeaving(task.id);
  if (task.uncompletable) {
    return <span className="check-spacer" aria-hidden="true" />;
  }
  const done = leaving || task.completedAt !== null;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`}
      className={`check p${String(task.priority)}`}
      onClick={(event) => {
        event.stopPropagation();
        if (leaving) {
          return;
        }
        controller.run(
          toggleComplete(controller.context(), task),
          done ? "Reopened task" : "Completed task",
        );
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 8.4 6.6 11.5 12.5 4.9" pathLength={1} />
      </svg>
    </button>
  );
}

/** How many comments a task has, as a meta part, or null for none. */
function commentCount(
  state: TaskRowProps["state"],
  taskId: string,
): ReactElement | null {
  const count = [...state.comment.values()].filter(
    (comment) => comment.taskId === taskId && comment.deletedAt === null,
  ).length;
  if (count === 0) {
    return null;
  }
  return (
    <span key="comments" className="comment-count">
      {count === 1 ? "1 Comment" : `${String(count)} Comments`}
    </span>
  );
}

/** How many reminders of its own an open task has, as a meta part, or null for none. */
function reminderCount(task: Task): ReactElement | null {
  const count = task.reminders?.length ?? 0;
  if (count === 0 || task.completedAt !== null) {
    return null;
  }
  return (
    <span key="reminders">
      {count === 1 ? "1 Reminder" : `${String(count)} Reminders`}
    </span>
  );
}

/** Who a task is for, as a meta part, or null for anyone. */
function assignee(
  state: TaskRowProps["state"],
  task: Task,
): ReactElement | null {
  const name = assigneeName(state, task);
  return name === null ? null : (
    <span key="assignee" className="assignee">
      +{name}
    </span>
  );
}

/** The small details line under the title. */
function Meta(props: TaskRowProps): ReactElement | null {
  const { task, state, today } = props;
  const dates = dateTextOf(state);
  const children = [...state.task.values()].filter(
    (child) => child.parentId === task.id && child.deletedAt === null,
  );
  const open = children.filter((child) => child.completedAt === null).length;
  const project = props.showProject
    ? state.project.get(task.projectId)
    : undefined;
  const due = task.due === null ? null : dates.due(task.due, today);
  const parts = [
    due === null ? null : (
      <span key="due" className={`due tone-${due.tone}`}>
        {due.text}
        {due.recurring ? " ↻" : ""}
      </span>
    ),
    task.deadline === null ? null : (
      <span key="deadline" className="deadline">
        Deadline {dates.label(parseIsoDate(task.deadline), today)}
      </span>
    ),
    children.length === 0 ? null : (
      <span key="subtasks">
        {String(children.length - open)}/{String(children.length)}
      </span>
    ),
    assignee(state, task),
    reminderCount(task),
    commentCount(state, task.id),
    ...task.labels.map((label) => (
      <span key={`@${label}`} className="label">
        @{label}
      </span>
    )),
    project === undefined ? null : (
      <span key="project" className="project-name">
        #{project.name}
      </span>
    ),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : <span className="task-meta">{parts}</span>;
}

/** The row's classes: priority, selection, marks, nesting, and the drop marker. */
function rowClass(props: TaskRowProps, leaving: boolean): string {
  const { task } = props;
  return `task prio-${String(task.priority)}${props.selected ? " selected" : ""}${props.marked ? " marked" : ""}${task.uncompletable ? " note" : ""}${leaving ? " done leaving" : task.completedAt === null ? "" : " done"}${props.depth > 0 ? " branch" : ""}${props.dropBefore === true ? " drop-before" : ""}`;
}

/** Show how many tasks a drag takes along, where the browser would show only one. */
export function showDragCount(transfer: DataTransfer, count: number): void {
  if (count < 2) {
    return;
  }
  const badge = document.createElement("div");
  badge.className = "drag-count";
  badge.textContent = `${String(count)} Tasks`;
  document.body.append(badge);
  transfer.setDragImage(badge, -8, -8);
  // The browser has taken its picture of it by the next task.
  setTimeout(() => {
    badge.remove();
  });
}

/** Props that make a row's body draggable, carrying its payload. */
function dragProps(
  dragKey: string | null,
  count: number,
): Pick<ComponentProps<"button">, "draggable" | "onDragStart"> {
  if (dragKey === null) {
    return {};
  }
  return {
    draggable: true,
    onDragStart: (event) => {
      event.dataTransfer.setData(DRAG_TYPE, dragKey);
      event.dataTransfer.effectAllowed = "move";
      showDragCount(event.dataTransfer, count);
    },
  };
}

/** A task row; clicking selects it and opens its details. */
export function TaskRow(props: TaskRowProps): ReactElement {
  const controller = useController();
  const { task } = props;
  const leaving = useIsLeaving(task.id);
  return (
    <li
      className={rowClass(props, leaving)}
      style={{ marginInlineStart: `${String(props.depth * 28)}px` }}
      data-task-id={task.id}
    >
      <span className="bar" aria-hidden="true" />
      {props.trashed ? (
        <span className="check-spacer" aria-hidden="true" />
      ) : (
        <Check task={task} />
      )}
      <button
        type="button"
        className="task-body"
        aria-current={props.selected}
        {...dragProps(props.dragKey ?? null, props.dragCount ?? 1)}
        onClick={(event) => {
          controller.selectTask(task.id);
          if (event.shiftKey || event.ctrlKey || event.metaKey) {
            controller.toggleMark(task.id);
          } else {
            controller.openTask(task.id);
          }
        }}
      >
        <span className="task-title">{task.title}</span>
        {task.description === "" ? null : (
          <span className="task-description">
            {task.description.split("\n")[0]}
          </span>
        )}
        <Meta {...props} />
        {props.marked ? (
          <span className="visually-hidden">, selected</span>
        ) : null}
        {task.priority < 4 ? (
          <span className="visually-hidden">
            , priority {String(task.priority)}
          </span>
        ) : null}
      </button>
      {props.trashed ? (
        <button
          type="button"
          className="quiet"
          onClick={(event) => {
            event.stopPropagation();
            controller.run(
              restore(controller.context(), "task", task.id),
              "Restored task",
            );
          }}
        >
          Restore
        </button>
      ) : null}
    </li>
  );
}
