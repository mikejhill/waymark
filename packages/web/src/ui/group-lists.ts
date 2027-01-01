/** @file What the groups of a view show. */

import type { Task } from "@waymark/core";

import type {
  ResolvedView,
  TaskGroup,
  TaskNode,
  ViewRef,
} from "../workspace/index.ts";
import type { LineSpot } from "./RowWork.tsx";

/** Where a task is typed in a list. */
interface Branch {
  /** The row it goes under. */
  readonly end: number;
  readonly depth: number;
  readonly spot: LineSpot;
}

/** What the groups of a view show. */
export class GroupLists {
  /** What a group that is not of late tasks has for them; one object, so that it stays the same. */
  static readonly nothingLate = {
    tools: null,
    review: null,
    count: 0,
  } as const;
  /** What each kind of view says when it is empty. */
  static readonly #empty: Readonly<Record<ViewRef["kind"], string>> = {
    builtin: "Nothing here yet.",
    trash: "The trash is empty. Deleted items stay here for 30 days.",
    completed: "Nothing completed yet. Completed tasks show up here.",
    history: "No activity yet.",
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
  static emptyMessage(ref: ViewRef, takes: boolean): string {
    const text =
      ref.kind === "builtin" && ref.id === "today"
        ? "Nothing planned for today."
        : GroupLists.#empty[ref.kind];
    return takes ? `${text} Add a task below.` : text;
  }

  /** Whether everything in a view is in the project it is named after. */
  static isOneProject(ref: ViewRef): boolean {
    return (
      ref.kind === "project" || (ref.kind === "builtin" && ref.id === "inbox")
    );
  }

  /** Whether a view's tasks can be dragged: to its groups, or to a place in the sidebar. */
  static isDraggable({ kind }: ViewRef): boolean {
    return kind !== "trash" && kind !== "completed";
  }

  /** The tasks a group shows: none while it is folded, and on a board no sub-tasks. */
  static nodesShown(
    layout: "list" | "board" | "table",
    group: TaskGroup,
  ): readonly TaskNode[] {
    if (group.fold?.folded === true) {
      return [];
    }
    return layout === "board"
      ? group.nodes.filter((node) => node.depth === 0)
      : group.nodes;
  }

  /** Where the tasks under a row end, for another to be typed there, and how deep that one is; null when it is not shown. */
  static branchOf(
    nodes: readonly TaskNode[],
    spot: LineSpot | null,
  ): Branch | null {
    const at = nodes.findIndex((node) => node.task.id === spot?.rowId);
    const depth = nodes[at]?.depth;
    if (depth === undefined || spot === null) {
      return null;
    }
    const next = nodes.findIndex(
      (node, index) => index > at && node.depth <= depth,
    );
    return {
      end: (next === -1 ? nodes.length : next) - 1,
      depth: spot.below ? depth : depth + 1,
      spot,
    };
  }

  /** A group's classes: how it is laid out, whether it is folded, and where a drop would land. */
  static classOf(
    board: boolean,
    { within, projectId }: TaskGroup,
    folded: boolean,
    atEnd: boolean,
  ): string {
    return `group${board ? " column" : ""}${within === undefined ? "" : " within"}${projectId === undefined ? "" : " project"}${folded ? " folded" : ""}${atEnd ? " drop-end" : ""}`;
  }

  /** The selected tasks of a view, in the order it shows them. */
  static selectedIn(view: ResolvedView, marked: ReadonlySet<string>): Task[] {
    return [
      ...new Set(
        view.groups.flatMap((group) => group.nodes.map((node) => node.task)),
      ),
    ].filter((task) => marked.has(task.id));
  }

  /** How many groups come before the line: new tasks go to no section of the project shown, and are not completed. */
  static endOfLoose(groups: readonly TaskGroup[]): number {
    const at = groups.findIndex(
      ({ key, sectionId, within }) =>
        (sectionId !== null && within === undefined) || key === "completed",
    );
    return at === -1 ? groups.length : at;
  }

  /** Whether a group is the one of what is late. */
  static isLate({ key }: TaskGroup): boolean {
    return key === "overdue";
  }

  /** Whether a view is about days, so that what is late in it needs catching up with. */
  static isByDay(ref: ViewRef): boolean {
    return (
      ref.kind === "builtin" && (ref.id === "today" || ref.id === "upcoming")
    );
  }
}
