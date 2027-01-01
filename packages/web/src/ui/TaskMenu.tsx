/** @file The menu of a task, or of all the selected ones: what is done to it most, without opening it. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  BulkActions,
  EntityActions,
  FieldChoices,
  FocusActions,
  People,
  Routes,
  TaskActions,
  TrashContents,
  ViewContents,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { CompleteOn, DoneEarlierItem } from "./CompleteOn.tsx";
import { useController } from "./Controller.tsx";
import { PickList } from "./PickList.tsx";
import { PutOffDays } from "./put-off-days.ts";
import { RowTyping } from "./row-work.ts";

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
        {PutOffDays.from(controller.context()).map(({ text, change }) => (
          <Item
            key={text}
            text={text}
            onPress={() => {
              apply((context) =>
                new BulkActions(context).setDue(tasks, change),
              );
            }}
          />
        ))}
        {BulkActions.maySkip(tasks) ? (
          <Item
            text="Skip to next date"
            onPress={() => {
              apply((context) => new BulkActions(context).skip(tasks));
            }}
          />
        ) : null}
        {tasks.some((task) => task.due !== null) ? (
          <Item
            text="Remove date"
            onPress={() => {
              apply((context) =>
                new BulkActions(context).setDue(tasks, { kind: "none" }),
              );
            }}
          />
        ) : null}
      </div>
      <div className="menu-part">
        <div className="menu-row" role="group" aria-label="Priority">
          {FieldChoices.priorities.map((value) => (
            <button
              key={value}
              type="button"
              className={`priority-choice p${String(value)}`}
              aria-pressed={value === priority}
              aria-label={`Priority ${String(value)}`}
              title={`Priority ${String(value)}`}
              onClick={() => {
                apply((context) =>
                  new BulkActions(context).setPriority(tasks, value),
                );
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
              items={new FieldChoices(state)
                .projects()
                .map(({ id, name }) => [id, name])}
              chosen={projectId === null ? [] : [projectId]}
              onChoose={(id) => {
                apply((context) => new BulkActions(context).move(tasks, id));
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
    readonly onCompleteOn: () => void;
  },
): ReactElement {
  const controller = useController();
  const { task, state, close, editable, onCompleteOn } = props;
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
      <DoneEarlierItem
        tasks={[task]}
        editable={editable}
        onPress={onCompleteOn}
      />
      {new ViewContents(state).areTakenBy(task.projectId) ? (
        <>
          <Item
            text="Add sub-task"
            onPress={() => {
              close();
              RowTyping.addSubTask(controller, task);
            }}
          />
          {task.completedAt === null ? (
            <Item
              text="Add task below"
              onPress={() => {
                close();
                if (!RowTyping.addBelow(controller, task)) {
                  controller.notify("A task cannot be added below this one.");
                }
              }}
            />
          ) : null}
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
        </>
      ) : null}
      <a
        className="menu-item"
        href={Routes.hashOf({ kind: "history", of: "task", id: task.id })}
        onClick={close}
      >
        Audit trail
      </a>
    </div>
  );
}

/** The menu of tasks that are not in the trash. */
function LiveItems(props: TaskMenuProps): ReactElement {
  const controller = useController();
  const { tasks, state, close } = props;
  const [only, another] = tasks;
  const [completing, setCompleting] = useState(false);
  const onCompleteOn = (): void => {
    setCompleting(true);
  };
  const editable = tasks.every((task) =>
    new People(state).mayEdit(task.projectId),
  );
  const apply = (build: (context: ActionContext) => BulkResult): void => {
    const result = build(controller.context());
    close();
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
  };
  if (completing) {
    return <CompleteOn tasks={tasks} close={close} />;
  }
  return (
    <>
      {only !== undefined && another === undefined ? (
        <OneTask
          task={only}
          state={state}
          close={close}
          editable={editable}
          onCompleteOn={onCompleteOn}
        />
      ) : (
        <div className="menu-part">
          <p className="menu-heading">{String(tasks.length)} Selected</p>
          {editable ? (
            <Item
              text="Complete"
              onPress={() => {
                apply((context) => new BulkActions(context).complete(tasks));
              }}
            />
          ) : null}
          <DoneEarlierItem
            tasks={tasks}
            editable={editable}
            onPress={onCompleteOn}
          />
        </div>
      )}
      {tasks.some((task) => task.completedAt === null) ? (
        <div className="menu-part">
          <Item
            text={
              new FocusActions(controller.context()).holds(
                tasks.filter((task) => task.completedAt === null),
              )
                ? "Remove from today’s focus"
                : "Add to today’s focus"
            }
            onPress={() => {
              apply((context) => new BulkActions(context).toggleFocus(tasks));
            }}
          />
        </div>
      ) : null}
      {editable ? (
        <>
          <Changes {...props} apply={apply} />
          <div className="menu-part">
            <Item
              text="Delete"
              danger
              onPress={() => {
                apply((context) => new BulkActions(context).delete(tasks));
              }}
            />
          </div>
        </>
      ) : null}
    </>
  );
}

/** What can be done with a task in the trash, or nothing when it cannot come back. */
function RestoreItem(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly onPress: () => void;
}): ReactElement | null {
  const { task, onPress } = props;
  return new TrashContents(props.state).mayRestore({
    kind: "task",
    id: task.id,
  }) ? (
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
    <RestoreItem
      task={trashed}
      state={props.state}
      onPress={() => {
        close();
        controller.run(
          new EntityActions(controller.context()).restore("task", trashed.id),
          "Restored task",
        );
      }}
    />
  );
}
