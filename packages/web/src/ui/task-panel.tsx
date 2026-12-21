/** @file The task panel: a task's title, fields, notes, sub-tasks, and comments, each edited in place (P4). */

import {
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
} from "react";

import { compareKeys, parseTaskLine, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  acceptsTasks,
  hashOf,
  addTask,
  editTaskLine,
  fieldTip,
  lineContextFor,
  localDate,
  mayEdit,
  outdent,
  taskLineOf,
  duplicateTask,
  trash,
  updateTask,
  type AddDefaults,
} from "../workspace/index.js";
import { CaptureLine } from "./capture-line.js";
import { Comments } from "./comments.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { Icon } from "./icons.js";
import { Menu } from "./menu.js";
import { TaskFields } from "./task-fields.js";
import { Check, TaskRow } from "./task-row.js";

/** Task panel settings. */
export interface TaskPanelProps {
  /** The selected task, which may be one of the sub-tasks. */
  readonly selectedId: string | null;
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

/** What can be done with the whole task, deleting it last. */
function PanelMenu(
  props: TaskPanelProps & {
    readonly editable: boolean;
    /** Whether the task's project takes new tasks, which a copy is. */
    readonly accepts: boolean;
    readonly onEditText: () => void;
  },
): ReactElement {
  const controller = useController();
  const { task, editable, accepts, onClose, onEditText } = props;
  const item = (
    text: string,
    close: () => void,
    work: () => void,
  ): ReactElement => (
    <button
      type="button"
      className="menu-item"
      onClick={() => {
        close();
        work();
      }}
    >
      {text}
    </button>
  );
  return (
    <Menu
      bare
      icon="dots"
      className="icon-button"
      label="More for This Task"
      title="More"
    >
      {(close) => (
        <>
          <div className="menu-part">
            {accepts ? item("Edit as text", close, onEditText) : null}
            {accepts
              ? item("Duplicate", close, () => {
                  controller.run(
                    duplicateTask(controller.context(), task),
                    "Duplicated task",
                  );
                })
              : null}
            {editable && task.parentId !== null
              ? item("Make a task of its own", close, () => {
                  controller.run(
                    outdent(controller.context(), task),
                    "Lifted out a sub-task",
                  );
                })
              : null}
            {editable
              ? item(
                  task.uncompletable ? "Add a checkbox" : "Remove the checkbox",
                  close,
                  () => {
                    controller.run(
                      updateTask(controller.context(), task, {
                        uncompletable: !task.uncompletable,
                      }),
                      "Changed the checkbox",
                    );
                  },
                )
              : null}
            <a
              className="menu-item"
              href={hashOf({ kind: "history", of: "task", id: task.id })}
            >
              History
            </a>
          </div>
          {editable ? (
            <div className="menu-part">
              {item("Delete", close, () => {
                if (
                  controller.run(
                    trash(controller.context(), "task", task.id),
                    "Deleted task",
                  )
                ) {
                  onClose();
                }
              })}
            </div>
          ) : null}
        </>
      )}
    </Menu>
  );
}

/** The task as one line, for changing everything at once (P8). */
function TaskLine(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onDone: () => void;
}): ReactElement {
  const controller = useController();
  const { task, state, now, onDone } = props;
  const input = useFocusOnMount<HTMLInputElement>();
  const context = useMemo(
    () => lineContextFor(state, now, [], null, task.projectId),
    [state, now, task.projectId],
  );
  // The line as it was opened, to write only what is edited in it.
  const [opened] = useState(() => taskLineOf(task, state, context));
  return (
    <div className="panel-line">
      <CaptureLine
        context={context}
        atHand={task.projectId}
        fixedPlace={task.parentId !== null}
        label="Task Line"
        placeholder="Task title and details"
        initial={opened}
        inputRef={input}
        onCancel={onDone}
        footer={
          <div className="line-actions">
            <button type="button" className="quiet" onClick={onDone}>
              Cancel
            </button>
            <button type="submit" className="primary">
              Save
            </button>
          </div>
        }
        onSubmit={(draft) => {
          const saved = controller.run(
            editTaskLine(
              controller.context(),
              task,
              draft,
              parseTaskLine(opened, context),
            ),
            "Edited task",
          );
          if (saved) {
            onDone();
          }
          return false;
        }}
      />
      <p className="hint">Enter saves it, and Escape leaves it as it was.</p>
    </div>
  );
}

/** What is typed in a field and not saved. What was refused waits there to be put right. */
function useFieldDraft(key: string): {
  readonly draft: string | null;
  readonly setDraft: (draft: string) => void;
  /** Forget the draft once saved, or keep it, even after the panel closes. */
  readonly settle: (saved: boolean) => void;
} {
  const { drafts } = useController();
  const [draft, setDraft] = useState(() => drafts.of(key).text || null);
  const settle = (saved: boolean): void => {
    drafts.keep(key, { text: saved ? "" : (draft ?? ""), disabled: [] });
    if (saved) {
      setDraft(null);
    }
  };
  return { draft, setDraft, settle };
}

