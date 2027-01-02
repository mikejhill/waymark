/** @file One task in a list: checkbox, title, and the details that matter at a glance (P6). */

import { Dates, InlineText, type PlainDate, type Task } from "@waymark/core";
import { FocusMarks, type WorkspaceState } from "@waymark/sync";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import {
  DateFormats,
  EntityActions,
  FoldActions,
  OverdueLists,
  People,
  PlainMarkdown,
  Preferences,
  Tallies,
  TaskActions,
  TrashContents,
  ViewContents,
  type SwipeAction,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { FoldMark, Icon, type IconName } from "./Icons.tsx";
import { useIsLeaving } from "./Leaving.tsx";
import { ProjectMark } from "./PlaceMarks.tsx";
import { RowSwipes } from "./row-swipes.ts";
import { RowTyping } from "./row-work.ts";
import { RowTitle } from "./RowTitle.tsx";
import { useIsTitleTyped } from "./RowWork.tsx";
import { useTaskTouch, type SwipeSide, type TaskTouch } from "./TaskTouch.tsx";
import { TitleText } from "./TitleText.tsx";

/** The drag payload's type, so drops from other pages or apps are ignored. */
export const DRAG_TYPE = "application/x-waymark-task";

/** Task row settings. */
export interface TaskRowProps {
  readonly task: Task;
  readonly depth: number;
  /** Whether its sub-tasks follow it in the list, to hide or show. */
  readonly isParent?: boolean;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  /** The key of the group it is in, which tells it from the same task's row in another. */
  readonly group: string;
  readonly selected: boolean;
  readonly marked: boolean;
  /** Whether a finger can select the row; not where selected rows are not shown. */
  readonly selectable?: boolean;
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
export function Check(props: {
  readonly task: Task;
  /** Whether Tab stops at it: not in a list, where a key completes the task the keys are on. */
  readonly tabbable?: boolean;
}): ReactElement | null {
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
      tabIndex={props.tabbable === true ? undefined : -1}
      aria-checked={done}
      aria-label={`${done ? "Reopen" : "Complete"} ${InlineText.plain(task.title)}`}
      className={`check p${String(task.priority)}`}
      onClick={(event) => {
        event.stopPropagation();
        if (leaving) {
          return;
        }
        controller.run(
          new TaskActions(controller.context()).toggleComplete(task),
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

/** The button that hides a task's sub-tasks, for the reader alone; none for a task without them. */
export function TaskFold(props: {
  readonly task: Task;
  readonly isParent: boolean | undefined;
}): ReactElement | null {
  const controller = useController();
  if (props.isParent !== true) {
    return null;
  }
  const { id, title, collapsed } = props.task;
  return (
    <button
      type="button"
      className="icon-button task-fold"
      // The arrow keys do it for the task they are at.
      tabIndex={-1}
      aria-expanded={!collapsed}
      aria-label={`Show Sub-Tasks of ${title}`}
      title={collapsed ? "Show Sub-Tasks" : "Hide Sub-Tasks"}
      onClick={(event) => {
        event.stopPropagation();
        controller.run(
          new FoldActions(controller.context()).foldTask(id, !collapsed),
          null,
        );
      }}
    >
      <FoldMark folded={collapsed} />
    </button>
  );
}

/** One detail under a title: an icon that says what it is, words for those who do not see it, and its value. */
function Fact(props: {
  readonly icon: IconName;
  /** What it says in full, when pointed at. */
  readonly tip: string;
  readonly className?: string;
  readonly before?: string;
  readonly after?: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <span className={`fact ${props.className ?? ""}`.trim()} title={props.tip}>
      <Icon name={props.icon} />
      {props.before === undefined ? null : (
        <span className="visually-hidden">{props.before}</span>
      )}
      {props.children}
      {props.after === undefined ? null : (
        <span className="visually-hidden">{props.after}</span>
      )}
    </span>
  );
}

/** The details of a task that a row counts or names; null for what there is nothing to say of. */
class RowFacts {
  /** That a task is in the focus of today, or null when it is not. */
  static focus(
    state: TaskRowProps["state"],
    task: Task,
    today: PlainDate,
  ): ReactElement | null {
    return new FocusMarks(state, today).has(task) ? (
      <Fact key="focus" className="focus" icon="target" tip="In today’s focus">
        Focus
      </Fact>
    ) : null;
  }

  /** When a task is planned, how late that is, and whether it repeats; null without a date. */
  static due(
    state: TaskRowProps["state"],
    task: Task,
    today: PlainDate,
  ): ReactElement | null {
    if (task.due === null) {
      return null;
    }
    const due = DateFormats.textOf(state).due(task.due, today);
    return (
      <Fact
        key="due"
        className={`due tone-${due.tone}`}
        icon="calendar"
        tip={due.recurring ? "Date, which repeats" : "Date"}
      >
        {due.text}
        {RowFacts.#late(task, task.due.date, today)}
        {due.recurring ? (
          <>
            <span className="visually-hidden"> Repeats</span>
            <Icon name="repeat" />
          </>
        ) : null}
      </Fact>
    );
  }

  /** By when a task must be done, and how long that has passed; null without a deadline. */
  static deadline(
    state: TaskRowProps["state"],
    task: Task,
    today: PlainDate,
  ): ReactElement | null {
    if (task.deadline === null) {
      return null;
    }
    const away = Dates.daysBetween(today, Dates.parse(task.deadline));
    const tone =
      task.completedAt !== null || away > 0
        ? ""
        : away < 0
          ? " tone-overdue"
          : " tone-today";
    return (
      <Fact
        key="deadline"
        className={`deadline${tone}`}
        icon="hourglass"
        tip="Deadline"
        before="Deadline "
      >
        {DateFormats.textOf(state).label(Dates.parse(task.deadline), today)}
        {RowFacts.#late(task, task.deadline, today)}
      </Fact>
    );
  }

  /** How late a day is, after it: ", 12 days late". */
  static #late(
    task: Task,
    date: string,
    today: PlainDate,
  ): ReactElement | null {
    const text =
      task.completedAt === null ? OverdueLists.lateness(date, today) : null;
    return text === null ? null : <span className="lateness">, {text}</span>;
  }

  /** How many comments a task has, as a meta part, or null for none. */
  static comments(
    state: TaskRowProps["state"],
    taskId: string,
  ): ReactElement | null {
    const count = new Tallies(state).commentCount(taskId);
    if (count === 0) {
      return null;
    }
    return (
      <Fact
        key="comments"
        className="comment-count"
        icon="comment"
        tip={count === 1 ? "1 comment" : `${String(count)} comments`}
        after={count === 1 ? " Comment" : " Comments"}
      >
        {String(count)}
      </Fact>
    );
  }

  /** How many reminders of its own an open task has, as a meta part, or null for none. */
  static reminders(task: Task): ReactElement | null {
    const count = task.reminders?.length ?? 0;
    if (count === 0 || task.completedAt !== null) {
      return null;
    }
    return (
      <Fact
        key="reminders"
        icon="bell"
        tip={count === 1 ? "1 reminder" : `${String(count)} reminders`}
        after={count === 1 ? " Reminder" : " Reminders"}
      >
        {String(count)}
      </Fact>
    );
  }

  /** Who a task is for, as a meta part, or null for anyone. */
  static assignee(
    state: TaskRowProps["state"],
    task: Task,
  ): ReactElement | null {
    const name = new People(state).assigneeName(task);
    return name === null ? null : (
      <Fact
        key="assignee"
        className="assignee"
        icon="person"
        tip={`Assigned to ${name}`}
        before="Assignee "
      >
        {name}
      </Fact>
    );
  }
}

/** The small details line under the title. */
function Meta(props: TaskRowProps): ReactElement | null {
  const { task, state, today } = props;
  const subTasks = new Tallies(state).subTaskCount(task.id);
  // A sub-task is in the project of the task it is under.
  const project =
    props.showProject && props.depth === 0
      ? state.project.get(task.projectId)
      : undefined;
  const parts = [
    // Its own group says it already.
    props.group === "focus" ? null : RowFacts.focus(state, task, today),
    RowFacts.due(state, task, today),
    RowFacts.deadline(state, task, today),
    subTasks.all === 0 ? null : (
      <Fact
        key="subtasks"
        icon="steps"
        tip="Sub-tasks done"
        before="Sub-Tasks "
      >
        {String(subTasks.done)}/{String(subTasks.all)}
      </Fact>
    ),
    RowFacts.assignee(state, task),
    RowFacts.reminders(task),
    RowFacts.comments(state, task.id),
    ...task.labels.map((label) => (
      <span key={`@${label}`} className="label">
        @{label}
      </span>
    )),
    project === undefined ? null : (
      <span
        key="project"
        className="fact project-name"
        title={`In ${project.name}`}
      >
        <ProjectMark id={project.id} state={state} />
        <span className="visually-hidden">Project </span>
        {project.name}
      </span>
    ),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : <span className="task-meta">{parts}</span>;
}

/** What a row says under the title. */
function RowDetails(props: TaskRowProps): ReactElement {
  const { description } = props.task;
  return (
    <>
      {description === "" ? null : (
        <span className="task-description">
          {PlainMarkdown.firstLine(description)}
        </span>
      )}
      <Meta {...props} />
    </>
  );
}

/** The button of the highlighted task that adds a sub-task to it, for a mouse; a finger holds the row or swipes it. */
export function AddSubTask(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
  /** The group whose row it is in. */
  readonly group: string;
  /** Whether a finger can press it too, as on a task that has sub-tasks. */
  readonly touch?: boolean;
}): ReactElement | null {
  const controller = useController();
  const { task, state } = props;
  return task.completedAt === null &&
    new ViewContents(state).areTakenBy(task.projectId) ? (
    <button
      type="button"
      className={`icon-button row-add${props.touch === true ? " touch" : ""}`}
      // A key does it for the task the keys are at.
      tabIndex={-1}
      aria-label={`Add Sub-Task to ${InlineText.plain(task.title)}`}
      title="Add Sub-Task. Key: Shift Q"
      onClick={(event) => {
        event.stopPropagation();
        RowTyping.addSubTask(controller, task, props.group);
      }}
    >
      <Icon name="plus" />
    </button>
  ) : null;
}

/** The plus of a row: for a mouse, it shows on the highlighted one and the one under the pointer, but takes its room in all. */
function RowAdd(props: TaskRowProps): ReactElement | null {
  const isParent = props.isParent === true;
  return !props.trashed && props.group !== RowTyping.panel ? (
    <AddSubTask
      task={props.task}
      state={props.state}
      group={props.group}
      touch={isParent}
    />
  ) : null;
}

/** How a row looks. */
export class RowLook {
  /** The room before a row, by how deep it is under others. */
  static indent(depth: number): { readonly marginInlineStart: string } {
    return { marginInlineStart: `${String(depth * 28)}px` };
  }

  /** The row's classes: priority, selection, marks, nesting, and the drop marker. */
  static classOf(props: TaskRowProps, leaving: boolean): string {
    const { task } = props;
    return `task prio-${String(task.priority)}${props.selected ? " selected" : ""}${props.marked ? " marked" : ""}${task.uncompletable ? " note" : ""}${leaving ? " done leaving" : task.completedAt === null ? "" : " done"}${props.depth > 0 ? " branch" : ""}${props.dropBefore === true ? " drop-before" : ""}`;
  }
}

/** Drags rows. */
export class RowDrags {
  /** Show how many tasks a drag takes along, where the browser would show only one. */
  static showCount(transfer: DataTransfer, count: number): void {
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
  static props(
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
        RowDrags.showCount(event.dataTransfer, count);
      },
    };
  }
}

/** A finger on the row: what it swipes and holds, and how the row shows it. */
function useRowTouch(
  props: TaskRowProps,
  leaving: boolean,
): {
  readonly touch: TaskTouch;
  readonly className: string;
  readonly label: string | undefined;
} {
  const controller = useController();
  const { task } = props;
  const chosen = new Preferences(props.state).swipes();
  const actions: Readonly<Record<SwipeSide, SwipeAction>> = {
    right: RowSwipes.actionFor(props, chosen.right),
    left: RowSwipes.actionFor(props, chosen.left),
  };
  const touch = useTaskTouch(
    (side) => actions[side] !== "none" && !leaving,
    (side) => {
      RowSwipes.run(controller, task, actions[side]);
    },
    () => {
      if (props.trashed || props.selectable === false) {
        return;
      }
      controller.selectTask(task.id);
      controller.toggleMark(task.id);
    },
  );
  const side = touch.rowProps["data-swipe-side"];
  if (side === undefined) {
    return { touch, className: "", label: undefined };
  }
  return {
    touch,
    className: ` swiping${touch.armed ? " armed" : ""}`,
    label: RowSwipes.nameOf(task, actions[side]),
  };
}

/** Opens the details of a task, as a press on its title edits that. */
export function OpenDetails(props: { readonly task: Task }): ReactElement {
  const controller = useController();
  const { id, title } = props.task;
  return (
    <button
      type="button"
      className="icon-button open-details"
      // A key does it for the task the keys are at.
      tabIndex={-1}
      aria-label={`Open ${InlineText.plain(title)}`}
      title="Open details. Key: O"
      onClick={(event) => {
        event.stopPropagation();
        // Or Enter would press it again once the details are closed.
        event.currentTarget.blur();
        controller.openTask(id);
      }}
    >
      <Icon name="right" />
    </button>
  );
}

/** What a row says, as a button that edits its title, or opens the task for a finger. */
function Body(
  props: TaskRowProps & { readonly touch: TaskTouch },
): ReactElement {
  const controller = useController();
  const { task, touch } = props;
  return (
    <button
      type="button"
      className="task-body"
      aria-current={props.selected}
      {...(RowSwipes.isMouse()
        ? RowDrags.props(props.dragKey ?? null, props.dragCount ?? 1)
        : {})}
      onClick={(event) => {
        controller.selectTask(task.id);
        // With tasks selected, a tap of a finger adds or takes out another.
        const adding =
          props.selectable !== false &&
          (event.shiftKey ||
            event.ctrlKey ||
            event.metaKey ||
            (touch.byTouch(event) && controller.marking()));
        if (adding) {
          controller.toggleMark(task.id);
        } else {
          RowTyping.press(controller, task, props.group, {
            event: event.nativeEvent,
            isTap: touch.byTouch(event),
          });
        }
      }}
    >
      <span className="task-title">
        <TitleText text={task.title} />
      </span>
      <RowDetails {...props} />
      {props.marked ? (
        <span className="visually-hidden">, selected</span>
      ) : null}
      {task.priority < 4 ? (
        <span className="visually-hidden">
          , priority {String(task.priority)}
        </span>
      ) : null}
    </button>
  );
}

/** Brings a deleted task back, for those who may. */
function Restore(
  props: Pick<TaskRowProps, "task" | "state">,
): ReactElement | null {
  const controller = useController();
  const { task, state } = props;
  return new TrashContents(state).mayRestore({ kind: "task", id: task.id }) ? (
    <button
      type="button"
      className="quiet restore"
      onClick={(event) => {
        event.stopPropagation();
        controller.run(
          new EntityActions(controller.context()).restore("task", task.id),
          "Restored task",
        );
      }}
    >
      Restore
    </button>
  ) : null;
}

/** A task row; clicking selects it and edits its title, and a finger can tap it open, swipe it, or hold it. */
export function TaskRow(props: TaskRowProps): ReactElement {
  const { task } = props;
  const leaving = useIsLeaving(task.id);
  const isTyped = useIsTitleTyped(task.id, props.group);
  const { touch, className, label } = useRowTouch(props, leaving);
  return (
    <li
      className={`${RowLook.classOf(props, leaving)}${className}`}
      {...touch.rowProps}
      style={{
        ...RowLook.indent(props.depth),
        ...touch.rowProps.style,
      }}
      data-swipe-label={label}
      data-task-id={task.id}
      data-in={props.group}
      // Before the checkbox or the body sees it: the end of a swipe or a hold is not a tap.
      onClickCapture={(event) => {
        if (touch.takesClick(event)) {
          event.stopPropagation();
          event.preventDefault();
        }
      }}
    >
      <span className="bar" aria-hidden="true" />
      {props.trashed ? (
        <span className="check-spacer" aria-hidden="true" />
      ) : (
        <Check task={task} />
      )}
      {isTyped ? (
        <div className="task-body">
          <RowTitle task={task} group={props.group} />
          <RowDetails {...props} />
        </div>
      ) : (
        <Body {...props} touch={touch} />
      )}
      <RowAdd {...props} />
      <OpenDetails task={task} />
      <TaskFold task={task} isParent={props.isParent} />
      {props.trashed ? <Restore task={task} state={props.state} /> : null}
    </li>
  );
}
