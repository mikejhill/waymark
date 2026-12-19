/**
 * @file A view's task groups, as a list or as a board of columns, with drag and drop between
 * them (P5). Dropping a task into a group applies what the group stands for: a section, a
 * day, a priority, a project, or a label.
 */

import { useEffect, useState, type DragEvent, type ReactElement } from "react";

import type { PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  dropTask,
  trash,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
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

/** A group heading, with section actions for project sections. */
function GroupHeading(props: {
  readonly group: TaskGroup;
  readonly board: boolean;
}): ReactElement | null {
  const controller = useController();
  const { group } = props;
  if (group.title === null && !props.board) {
    return null;
  }
  const sectionId = group.sectionId;
  return (
    <h2 className="group-heading">
      <span className="waypoint" aria-hidden="true" />
      <span>{group.title ?? "No Section"}</span>
      <span className="count">{String(group.nodes.length)}</span>
      {sectionId === null ? null : (
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            controller.run(
              trash(controller.context(), "section", sectionId),
              `Deleted ${group.title ?? "section"}`,
            );
          }}
        >
          Delete Section
        </button>
      )}
    </h2>
  );
}

/** What each kind of view says when it is empty. */
const EMPTY: Readonly<Record<ViewRef["kind"], string>> = {
  builtin: "Nothing here yet. Type a task above to add one.",
  trash: "The trash is empty. Deleted items stay here for 30 days.",
  completed: "Nothing completed yet. Finished tasks gather here.",
  history: "Nothing has happened here yet.",
  progress: "Nothing completed yet.",
  integrations: "",
  help: "",
  templates: "No templates yet.",
  team: "No open tasks in this team.",
  project: "No tasks match.",
  label: "No tasks match.",
  saved: "No tasks match.",
  query: "No tasks match.",
};

/** What an empty view says, so it never looks broken. */
export function emptyMessage(ref: ViewRef): string {
  return ref.kind === "builtin" && ref.id === "today"
    ? "Nothing due today. The trail is clear."
    : EMPTY[ref.kind];
}

/** Whether a view lets tasks be dropped into its groups. */
function droppable(view: ResolvedView): boolean {
  return view.groups.some((group) => group.drop !== undefined);
}

/** One group: its heading and its tasks, taking drops when it stands for something. */
function Group(
  props: GroupsProps & {
    readonly group: TaskGroup;
    readonly hint: DropHint | null;
    readonly setHint: (hint: DropHint | null) => void;
    readonly onDrop: (
      taskId: string,
      fromKey: string,
      beforeId: string | null,
    ) => void;
  },
): ReactElement {
  const { group, hint } = props;
  const board = props.layout === "board";
  const nodes = board
    ? group.nodes.filter((node) => node.depth === 0)
    : group.nodes;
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
        onDrop: (event: DragEvent) => {
          const payload = event.dataTransfer.getData(DRAG_TYPE);
          event.preventDefault();
          props.setHint(null);
          const [taskId = "", fromKey = ""] = payload.split("|");
          props.onDrop(taskId, fromKey, beforeIdOf(event, group));
        },
      }
    : {};
  const atEnd = hint?.groupKey === group.key && hint.beforeId === null;
  return (
    <section
      className={`group${board ? " column" : ""}${atEnd ? " drop-end" : ""}`}
      data-leg={group.key}
      aria-label={group.title ?? props.view.title}
      {...dragProps}
    >
      <GroupHeading group={group} board={board} />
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
              props.viewRef.kind !== "project" && group.drop?.kind !== "project"
            }
            trashed={props.viewRef.kind === "trash"}
            dropBefore={
              hint?.groupKey === group.key && hint.beforeId === node.task.id
            }
            dragKey={
              droppable(props.view) ? `${node.task.id}|${group.key}` : null
            }
          />
        ))}
      </ul>
    </section>
  );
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
  const { view } = props;
  // Completed tasks are not counted, but they are still something to show.
  const nothing = view.groups.every((group) => group.nodes.length === 0);
  if (nothing && props.layout === "list") {
    return <p className="empty">{emptyMessage(props.viewRef)}</p>;
  }
  const onDrop =
    (to: TaskGroup) =>
    (taskId: string, fromKey: string, beforeId: string | null): void => {
      const task = props.state.task.get(taskId);
      if (task === undefined) {
        return;
      }
      const from = view.groups.find((group) => group.key === fromKey);
      controller.run(
        dropTask(controller.context(), task, from, to, beforeId),
        "Moved task",
      );
    };
  const groups = view.groups.filter(
    (group) =>
      group.nodes.length > 0 ||
      group.sectionId !== null ||
      props.layout === "board",
  );
  return (
    <div className={props.layout === "board" ? "board" : "groups"}>
      {groups.map((group) => (
        <Group
          key={group.key}
          {...props}
          group={group}
          hint={hint}
          setHint={setHint}
          onDrop={onDrop(group)}
        />
      ))}
    </div>
  );
}