/** The title, saved on Enter or on leaving the field; Escape puts it back. */
function Title(props: {
  readonly task: Task;
  readonly editable: boolean;
}): ReactElement {
  const controller = useController();
  const { task } = props;
  const { draft, setDraft, settle } = useFieldDraft(`title/${task.id}`);
  const dropped = useRef(false);
  if (!props.editable) {
    return <p className="panel-title">{task.title}</p>;
  }
  const save = (): void => {
    const title = draft?.trim() ?? "";
    const saved =
      dropped.current ||
      title === "" ||
      title === task.title ||
      controller.run(
        updateTask(controller.context(), task, { title }),
        "Renamed task",
      );
    dropped.current = false;
    settle(saved);
  };
  return (
    <textarea
      className="panel-title"
      aria-label="Title"
      title={fieldTip("title")}
      data-field="title"
      rows={1}
      value={draft ?? task.title}
      onChange={(event) => {
        setDraft(event.target.value.replaceAll(/\s*\n\s*/g, " "));
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          dropped.current = event.key === "Escape";
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** The description, saved on leaving the field. Until it is edited it follows other devices. */
function Description(props: {
  readonly task: Task;
  readonly editable: boolean;
}): ReactElement {
  const controller = useController();
  const { task } = props;
  const { draft, setDraft, settle } = useFieldDraft(`notes/${task.id}`);
  return (
    <textarea
      className="panel-notes"
      aria-label="Description"
      title={fieldTip("description")}
      value={draft ?? task.description}
      rows={2}
      readOnly={!props.editable}
      placeholder="Add a description"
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
        settle(saved);
      }}
    />
  );
}

/** The sub-tasks, and a button that opens a line for more. */
function SubTasks(props: TaskPanelProps): ReactElement {
  const controller = useController();
  const { task, state, now } = props;
  const [adding, setAdding] = useState(false);
  const context = useMemo(
    () => ({
      ...lineContextFor(state, now, [], task.projectId),
      // A sub-task goes where its task is, so a place named in its line is only text.
      projects: [],
      sections: new Map<string, readonly string[]>(),
    }),
    [state, now, task.projectId],
  );
  const children = [...state.task.values()]
    .filter((child) => child.parentId === task.id && child.deletedAt === null)
    .sort((a, b) => compareKeys(a.order, b.order));
  const open = children.filter((child) => child.completedAt === null).length;
  const accepts =
    task.deletedAt === null && acceptsTasks(state, task.projectId);
  return (
    <section aria-label="Sub-Tasks">
      <h2 className="group-heading">
        <span>Sub-Tasks</span>
        {children.length === 0 ? null : (
          <span className="count">
            {String(children.length - open)}/{String(children.length)}
          </span>
        )}
      </h2>
      <ul className="tasks">
        {children.map((child) => (
          <TaskRow
            key={child.id}
            task={child}
            depth={0}
            state={state}
            today={localDate(state, now)}
            selected={child.id === props.selectedId}
            marked={false}
            selectable={false}
            showProject={false}
            trashed={false}
          />
        ))}
      </ul>
      {!accepts || adding ? null : (
        <button
          type="button"
          className="quiet add-button"
          onClick={() => {
            setAdding(true);
          }}
        >
          <Icon name="plus" /> Add a sub-task
        </button>
      )}
      {accepts && adding ? (
        <SubTaskLine
          context={context}
          onCancel={() => {
            setAdding(false);
          }}
          onSubmit={(draft) =>
            controller.run(
              addTask(controller.context(), draft, SUBTASK_DEFAULTS, {
                parentId: task.id,
              }),
              "Added sub-task",
              { silent: true },
            )
          }
        />
      ) : null}
    </section>
  );
}

/** The line for a new sub-task, ready to type in. */
function SubTaskLine(
  props: Pick<
    ComponentProps<typeof CaptureLine>,
    "context" | "onCancel" | "onSubmit"
  >,
): ReactElement {
  const input = useFocusOnMount<HTMLInputElement>();
  return (
    <CaptureLine
      {...props}
      fixedPlace
      inputRef={input}
      label="New Sub-Task"
      placeholder="Add a sub-task"
    />
  );
}

/** The panel for one task. */
export function TaskPanel(props: TaskPanelProps): ReactElement {
  const { task, state, now } = props;
  const [asText, setAsText] = useState(false);
  const editable = task.deletedAt === null && mayEdit(state, task.projectId);
  // An archived project's name cannot be written in a line, so the line would move the task.
  const accepts = editable && acceptsTasks(state, task.projectId);
  return (
    <aside className="panel" aria-label="Task Details" data-open-task={task.id}>
      <div className="panel-head">
        <h2>Task Details</h2>
        <PanelMenu
          {...props}
          editable={editable}
          accepts={accepts}
          onEditText={() => {
            setAsText(true);
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          title="Close"
          onClick={props.onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {asText && accepts ? (
        <TaskLine
          task={task}
          state={state}
          now={now}
          onDone={() => {
            setAsText(false);
          }}
        />
      ) : (
        <div className="panel-top">
          {editable && !task.uncompletable ? <Check task={task} /> : null}
          <Title task={task} editable={editable} />
        </div>
      )}
      <Description task={task} editable={editable} />
      {/* The line holds all of these, and would write over what they change meanwhile. */}
      {asText && accepts ? null : (
        <TaskFields
          task={task}
          state={state}
          today={localDate(state, now)}
          editable={editable}
        />
      )}
      <SubTasks {...props} />
      <Comments
        owner={{ kind: "task", id: task.id }}
        state={state}
        editable={task.deletedAt === null}
      />
    </aside>
  );
}
