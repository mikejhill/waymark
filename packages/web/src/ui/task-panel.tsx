/** @file The task panel: edit a task as one line, add notes and sub-tasks, complete or delete it (P4, P8). */

import { useMemo, useState, type ReactElement } from "react";

import type { Task } from "@waymark/core";
import { membersOf, type WorkspaceState } from "@waymark/sync";

import {
  hashOf,
  addTask,
  assign,
  editTaskLine,
  lineContextFor,
  localDate,
  mayEdit,
  taskLineOf,
  duplicateTask,
  toggleComplete,
  trash,
  updateTask,
  type AddDefaults,
} from "../workspace/index.js";
import { CaptureLine } from "./capture-line.js";
import { Comments } from "./comments.js";
import { useController } from "./controller.js";
import { TaskRow } from "./task-row.js";

/** Task panel settings. */
export interface TaskPanelProps {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onClose: () => void;
}

const SUBTASK_DEFAULTS: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** Complete, duplicate, history, and delete buttons. */
function PanelActions(props: TaskPanelProps): ReactElement {
  const controller = useController();
  const { task } = props;
  const done = task.completedAt !== null;
  const editable =
    task.deletedAt === null && mayEdit(props.state, task.projectId);
  return (
    <div className="panel-actions">
      {task.uncompletable || !editable ? null : (
        <button
          type="button"
          className="primary"
          onClick={() => {
            controller.run(
              toggleComplete(controller.context(), task),
              done ? "Reopened task" : "Completed task",
            );
          }}
        >
          {done ? "Reopen" : "Complete"}
        </button>
      )}
      {editable ? (
        <button
          type="button"
          onClick={() => {
            controller.run(
              duplicateTask(controller.context(), task),
              "Duplicated task",
            );
          }}
        >
          Duplicate
        </button>
      ) : null}
      <a
        className="button"
        href={hashOf({ kind: "history", of: "task", id: task.id })}
      >
        History
      </a>
      {editable ? (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (
              controller.run(
                trash(controller.context(), "task", task.id),
                "Deleted task",
              )
            ) {
              props.onClose();
            }
          }}
        >
          Delete
        </button>
      ) : null}
    </div>
  );
}

/** Who the task is for; shown only in a shared project. */
function Assignee(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { task } = props;
  const members = membersOf(props.state, task.projectId);
  if (members.length === 0) {
    return null;
  }
  return (
    <label className="field">
      <span>Assignee</span>
      <select
        value={task.assigneeId ?? ""}
        disabled={!mayEdit(props.state, task.projectId)}
        onChange={(event) => {
          const userId = event.target.value;
          controller.run(
            assign(controller.context(), task, userId === "" ? null : userId),
            "Changed assignee",
          );
        }}
      >
        <option value="">Anyone</option>
        {members.map((member) => (
          <option key={member.id} value={member.userId}>
            {member.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The task as one line: a box that edits it, or plain text for someone who may not. */
function TaskLine(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement {
  const controller = useController();
  const { task, state, now } = props;
  const context = useMemo(
    () => lineContextFor(state, now, [], null, undefined, task.projectId),
    [state, now, task.projectId],
  );
  const line = taskLineOf(task, state, context);
  if (!mayEdit(state, task.projectId)) {
    return <p className="panel-line">{line}</p>;
  }
  return (
    <>
      <CaptureLine
        key={task.id}
        context={context}
        label="Task Line"
        placeholder="Task title and details"
        initial={line}
        onSubmit={(draft) => {
          controller.run(
            editTaskLine(controller.context(), task, draft),
            "Edited task",
          );
          return false;
        }}
      />
      <p className="hint">
        Edit the whole line and press Enter. Dates, #projects, @labels, and
        p1–p4 work here too, and !30m or !tomorrow 9am sets a reminder.
        {state.member.size === 0
          ? null
          : " In a shared project, +name assigns the task."}
      </p>
    </>
  );
}

/** The description, saved on leaving the field. Until it is edited it follows other devices. */
function Description(props: {
  readonly task: Task;
  readonly editable: boolean;
}): ReactElement {
  const controller = useController();
  const { task } = props;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>Description</span>
      <textarea
        value={draft ?? task.description}
        rows={4}
        readOnly={!props.editable}
        placeholder="Notes, links, and context"
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={() => {
          const saved =
            draft === null ||
            draft === task.description ||
            controller.run(
              updateTask(controller.context(), task, { description: draft }),
              "Edited description",
            );
          if (saved) {
            setDraft(null);
          }
        }}
      />
    </label>
  );
}

/** The panel for one task. */
export function TaskPanel(props: TaskPanelProps): ReactElement {
  const controller = useController();
  const { task, state, now } = props;
  const context = useMemo(
    () => ({
      ...lineContextFor(state, now, [], task.projectId),
      // A sub-task goes where its task is, so a place named in its line is only text.
      projects: [],
      sections: new Map<string, readonly string[]>(),
    }),
    [state, now, task.projectId],
  );
  const editable = mayEdit(state, task.projectId);
  const children = [...state.task.values()].filter(
    (child) => child.parentId === task.id && child.deletedAt === null,
  );
  return (
    <aside className="panel" aria-label="Task Details">
      <div className="panel-head">
        <h2>Task Details</h2>
        <button type="button" className="quiet small" onClick={props.onClose}>
          Close
        </button>
      </div>
      <TaskLine task={task} state={state} now={now} />
      <Assignee task={task} state={state} />
      <Description key={task.id} task={task} editable={editable} />
      <section aria-label="Sub-tasks">
        <h2 className="group-heading">
          <span>Sub-tasks</span>
          <span className="count">{String(children.length)}</span>
        </h2>
        <ul className="tasks">
          {children.map((child) => (
            <TaskRow
              key={child.id}
              task={child}
              depth={0}
              state={state}
              today={localDate(now)}
              selected={false}
              marked={false}
              showProject={false}
              trashed={false}
            />
          ))}
        </ul>
        {editable && task.deletedAt === null ? (
          <CaptureLine
            context={context}
            fixedPlace
            label="Add Sub-task"
            placeholder="Add a sub-task"
            onSubmit={(draft) =>
              controller.run(
                addTask(controller.context(), draft, SUBTASK_DEFAULTS, {
                  parentId: task.id,
                }),
                "Added sub-task",
                {
                  silent: true,
                },
              )
            }
          />
        ) : null}
      </section>
      <Comments
        owner={{ kind: "task", id: task.id }}
        state={state}
        editable={task.deletedAt === null}
      />
      <PanelActions {...props} />
    </aside>
  );
}
