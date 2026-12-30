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
  type AddLines,
  type AddPlace,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { GroupDrops } from "./group-drops.ts";
import { GroupLists } from "./group-lists.ts";
import { ListStops } from "./list-stops.ts";
import type { Overdue } from "./OverdueTools.tsx";
import { useSubTaskIn } from "./RowWork.tsx";
import { GroupHeading, useSectionDrops } from "./SectionHeading.tsx";
import { Shuffle } from "./Shuffle.tsx";
import { SubTaskInRow } from "./SubTaskLine.tsx";
import { DRAG_TYPE, RowLook, TaskRow } from "./TaskRow.tsx";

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
  /** Which groups end in a line of their own. */
  readonly lines: AddLines;
  /** The line at the end of a group. */
  readonly lineOf: (group: TaskGroup, place: AddPlace) => ReactElement;
  /** What stands in the heading of what is late, and under it. */
  readonly overdue: Overdue;
}

/** Where a dragged task would land: a group, before a task or at the end. */
interface DropHint {
  readonly groupKey: string;
  readonly beforeId: string | null;
}

/** The tasks of a group, and under one of them the line for a sub-task while it is typed. */
function Rows(
  props: GroupsProps & {
    readonly group: TaskGroup;
    readonly hint: DropHint | null;
  },
): ReactElement {
  const { group, hint } = props;
  const board = props.layout === "board";
  const nodes = GroupLists.nodesShown(props.layout, group);
  const branch = GroupLists.branchOf(nodes, useSubTaskIn(group.key));
  const showProject =
    !GroupLists.isOneProject(props.viewRef) &&
    (group.projectId ?? group.within) === undefined;
  return (
    <>
      {/* One list of rows and line, so that the line stays while tasks arrive before it. */}
      {nodes.flatMap((node, index) => [
        <TaskRow
          key={node.task.id}
          group={group.key}
          task={node.task}
          depth={board ? 0 : node.depth}
          isParent={!board && node.isParent === true}
          state={props.state}
          today={props.today}
          selected={node.task.id === props.selectedId}
          marked={props.marked.has(node.task.id)}
          showProject={showProject}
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
        />,
        branch?.end === index ? (
          <li key="sub-task" style={RowLook.indent(board ? 0 : branch.depth)}>
            <SubTaskInRow taskId={branch.taskId} state={props.state} />
          </li>
        ) : null,
      ])}
    </>
  );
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
  const place = props.lines.groups.get(group.key);
  const accepts = group.drop !== undefined;
  const { tools, review } = props.overdue;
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
        <GroupHeading group={group} title={title} state={props.state}>
          {tools}
        </GroupHeading>
      )}
      {review}
      <ul className="tasks">
        <Rows {...props} />
      </ul>
      {place !== undefined &&
      ListStops.hasLine(group, props.layout, props.lines)
        ? props.lineOf(group, place)
        : null}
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
      overdue={
        GroupLists.isLate(group) ? props.overdue : { tools: null, review: null }
      }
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
