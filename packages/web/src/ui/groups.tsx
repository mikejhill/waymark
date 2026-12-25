/**
 * @file A view's task groups, as a list or as a board of columns, with drag and drop between
 * them (P5). Dropping a task into a group applies what the group stands for: a section, a
 * day, a priority, a project, or a label.
 */

import {
  Fragment,
  useEffect,
  useState,
  type DragEvent,
  type ReactElement,
} from "react";

import type { PlainDate, Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  dropTasks,
  headingOf,
  isFolded,
  topCount,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { SectionHeading, useSectionDrops } from "./section-heading.js";
import { Shuffle } from "./shuffle.js";
import { DRAG_TYPE, TaskRow } from "./task-row.js";

/** Group list settings. */
export interface GroupsProps {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly selectedId: string | null;
  readonly marked: ReadonlySet<string>;
  readonly layout: "list" | "board";
  /** The line that adds to the view, or null where tasks cannot be added. */
  readonly addLine: ReactElement | null;
  /** What goes at the end of a section, when tasks can be added to it. */
  readonly sectionEnd: (sectionId: string) => ReactElement | null;
}

/** Where a dragged task would land: a group, before a task or at the end. */
interface DropHint {
  readonly groupKey: string;
  readonly beforeId: string | null;
}

/** The task a drag is over and whether the pointer is in its lower half. */
function rowUnder(event: DragEvent): { id: string; lower: boolean } | null {
  const target = event.target instanceof Element ? event.target : null;
  const row = target?.closest<HTMLElement>("li.task");
  const id = row?.dataset["taskId"];
  if (row === null || row === undefined || id === undefined) {
    return null;
  }
  const box = row.getBoundingClientRect();
  return { id, lower: event.clientY > box.top + box.height / 2 };
}

/** The task a drop lands before: the row under the pointer, or the one after it. */
function beforeIdOf(event: DragEvent, group: TaskGroup): string | null {
  const under = rowUnder(event);
  if (under === null) {
    return null;
  }
  if (!under.lower) {
    return under.id;
  }
  const index = group.nodes.findIndex((node) => node.task.id === under.id);
  const depth = group.nodes[index]?.depth ?? 0;
  const next = group.nodes.slice(index + 1).find((node) => node.depth <= depth);
  return next?.task.id ?? null;
}

/** A group's heading; a section's can be changed. */
function GroupHeading(props: {
  readonly group: TaskGroup;
  readonly title: string | null;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { group, title, state } = props;
  if (title === null) {
    return null;
  }
  const count = topCount(group);
  const section = state.section.get(group.sectionId ?? "");
  return section === undefined ? (
    <h2 className="group-heading">
      <span>{title}</span>
      <span className="count">{String(count)}</span>
    </h2>
  ) : (
    <SectionHeading section={section} count={count} state={state} />
  );
}

/** What each kind of view says when it is empty. */
const EMPTY: Readonly<Record<ViewRef["kind"], string>> = {
  builtin: "Nothing here yet.",
  trash: "The trash is empty. Deleted items stay here for 30 days.",
  completed: "Nothing completed yet. Finished tasks gather here.",
  history: "Nothing has happened here yet.",
  progress: "Nothing completed yet.",
  notifications: "",
  settings: "",
  help: "",
  manage: "",
  changes: "",
  templates: "No templates yet.",
  team: "No open tasks in this team.",
  project: "No tasks here yet.",
  label: "No tasks match.",
  saved: "No tasks match.",
  query: "No tasks match.",
};

/** What an empty view says, so it never looks broken, and what to do about it where something can be added. */
export function emptyMessage(ref: ViewRef, takes: boolean): string {
  const text =
    ref.kind === "builtin" && ref.id === "today"
      ? "Nothing planned for today."
      : EMPTY[ref.kind];
  return takes ? `${text} Add a task below.` : text;
}

/** Whether everything in a view is in the project it is named after. */
function isOneProject(ref: ViewRef): boolean {
  return (
    ref.kind === "project" || (ref.kind === "builtin" && ref.id === "inbox")
  );
}

/** Whether a view's tasks can be dragged: to its groups, or to a place in the sidebar. */
function draggable({ kind }: ViewRef): boolean {
  return kind !== "trash" && kind !== "completed";
}

/** The tasks a group shows: none while it is folded, and on a board no sub-tasks. */
function nodesShown(
  { state, layout }: Pick<GroupsProps, "state" | "layout">,
  group: TaskGroup,
): readonly TaskNode[] {
  if (isFolded(state, group)) {
    return [];
  }
  return layout === "board"
    ? group.nodes.filter((node) => node.depth === 0)
    : group.nodes;
}

/** A group's classes: how it is laid out, whether it is folded, and where a drop would land. */
function groupClass(board: boolean, folded: boolean, atEnd: boolean): string {
  return `group${board ? " column" : ""}${folded ? " folded" : ""}${atEnd ? " drop-end" : ""}`;
}

/** One group: its heading and its tasks, taking drops when it stands for something. */
function Group(
  props: GroupsProps & {
    readonly group: TaskGroup;
    /** What the group is under; null for the only one there is. */
    readonly title: string | null;
    readonly hint: DropHint | null;
    readonly setHint: (hint: DropHint | null) => void;
    readonly onDrop: (
      taskId: string,
      fromKey: string,
      beforeId: string | null,
    ) => void;
  },
): ReactElement {
  const { group, title, hint } = props;
  const board = props.layout === "board";
  const folded = isFolded(props.state, group);
  const nodes = nodesShown(props, group);
  const accepts = group.drop !== undefined;
  const dragProps = accepts
    ? {
        onDragOver: (event: DragEvent) => {
          if (!event.dataTransfer.types.includes(DRAG_TYPE)) {
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          props.setHint({
            groupKey: group.key,
            beforeId: beforeIdOf(event, group),
          });
        },
        onDragLeave: (event: DragEvent) => {
          const { relatedTarget: to, currentTarget } = event;
          if (!(to instanceof Node && currentTarget.contains(to))) {
            props.setHint(null);
          }
        },
        onDrop: (event: DragEvent) => {
          const payload = event.dataTransfer.getData(DRAG_TYPE);
          event.preventDefault();
          props.setHint(null);
          // A group's key can hold any sign that a label's name can.
          const at = payload.indexOf("|");
          props.onDrop(
            payload.slice(0, at),
            payload.slice(at + 1),
            beforeIdOf(event, group),
          );
        },
      }
    : {};
  const atEnd = hint?.groupKey === group.key && hint.beforeId === null;
  return (
    <section
      className={groupClass(board, folded, atEnd)}
      data-leg={group.key}
      data-section-group={group.sectionId ?? undefined}
      aria-label={title ?? props.view.title}
      {...dragProps}
    >
      <GroupHeading group={group} title={title} state={props.state} />
      <ul className="tasks">
        {nodes.map((node) => (
          <TaskRow
            key={node.task.id}
            task={node.task}
            depth={board ? 0 : node.depth}
            state={props.state}
            today={props.today}
            selected={node.task.id === props.selectedId}
            marked={props.marked.has(node.task.id)}
            showProject={
              !isOneProject(props.viewRef) && group.drop?.kind !== "project"
            }
            trashed={props.viewRef.kind === "trash"}
            dropBefore={
              hint?.groupKey === group.key && hint.beforeId === node.task.id
            }
            dragKey={
              draggable(props.viewRef) ? `${node.task.id}|${group.key}` : null
            }
            dragCount={props.marked.has(node.task.id) ? props.marked.size : 1}
          />
        ))}
      </ul>
      {group.sectionId === null || folded
        ? null
        : props.sectionEnd(group.sectionId)}
    </section>
  );
}

/** The selected tasks of a view, in the order it shows them. */
function selectedIn(view: ResolvedView, marked: ReadonlySet<string>): Task[] {
  return [
    ...new Set(
      view.groups.flatMap((group) => group.nodes.map((node) => node.task)),
    ),
  ].filter((task) => marked.has(task.id));
}

/** The task groups of a view. */
export function Groups(props: GroupsProps): ReactElement {
  const controller = useController();
  const [hint, setHint] = useState<DropHint | null>(null);
  useEffect(() => {
    const clear = (): void => {
      setHint(null);
    };
    window.addEventListener("dragend", clear);
    return () => {
      window.removeEventListener("dragend", clear);
    };
  }, []);
  const sectionDrops = useSectionDrops(props.layout === "board");
  const { view } = props;
  // Completed tasks are not counted, but they are still something to show.
  const nothing = view.groups.every((group) => group.nodes.length === 0);
  const onDrop =
    (to: TaskGroup) =>
    (taskId: string, fromKey: string, beforeId: string | null): void => {
      const task = props.state.task.get(taskId);
      if (task === undefined) {
        return;
      }
      const tasks = props.marked.has(taskId)
        ? selectedIn(view, props.marked)
        : [task];
      // A task can be in several groups, such as one per label: they leave the one dragged from.
      const origin = view.groups.find((group) => group.key === fromKey);
      const holds = (group: TaskGroup | undefined, id: string): boolean =>
        group?.nodes.some((node) => node.task.id === id) ?? false;
      const dragged = tasks.map((each) => ({
        task: each,
        from: holds(origin, each.id)
          ? origin
          : view.groups.find((group) => holds(group, each.id)),
      }));
      controller.run(
        dropTasks(controller.context(), dragged, to, beforeId),
        tasks.length === 1
          ? "Moved task"
          : `Moved ${String(tasks.length)} tasks`,
      );
    };
  const groups = view.groups.filter(
    (group) =>
      group.nodes.length > 0 ||
      group.sectionId !== null ||
      props.layout === "board",
  );
  const shown = groups.map((group) => (
    <Group
      key={group.key}
      {...props}
      group={group}
      title={
        headingOf(group, groups) ??
        (props.layout === "board" ? "No Section" : null)
      }
      hint={hint}
      setHint={setHint}
      onDrop={onDrop(group)}
    />
  ));
  const order = JSON.stringify(
    groups.map((group) => [
      group.key,
      ...group.nodes.map((node) => node.task.id),
    ]),
  );
  // One element, wherever it goes, so typing goes on while tasks arrive around it.
  const line = <Fragment key="add-line">{props.addLine}</Fragment>;
  if (props.layout === "board") {
    return (
      <>
        <Shuffle className="board" order={order} drops={sectionDrops}>
          {shown}
        </Shuffle>
        {line}
      </>
    );
  }
  const end = endOfLoose(groups);
  return (
    <Shuffle className="groups" order={order} drops={sectionDrops}>
      {nothing && groups.length === 0 && view.count === 0 ? (
        <p key="empty" className="empty">
          {emptyMessage(props.viewRef, props.addLine !== null)}
        </p>
      ) : null}
      {[...shown.slice(0, end), line, ...shown.slice(end)]}
    </Shuffle>
  );
}

/** How many groups come before the line: new tasks go to no section, and are not completed. */
function endOfLoose(groups: readonly TaskGroup[]): number {
  const at = groups.findIndex(
    (group) => group.sectionId !== null || group.key === "completed",
  );
  return at === -1 ? groups.length : at;
}
