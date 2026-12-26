/** @file The task panel: a task's title, fields, notes, sub-tasks, and comments, each edited in place (P4). */

import { OrderKeys, TaskLineParser, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  EntityActions,
  FieldTips,
  MoveActions,
  People,
  ReadingContexts,
  Routes,
  TaskActions,
  TaskLineActions,
  TaskLines,
  ViewContents,
  type AddDefaults,
} from "../workspace/index.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import { DescriptionField } from "./DescriptionField.tsx";
import { Drafts, type UnfinishedLine } from "./drafts.ts";
import { useFieldDraft } from "./FieldDraft.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { Comments } from "./LaterPanes.tsx";
import { Menu } from "./Menu.tsx";
import { PanelKeys } from "./panel-keys.ts";
import { TaskFields } from "./TaskFields.tsx";
import { Check, TaskRow } from "./TaskRow.tsx";
import { useUnfinished } from "./Unfinished.tsx";

/** Task panel settings. */
export interface TaskPanelProps {
  /** The selected task, which may be one of the sub-tasks. */
  readonly selectedId: string | null;
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly now: Date;
  /** Whether the task is being edited as one line. */
  readonly asText: boolean;
  readonly onAsText: (asText: boolean) => void;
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
    tip?: string,
  ): ReactElement => (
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
  return (
    <Menu
      bare
      icon="dots"
      name="task"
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
                    new TaskActions(controller.context()).duplicate(task),
                    "Duplicated task",
                  );
                })
              : null}
            {editable && task.parentId !== null
              ? item("Make a task of its own", close, () => {
                  controller.run(
                    new MoveActions(controller.context()).outdent(task),
                    "Lifted out a sub-task",
                  );
                })
              : null}
            {editable
              ? item(
                  task.uncompletable ? "Turn into a task" : "Turn into a note",
                  close,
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
              href={Routes.hashOf({ kind: "history", of: "task", id: task.id })}
            >
              History
            </a>
          </div>
          {editable ? (
            <div className="menu-part">
              {item("Delete", close, () => {
                if (
                  controller.run(
                    new EntityActions(controller.context()).trash(
                      "task",
                      task.id,
                    ),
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
  const { task, state, now } = props;
  const { drafts } = controller;
  const draftKey = Drafts.taskKey(task.id);
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], null, task.projectId),
    [state, now, task.projectId],
  );
  // What was left in the line when another task was opened.
  const [left] = useState(() => drafts.of(draftKey));
  // The line as it was opened, to write only what is edited in it.
  const [opened] = useState(
    () =>
      left.opened ?? {
        text: new TaskLines(state).of(task, context),
        description: task.description,
      },
  );
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // One that comes back by itself leaves the keys to the list.
    if (Drafts.isEmpty(left)) {
      input.current?.focus();
    }
  }, [left]);
  const onKeep = useCallback(
    (line: UnfinishedLine) => {
      const isSame =
        line.text === opened.text &&
        line.description === opened.description &&
        line.disabled.length === 0;
      drafts.keep(draftKey, isSame ? Drafts.nothing : { ...line, opened });
    },
    [drafts, draftKey, opened],
  );
  const onDone = (): void => {
    drafts.keep(draftKey, Drafts.nothing);
    props.onDone();
  };
  return (
    <div className="panel-line">
      <CaptureLine
        context={context}
        atHand={task.projectId}
        describable="always"
        described={opened.description}
        onKeep={onKeep}
        {...(Drafts.isEmpty(left) ? {} : { unfinished: left })}
        fixedPlace={task.parentId !== null}
        label="Task Line"
        placeholder="Task title and details"
        initial={opened.text}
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
        onSubmit={(draft, { description }) => {
          const saved = controller.run(
            [
              ...new TaskLineActions(controller.context()).editLine(
                task,
                draft,
                TaskLineParser.parse(opened.text, context),
              ),
              ...(description === opened.description
                ? []
                : new TaskActions(controller.context()).update(task, {
                    description,
                  })),
            ],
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
        new TaskActions(controller.context()).update(task, { title }),
        "Renamed task",
      );
    dropped.current = false;
    settle(saved);
  };
  return (
    <textarea
      className="panel-title"
      aria-label="Title"
      title={FieldTips.of("title")}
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

/** What the task is about, at length. */
function Description(props: {
  readonly task: Task;
  readonly editable: boolean;
}): ReactElement {
  const controller = useController();
  const { task, editable } = props;
  return (
    <DescriptionField
      isNamed
      draftKey={`notes/${task.id}`}
      text={task.description}
      editable={editable}
      tip={FieldTips.of("description")}
      onSave={(description) =>
        controller.run(
          new TaskActions(controller.context()).update(task, { description }),
          "Edited description",
        )
      }
    />
  );
}

/** The sub-tasks, and a button that opens a line for more. */
function SubTasks(props: TaskPanelProps): ReactElement {
  const controller = useController();
  const { task, state, now } = props;
  const draftKey = `sub-task/${task.id}`;
  // A line left unfinished is still open when the reader comes back.
  const [adding, setAdding] = useState(
    () => !Drafts.isEmpty(controller.drafts.of(draftKey)),
  );
  const context = useMemo(
    () => ({
      ...new ReadingContexts(state).forLine(now, [], task.projectId),
      // A sub-task goes where its task is, so a place named in its line is only text.
      projects: [],
      sections: new Map<string, readonly string[]>(),
    }),
    [state, now, task.projectId],
  );
  const children = [...state.task.values()]
    .filter((child) => child.parentId === task.id && child.deletedAt === null)
    .sort((a, b) => OrderKeys.compare(a.order, b.order));
  const open = children.filter((child) => child.completedAt === null).length;
  const accepts =
    task.deletedAt === null &&
    new ViewContents(state).areTakenBy(task.projectId);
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
            today={new ReadingContexts(state).localDate(now)}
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
          draftKey={draftKey}
          context={context}
          onCancel={() => {
            setAdding(false);
          }}
          onSubmit={(draft, { description }) =>
            controller.run(
              new TaskLineActions(controller.context()).add(
                draft,
                SUBTASK_DEFAULTS,
                {
                  parentId: task.id,
                  description,
                },
              ),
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
  > & { readonly draftKey: string },
): ReactElement {
  const { draftKey, ...line } = props;
  const input = useFocusOnMount<HTMLInputElement>();
  return (
    <CaptureLine
      {...line}
      {...useUnfinished(draftKey)}
      fixedPlace
      describable
      inputRef={input}
      label="New Sub-Task"
      placeholder="Add a sub-task"
    />
  );
}

/** What the arrow keys stop at for a part with a box of text, which Enter then goes into. */
function Stop(props: {
  readonly name: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div
      className="stop"
      data-stop
      tabIndex={-1}
      role="group"
      aria-label={props.name}
    >
      {props.children}
    </div>
  );
}

/** The panel for one task. */
export function TaskPanel(props: TaskPanelProps): ReactElement {
  const controller = useController();
  const { task, state, now, onAsText } = props;
  const editable =
    task.deletedAt === null && new People(state).mayEdit(task.projectId);
  // An archived project's name cannot be written in a line, so the line would move the task.
  const accepts =
    editable && new ViewContents(state).areTakenBy(task.projectId);
  const asText = props.asText && accepts;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The keys that no control in it takes go through its fields
    <aside
      className="panel"
      aria-label="Task Details"
      data-open-task={task.id}
      onKeyDown={(event) => {
        PanelKeys.handle(event, () => {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          controller.selectTask(task.id);
        });
      }}
    >
      <div className="panel-head">
        <h2>Task Details</h2>
        <PanelMenu
          {...props}
          editable={editable}
          accepts={accepts}
          onEditText={() => {
            onAsText(true);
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
      {asText ? (
        <TaskLine
          task={task}
          state={state}
          now={now}
          onDone={() => {
            onAsText(false);
          }}
        />
      ) : (
        <div className="panel-top">
          {editable && !task.uncompletable ? (
            <Check task={task} tabbable />
          ) : null}
          <Stop name="Title">
            <Title task={task} editable={editable} />
          </Stop>
        </div>
      )}
      {/* The line holds all of these, and would write over what they change meanwhile. */}
      {asText ? null : (
        <>
          <Stop name="Description">
            <Description task={task} editable={editable} />
          </Stop>
          <TaskFields
            task={task}
            state={state}
            today={new ReadingContexts(state).localDate(now)}
            editable={editable}
          />
        </>
      )}
      <SubTasks {...props} />
      <Stop name="Comments">
        <Comments
          owner={{ kind: "task", id: task.id }}
          state={state}
          editable={task.deletedAt === null}
        />
      </Stop>
    </aside>
  );
}
