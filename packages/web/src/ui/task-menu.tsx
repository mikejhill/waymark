/** @file The menu of a task, or of all the selected ones: what is done to it most, without opening it. */

import { Dates, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  acceptsTasks,
  bulkComplete,
  bulkDelete,
  bulkDue,
  bulkMove,
  bulkPriority,
  TaskActions,
  hashOf,
  ReadingContexts,
  mayEdit,
  mayRestore,
  PRIORITIES,
  projectChoices,
  EntityActions,
  type ActionContext,
  type BulkResult,
  type DateChange,
} from "../workspace/index.ts";
import { useController } from "./controller.ts";
import { PickList } from "./pick-list.tsx";

/** Menu settings. */
interface TaskMenuProps {
  readonly tasks: readonly Task[];
  readonly state: WorkspaceState;
  readonly close: () => void;
}

/** One thing to do. */
function Item(props: {
  readonly text: string;
  readonly danger?: boolean;
  readonly onPress: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className={props.danger === true ? "menu-item danger" : "menu-item"}
      onClick={props.onPress}
    >
      {props.text}
    </button>
  );
}

/** The days a task is most often put off to. */
function daysFrom(context: ActionContext): readonly [string, DateChange][] {
  const today = new ReadingContexts(context.state).localDate(context.now);
  const day = (away: number): DateChange => ({
    kind: "day",
    date: Dates.format(Dates.addDays(today, away)),
  });
  return [
    ["Do today", day(0)],
    ["Do tomorrow", day(1)],
    ["Do in a week", day(7)],
  ];
}

/** Change when tasks are due, how much they matter, and where they are. */
function Changes(
  props: TaskMenuProps & {
    readonly apply: (build: (context: ActionContext) => BulkResult) => void;
  },
): ReactElement {
  const controller = useController();
  const { tasks, state, apply } = props;
  const [first] = tasks;
  const [moving, setMoving] = useState(false);
  const same = <T,>(of: (task: Task) => T): T | null =>
    first !== undefined && tasks.every((task) => of(task) === of(first))
      ? of(first)
      : null;
  const priority = same((task) => task.priority);
  const projectId = same((task) => task.projectId);
  return (
    <>
      <div className="menu-part">
        {daysFrom(controller.context()).map(([text, change]) => (
          <Item
            key={text}
            text={text}
            onPress={() => {
              apply((context) => bulkDue(context, tasks, change));
            }}
          />
        ))}
        {tasks.some((task) => task.due !== null) ? (
          <Item
            text="Remove date"
            onPress={() => {
              apply((context) => bulkDue(context, tasks, { kind: "none" }));
            }}
          />
        ) : null}
      </div>
      <div className="menu-part">
        <div className="menu-row" role="group" aria-label="Priority">
          {PRIORITIES.map((value) => (
            <button
              key={value}
              type="button"
              className={`priority-choice p${String(value)}`}
              aria-pressed={value === priority}
              aria-label={`Priority ${String(value)}`}
              title={`Priority ${String(value)}`}
              onClick={() => {
                apply((context) => bulkPriority(context, tasks, value));
              }}
            >
              P{value}
            </button>
          ))}
        </div>
        {moving ? (
          <div role="group" aria-label="Project">
            <PickList
              label="Find a Project"
              items={projectChoices(state).map(({ id, name }) => [id, name])}
              chosen={projectId === null ? [] : [projectId]}
              onChoose={(id) => {
                apply((context) => bulkMove(context, tasks, id));
              }}
            />
          </div>
        ) : (
          <Item
            text="Move to…"
            onPress={() => {
              setMoving(true);
            }}
          />
        )}
      </div>
    </>
  );
}

/** What only makes sense for one task. */
function OneTask(
  props: Omit<TaskMenuProps, "tasks"> & {
    readonly task: Task;
    readonly editable: boolean;
  },
): ReactElement {
  const controller = useController();
  const { task, state, close, editable } = props;
  return (
    <div className="menu-part">
      <Item
        text="Open"
        onPress={() => {
          close();
          controller.openTask(task.id);
        }}
      />
      {editable && !task.uncompletable ? (
        <Item
          text={task.completedAt === null ? "Complete" : "Reopen"}
          onPress={() => {
            close();
            controller.run(
              new TaskActions(controller.context()).toggleComplete(task),
              task.completedAt === null ? "Completed task" : "Reopened task",
            );
          }}
        />
      ) : null}
      {acceptsTasks(state, task.projectId) ? (
        <Item
          text="Duplicate"
          onPress={() => {
            close();
            controller.run(
              new TaskActions(controller.context()).duplicate(task),
              "Duplicated task",
            );
          }}
        />
      ) : null}
      <a
        className="menu-item"
        href={hashOf({ kind: "history", of: "task", id: task.id })}
        onClick={close}
      >
        History
      </a>
    </div>
  );
}

/** The menu of tasks that are not in the trash. */
function LiveItems(props: TaskMenuProps): ReactElement {
  const controller = useController();
  const { tasks, state, close } = props;
  const [only, another] = tasks;
  const editable = tasks.every((task) => mayEdit(state, task.projectId));
  const apply = (build: (context: ActionContext) => BulkResult): void => {
    const result = build(controller.context());
    close();
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
  };
  return (
    <>
      {only !== undefined && another === undefined ? (
        <OneTask task={only} state={state} close={close} editable={editable} />
      ) : (
        <div className="menu-part">
          <p className="menu-heading">{String(tasks.length)} Selected</p>
          {editable ? (
            <Item
              text="Complete"
              onPress={() => {
                apply((context) => bulkComplete(context, tasks));
              }}
            />
          ) : null}
        </div>
      )}
      {editable ? (
        <>
          <Changes {...props} apply={apply} />
          <div className="menu-part">
            <Item
              text="Delete"
              danger
              onPress={() => {
                apply((context) => bulkDelete(context, tasks));
              }}
            />
          </div>
        </>
      ) : null}
    </>
  );
}

/** What can be done with a task in the trash, or null when nothing can. */
function restoreItem(
  props: TaskMenuProps,
  onPress: () => void,
): ReactElement | null {
  const [task] = props.tasks;
  return task !== undefined &&
    mayRestore(props.state, { kind: "task", id: task.id }) ? (
    <Item text="Restore" onPress={onPress} />
  ) : null;
}

/** The menu of one task, or of several selected ones. */
export function TaskMenu(props: TaskMenuProps): ReactElement | null {
  const controller = useController();
  const { tasks, close } = props;
  const trashed = tasks.find((task) => task.deletedAt !== null);
  return trashed === undefined ? (
    <LiveItems {...props} />
  ) : (
    restoreItem(props, () => {
      close();
      controller.run(
        new EntityActions(controller.context()).restore("task", trashed.id),
        "Restored task",
      );
    })
  );
}
