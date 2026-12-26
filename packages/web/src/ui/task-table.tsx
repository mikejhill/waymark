/** @file A view as a table: one row per task and the columns chosen in the Display menu. */

import { Fragment, type ReactElement } from "react";

import type { Column, PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  cellText,
  COLUMN_NAMES,
  columnSort,
  nextSort,
  setDisplay,
  headingOf,
  isFolded,
  topCount,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { useIsLeaving } from "./leaving.js";
import { SectionFold, useSectionStop } from "./section-heading.js";
import { Check } from "./task-row.js";

/** Table settings. */
export interface TaskTableProps {
  readonly view: ResolvedView;
  /** Where a sort is saved, or null when the view cannot save one. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly selectedId: string | null;
  readonly marked: ReadonlySet<string>;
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
  const name = column === "title" ? "Task" : COLUMN_NAMES[column];
  const sort = columnSort(column, display);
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
            setDisplay(
              controller.context(),
              viewKey,
              nextSort(column, display),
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
  props: TaskTableProps & { readonly node: TaskNode },
): ReactElement {
  const controller = useController();
  const { task, depth } = props.node;
  const selected = task.id === props.selectedId;
  const marked = props.marked.has(task.id);
  const leaving = useIsLeaving(task.id);
  return (
    <tr
      className={`${selected ? "selected" : ""}${marked ? " marked" : ""}${leaving ? " done leaving" : task.completedAt === null ? "" : " done"}`}
      data-task-id={task.id}
    >
      <th scope="row">
        <div
          className="table-task"
          style={{ paddingInlineStart: `${String(depth * 20)}px` }}
        >
          <Check task={task} />
          <button
            type="button"
            className="table-title"
            aria-current={selected}
            onClick={(event) => {
              controller.selectTask(task.id);
              if (event.shiftKey || event.ctrlKey || event.metaKey) {
                controller.toggleMark(task.id);
              } else {
                controller.openTask(task.id);
              }
            }}
          >
            {task.title}
            {marked ? (
              <span className="visually-hidden">, selected</span>
            ) : null}
          </button>
        </div>
      </th>
      {props.display.columns.map((column) => (
        <td
          key={column}
          className={`col-${column} prio-${String(task.priority)}`}
        >
          {cellText(column, task, props.state, props.today)}
        </td>
      ))}
    </tr>
  );
}

/** The row with a group's name; that of a section folds it, and the keys stop at it. */
function GroupRow(props: {
  readonly group: TaskGroup;
  /** What it is under; null for the only group there is, which has no row. */
  readonly title: string | null;
  readonly span: number;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { group, title, span, state } = props;
  const section = state.section.get(group.sectionId ?? "");
  const stop = useSectionStop(section, state);
  return title === null ? null : (
    <tr className="table-group" data-leg={group.key} {...stop}>
      <th scope="colgroup" colSpan={span}>
        {section === undefined ? null : <SectionFold section={section} />}
        {title} <span className="count">{String(topCount(group))}</span>
      </th>
    </tr>
  );
}

/** The table. */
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
            .filter((group) => group.nodes.length > 0)
            .map((group) => (
              <Fragment key={group.key}>
                <GroupRow
                  group={group}
                  title={headingOf(group, view.groups)}
                  span={columns.length + 1}
                  state={props.state}
                />
                {(isFolded(props.state, group) ? [] : group.nodes).map(
                  (node) => (
                    <Row key={node.task.id} {...props} node={node} />
                  ),
                )}
              </Fragment>
            ))}
        </tbody>
      </table>
    </div>
  );
}
