/** @file The task panel: a task's title, fields, notes, sub-tasks, and comments, each edited in place (P4). */

import { OrderKeys, TaskLineParser, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
  BulkActions,
  FocusActions,
  type BulkResult,
} from "../workspace/index.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useContinued } from "./Continued.tsx";
import { useController } from "./Controller.tsx";
import { DescriptionField } from "./DescriptionField.tsx";
import { DoneEarlierItem } from "./DoneEarlierItem.tsx";
import { Drafts } from "./drafts.ts";
import { useFieldDraft } from "./FieldDraft.tsx";
import { Icon } from "./Icons.tsx";
import { Comments } from "./LaterPanes.tsx";
import { CompleteOn } from "./LaterParts.tsx";
import { Menu } from "./Menu.tsx";
import { NewTaskKeys } from "./new-task-keys.ts";
import { PanelKeys } from "./panel-keys.ts";
import { RowTyping } from "./row-work.ts";
import { SubTaskLine } from "./SubTaskLine.tsx";
import { TaskFields } from "./TaskFields.tsx";
import { Check, TaskRow } from "./TaskRow.tsx";
import type { UnfinishedLine } from "./unfinished-line.ts";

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
interface PanelMenuProps extends TaskPanelProps {
  readonly editable: boolean;
  /** Whether the task's project takes new tasks, which a copy is. */
  readonly accepts: boolean;
  readonly onEditText: () => void;
}

/** What can be done with the whole task, deleting it last. */
function PanelItems(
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
          href={Routes.hashOf({ kind: "history", of: "task", id: task.id })}
        >
          History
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

/** The button for the menu of the open task. */
function PanelMenu(props: PanelMenuProps): ReactElement {
  return (
    <Menu
      bare
      icon="dots"
      name="task"
      className="icon-button"
      label="More for This Task"
      title="More"
    >
      {(close) => <PanelItems {...props} close={close} />}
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
  const input = useRef<HTMLTextAreaElement>(null);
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
      <p className="hint">Enter saves. Escape cancels.</p>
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
        setDraft(Drafts.oneLine(event.target.value));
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
  // A line left unfinished is still open when the reader comes back.
  const [adding, setAdding] = useState(
    () => !Drafts.isEmpty(controller.drafts.of(NewTaskKeys.ofSubTask(task.id))),
  );
  const children = [...state.task.values()]
    .filter((child) => child.parentId === task.id && child.deletedAt === null)
    .sort((a, b) => OrderKeys.compare(a.order, b.order));
  const open = children.filter((child) => child.completedAt === null).length;
  const accepts =
    task.deletedAt === null &&
    new ViewContents(state).areTakenBy(task.projectId);
  useContinued(
    (key) => accepts && key === NewTaskKeys.ofSubTask(task.id),
    () => {
      setAdding(true);
    },
  );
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
            group={RowTyping.panel}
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
          task={task}
          state={state}
          onCancel={() => {
            setAdding(false);
          }}
        />
      ) : null}
    </section>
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
          // Closed at once, with its row highlighted for the keys to go on from.
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          controller.selectTask(task.id);
          props.onClose();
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
