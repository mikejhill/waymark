/**
 * @file A view's task groups, as a list or as a board of columns, with drag and drop between
 * them (P5). Dropping a task into a group applies what the group stands for: a section, a
 * day, a priority, a project, or a label.
 */

import type { PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  Fragment,
  useEffect,
  useState,
  type DragEvent,
  type ReactElement,
} from "react";

import {
  DropActions,
  Views,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { GroupDrops } from "./group-drops.ts";
import { GroupLists } from "./group-lists.ts";
import { ListStops } from "./list-stops.ts";
import { GroupHeading, useSectionDrops } from "./SectionHeading.tsx";
import { Shuffle } from "./Shuffle.tsx";
import { DRAG_TYPE, TaskRow } from "./TaskRow.tsx";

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
  const folded = group.fold?.folded === true;
  const nodes = GroupLists.nodesShown(props.layout, group);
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
            beforeId: GroupDrops.beforeIdOf(event, group),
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
            GroupDrops.beforeIdOf(event, group),
          );
        },
      }
    : {};
  const atEnd = hint?.groupKey === group.key && hint.beforeId === null;
  return (
    <section
      className={GroupLists.classOf(board, group, folded, atEnd)}
      data-leg={group.key}
      data-section-group={group.sectionId ?? undefined}
      aria-label={title ?? props.view.title}
      {...dragProps}
    >
      {title === null ? null : (
        <GroupHeading group={group} title={title} state={props.state} />
      )}
      <ul className="tasks">
        {nodes.map((node) => (
          <TaskRow
            key={node.task.id}
            task={node.task}
            depth={board ? 0 : node.depth}
            isParent={!board && node.isParent === true}
            state={props.state}
            today={props.today}
            selected={node.task.id === props.selectedId}
            marked={props.marked.has(node.task.id)}
            showProject={
              !GroupLists.isOneProject(props.viewRef) &&
              (group.projectId ?? group.within) === undefined
            }
            trashed={props.viewRef.kind === "trash"}
            dropBefore={
              hint?.groupKey === group.key && hint.beforeId === node.task.id
            }
            dragKey={
              GroupLists.isDraggable(props.viewRef)
                ? `${node.task.id}|${group.key}`
                : null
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
        ? GroupLists.selectedIn(view, props.marked)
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
        new DropActions(controller.context()).all(dragged, to, beforeId),
        tasks.length === 1
          ? "Moved task"
          : `Moved ${String(tasks.length)} tasks`,
      );
    };
  const groups = view.groups.filter((group) =>
    ListStops.isGroupShown(group, props.layout),
  );
  const shown = groups.map((group) => (
    <Group
      key={group.key}
      {...props}
      group={group}
      title={
        Views.headingOf(group, groups) ??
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
  const end = GroupLists.endOfLoose(groups);
  return (
    <Shuffle className="groups" order={order} drops={sectionDrops}>
      {nothing && groups.length === 0 && view.count === 0 ? (
        <p key="empty" className="empty">
          {GroupLists.emptyMessage(props.viewRef, props.addLine !== null)}
        </p>
      ) : null}
      {[...shown.slice(0, end), line, ...shown.slice(end)]}
    </Shuffle>
  );
}
