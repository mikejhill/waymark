/** @file A view as a table: one row per task and the columns chosen in the Display menu. */

import type { Column, PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  SettingActions,
  TableColumns,
  Views,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { GroupLists } from "./group-lists.ts";
import { GroupFold, GroupName, useHeadingStop } from "./HeadingParts.tsx";
import { useIsLeaving } from "./Leaving.tsx";
import { ListStops } from "./list-stops.ts";
import { GroupMark } from "./PlaceMarks.tsx";
import { RowTyping } from "./row-work.ts";
import { RowTitle } from "./RowTitle.tsx";
import { useIsTitleTyped, useLineIn, type LineSpot } from "./RowWork.tsx";
import { AddSubTask, Check, OpenDetails, TaskFold } from "./TaskRow.tsx";
import { TitleText } from "./TitleText.tsx";

/** Table settings. */
interface TaskTableProps {
  readonly view: ResolvedView;
  /** Where a sort is saved, or null when the view cannot save one. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly selectedId: string | null;
  readonly marked: ReadonlySet<string>;
  /** The line in which a task is typed among those of a group. */
  readonly lineAt: (spot: LineSpot, group: TaskGroup) => ReactElement;
  /** What stands in the heading of what is late, and under it. */
  readonly overdue: {
    readonly tools: ReactElement | null;
    readonly review: ReactElement | null;
  };
}

/** Where rows begin. */
class TableIndents {
  /** The room before a task: a step for each it is under, and one for the project it is listed in. */
  static of(depth: number, group: TaskGroup): { paddingInlineStart: string } {
    const isInside =
      group.projectId !== undefined || group.within !== undefined;
    return {
      paddingInlineStart: `${String((depth + (isInside ? 1 : 0)) * 20)}px`,
    };
  }
}

const ARROWS = { ascending: " ↑", descending: " ↓", none: "" } as const;

/** A column's heading, which sorts by it when it can. */
function Heading(props: {
  readonly column: Column | "title";
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
}): ReactElement {
  const controller = useController();
  const { column, viewKey, display } = props;
  const name = column === "title" ? "Task" : TableColumns.columnNames[column];
  const sort = TableColumns.sortOf(column, display);
  if (sort === undefined || viewKey === null) {
    return <th scope="col">{name}</th>;
  }
  return (
    <th scope="col" aria-sort={sort}>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          controller.run(
            new SettingActions(controller.context()).setDisplay(
              viewKey,
              TableColumns.nextSort(column, display),
            ),
            "Changed the sort",
            { silent: true },
          );
        }}
      >
        {name}
        <span aria-hidden="true">{ARROWS[sort]}</span>
      </button>
    </th>
  );
}

/** One task's row. */
function Row(
  props: TaskTableProps & {
    readonly node: TaskNode;
    readonly group: TaskGroup;
  },
): ReactElement {
  const controller = useController();
  const { task, depth, isParent } = props.node;
  const selected = task.id === props.selectedId;
  const marked = props.marked.has(task.id);
  const leaving = useIsLeaving(task.id);
  const isTyped = useIsTitleTyped(task.id, props.group.key);
  return (
    <tr
      className={`${selected ? "selected" : ""}${marked ? " marked" : ""}${leaving ? " done leaving" : task.completedAt === null ? "" : " done"}`}
      data-task-id={task.id}
      data-in={props.group.key}
    >
      <th scope="row">
        <div className="table-task" style={TableIndents.of(depth, props.group)}>
          <Check task={task} />
          {isTyped ? (
            <RowTitle task={task} group={props.group.key} />
          ) : (
            <button
              type="button"
              className="table-title"
              aria-current={selected}
              onClick={(event) => {
                controller.selectTask(task.id);
                if (event.shiftKey || event.ctrlKey || event.metaKey) {
                  controller.toggleMark(task.id);
                } else {
                  RowTyping.press(controller, task, props.group.key, {
                    event: event.nativeEvent,
                    isTap:
                      event.nativeEvent instanceof PointerEvent &&
                      event.nativeEvent.pointerType === "touch",
                  });
                }
              }}
            >
              <TitleText text={task.title} />
              {marked ? (
                <span className="visually-hidden">, selected</span>
              ) : null}
            </button>
          )}
          {isTyped || task.deletedAt !== null ? null : (
            <AddSubTask
              task={task}
              state={props.state}
              group={props.group.key}
            />
          )}
          {isTyped ? null : <OpenDetails task={task} />}
          <TaskFold task={task} isParent={isParent} />
        </div>
      </th>
      {props.display.columns.map((column) => (
        <td
          key={column}
          className={`col-${column} prio-${String(task.priority)}`}
        >
          {TableColumns.cellText(column, task, props.state, props.today)}
        </td>
      ))}
    </tr>
  );
}

/** The row with a group's name, which folds it and which the keys stop at. */
function GroupRow(props: {
  readonly group: TaskGroup;
  readonly title: string;
  readonly span: number;
  readonly state: WorkspaceState;
  readonly overdue: TaskTableProps["overdue"] | null;
}): ReactElement {
  const { group, title, span, state, overdue } = props;
  const stop = useHeadingStop(group, state);
  const place = `${group.within === undefined ? "" : " within"}${group.projectId === undefined ? "" : " project"}`;
  return (
    <>
      <tr className={`table-group${place}`} data-leg={group.key} {...stop}>
        <th scope="colgroup" colSpan={span}>
          <GroupFold group={group} title={title} />
          <GroupMark group={group} state={state} />
          {group.projectId === undefined ? (
            title
          ) : (
            <GroupName group={group} title={title} state={state} />
          )}{" "}
          <span className="count">
            {String(group.count ?? Views.topCount(group))}
          </span>
          {overdue?.tools}
        </th>
      </tr>
      {(overdue?.review ?? null) === null ? null : (
        <tr>
          <td colSpan={span}>{overdue?.review}</td>
        </tr>
      )}
    </>
  );
}

/** A group: the row with its name, and its tasks. */
function Group(
  props: TaskTableProps & { readonly group: TaskGroup },
): ReactElement {
  const { group } = props;
  const title = Views.headingOf(group, props.view.groups);
  const nodes = GroupLists.nodesShown("table", group);
  const branch = GroupLists.branchOf(
    nodes,
    useLineIn(group, props.view.groups),
  );
  const span = props.display.columns.length + 1;
  return (
    <>
      {title === null ? null : (
        <GroupRow
          group={group}
          title={title}
          span={span}
          state={props.state}
          overdue={group.key === "overdue" ? props.overdue : null}
        />
      )}
      {nodes.flatMap((node, index) => [
        <Row key={node.task.id} {...props} node={node} />,
        branch?.end === index ? (
          <tr key="sub-task">
            <td colSpan={span} style={TableIndents.of(branch.depth, group)}>
              {props.lineAt(branch.spot, group)}
            </td>
          </tr>
        ) : null,
      ])}
    </>
  );
}

/** The tasks of a view as rows with a column for each field. */
export function TaskTable(props: TaskTableProps): ReactElement {
  const { view, display, viewKey } = props;
  const { columns } = display;
  return (
    <div className="table-scroll">
      <table className="task-table" aria-label={view.title}>
        <thead>
          <tr>
            {(["title", ...columns] as const).map((column) => (
              <Heading
                key={column}
                column={column}
                viewKey={viewKey}
                display={display}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {view.groups
            .filter((group) => ListStops.isGroupShown(group, "table"))
            .map((group) => (
              <Group key={group.key} {...props} group={group} />
            ))}
        </tbody>
      </table>
    </div>
  );
}
