/** @file Apply a view's saved display options: grouping, sorting, and completed tasks. */

import {
  compareKeys,
  formatIsoDate,
  parseIsoDate,
  sortTasks,
  type Column,
  type DisplaySettings,
  type Grouping,
  type Layout,
  type PlainDate,
  type Sorting,
  type Priority,
  type Task,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { assigneeName } from "./people.js";
import { dateTextOf } from "./date-text.js";
import {
  isRecord,
  newestFirst,
  type DropTarget,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
  type ViewRef,
} from "./views.js";

/** The display options a view can save. */
export interface DisplayOptions {
  readonly grouping: Grouping;
  readonly sorting: Sorting;
  readonly descending: boolean;
  readonly showCompleted: boolean;
  readonly layout: Layout;
  readonly columns: readonly Column[];
}

/** Options for a view nobody has changed. */
export const DEFAULT_DISPLAY: DisplayOptions = {
  grouping: "default",
  sorting: "default",
  descending: false,
  showCompleted: false,
  layout: "list",
  columns: ["due", "priority", "project", "labels"],
};

/** Where one task falls when grouped: the group's key, title, and rank. */
interface Slot {
  readonly key: string;
  /** The project it stands for, if it does. */
  readonly projectId?: string;
  readonly title: string;
  readonly rank: string;
  readonly drop?: DropTarget;
}

/** What grouping needs besides the tasks. */
interface GroupContext {
  readonly state: WorkspaceState;
  readonly today: PlainDate;
}

/** The key of a label's view, or null when the label is gone. */
function labelKey(state: WorkspaceState, name: string): string | null {
  const label = [...state.label.values()].find(
    (candidate) => candidate.name === name && candidate.deletedAt === null,
  );
  return label === undefined ? null : `label/${label.id}`;
}

/**
 * The key display options are saved under, or null for views that cannot save them.
 * @returns For example `today`, `project/<id>`, or `label/<id>`.
 */
export function viewKey(state: WorkspaceState, ref: ViewRef): string | null {
  if (isRecord(ref)) {
    return null;
  }
  switch (ref.kind) {
    case "builtin":
      return ref.id;
    case "project":
    case "team":
      return `${ref.kind}/${ref.id}`;
    case "saved":
      return `view/${ref.id}`;
    case "label":
      return labelKey(state, ref.name);
    case "query":
      return null;
  }
}

/** The saved options for a view key, or the defaults. */
export function displayOf(
  state: WorkspaceState,
  key: string | null,
): DisplayOptions {
  const saved: DisplaySettings | undefined =
    key === null ? undefined : state.display.get(key);
  if (saved?.deletedAt !== null) {
    return DEFAULT_DISPLAY;
  }
  return {
    grouping: saved.grouping,
    sorting: saved.sorting,
    descending: saved.descending,
    showCompleted: saved.showCompleted,
    layout: saved.layout ?? DEFAULT_DISPLAY.layout,
    columns: saved.columns ?? DEFAULT_DISPLAY.columns,
  };
}

/** The day group a task's due date falls in. */
function dateSlot(task: Task, context: GroupContext): Slot {
  const todayIso = formatIsoDate(context.today);
  const date = task.due?.date;
  if (date === undefined) {
    return {
      key: "nodate",
      title: "No Date",
      rank: "~",
      drop: { kind: "date", date: null },
    };
  }
  if (date < todayIso) {
    return { key: "overdue", title: "Overdue", rank: "0" };
  }
  return {
    key: date,
    title: dateTextOf(context.state).heading(parseIsoDate(date), context.today),
    rank: `1${date}`,
    drop: { kind: "date", date },
  };
}

/** The project group a task falls in, Inbox first. */
function projectSlot(task: Task, context: GroupContext): Slot {
  const project = context.state.project.get(task.projectId);
  return {
    key: task.projectId,
    projectId: task.projectId,
    title: project?.name ?? "Missing Project",
    rank: project?.isInbox === true ? "0" : `1${project?.order ?? "~"}`,
    drop: { kind: "project", projectId: task.projectId },
  };
}

/** The group of the person a task is for: the user first, tasks for anyone last. */
function assigneeSlot(task: Task, { state }: GroupContext): Slot {
  const name = assigneeName(state, task);
  const userId = name === null ? null : (task.assigneeId ?? null);
  return {
    key: `+${userId ?? ""}`,
    title: name ?? "Unassigned",
    rank:
      name === null
        ? "~"
        : `${userId === state.userId ? "0" : "1"}${name.toLowerCase()}`,
    drop: { kind: "assignee", userId },
  };
}

/** The groups a task falls in for each grouping; a task with two labels is in both. */
const SLOTS: Readonly<
  Record<
    Exclude<Grouping, "default" | "none">,
    (task: Task, context: GroupContext) => readonly Slot[]
  >
> = {
  date: (task, context) => [dateSlot(task, context)],
  priority: (task) => [
    {
      key: `p${String(task.priority)}`,
      title: `Priority ${String(task.priority)}`,
      rank: String(task.priority),
      drop: { kind: "priority", priority: task.priority satisfies Priority },
    },
  ],
  project: (task, context) => [projectSlot(task, context)],
  assignee: (task, context) => [assigneeSlot(task, context)],
  label: (task) =>
    task.labels.length === 0
      ? [
          {
            key: "nolabel",
            title: "No Label",
            rank: "~",
            drop: { kind: "label", label: null },
          },
        ]
      : task.labels.map((name) => ({
          key: `@${name}`,
          title: `@${name}`,
          rank: name.toLowerCase(),
          drop: { kind: "label", label: name } as const,
        })),
};

/** Every task a view shows, once each. */
export function tasksOf(view: ResolvedView): Task[] {
  const seen = new Map<string, Task>();
  for (const node of view.groups.flatMap((group) => group.nodes)) {
    seen.set(node.task.id, node.task);
  }
  return [...seen.values()];
}

/** Flat nodes in smart order. */
function smart(tasks: readonly Task[]): TaskNode[] {
  return sortTasks(tasks, "smart").map((task) => ({ task, depth: 0 }));
}

/** Group tasks by one of the chosen groupings. */
function regroup(
  tasks: readonly Task[],
  grouping: Exclude<Grouping, "default">,
  context: GroupContext,
): TaskGroup[] {
  if (grouping === "none") {
    return [{ key: "all", title: null, sectionId: null, nodes: smart(tasks) }];
  }
  const groups = new Map<string, { slot: Slot; tasks: Task[] }>();
  for (const task of tasks) {
    for (const slot of SLOTS[grouping](task, context)) {
      const entry = groups.get(slot.key) ?? { slot, tasks: [] };
      entry.tasks.push(task);
      groups.set(slot.key, entry);
    }
  }
  return [...groups.values()]
    .sort((a, b) => compareKeys(a.slot.rank, b.slot.rank))
    .map(({ slot, tasks: list }) => ({
      key: slot.key,
      title: slot.title,
      sectionId: null,
      nodes: smart(list),
      ...(slot.projectId === undefined ? {} : { projectId: slot.projectId }),
      ...(slot.drop === undefined ? {} : { drop: slot.drop }),
    }));
}

/** Sort a group's nodes; a chosen sort lists sub-tasks flat. */
function sortNodes(
  nodes: readonly TaskNode[],
  options: DisplayOptions,
): TaskNode[] {
  if (options.sorting === "default") {
    return [...nodes];
  }
  const sorted = sortTasks(
    nodes.map((node) => node.task),
    options.sorting,
  ).map((task) => ({ task, depth: 0 }));
  return options.descending ? sorted.reverse() : sorted;
}

/** Projects without their sections, for a board: a column for each, which takes tasks from the others. */
function asColumns(groups: readonly TaskGroup[]): TaskGroup[] {
  const inside = Map.groupBy(groups, ({ within }) => within);
  return (inside.get(undefined) ?? []).map((group) =>
    group.projectId === undefined
      ? group
      : {
          ...group,
          nodes: [group, ...(inside.get(group.key) ?? [])].flatMap(
            ({ nodes }) => nodes,
          ),
          drop: { kind: "project", projectId: group.projectId },
        },
  );
}

/** Apply display options to a resolved view. */
export function arrange(
  view: ResolvedView,
  options: DisplayOptions,
  completed: readonly Task[],
  context: GroupContext,
): ResolvedView {
  const grouped =
    options.grouping === "default"
      ? options.layout === "board"
        ? asColumns(view.groups)
        : view.groups
      : regroup(tasksOf(view), options.grouping, context);
  const groups: TaskGroup[] = grouped.map((group) => ({
    ...group,
    nodes: sortNodes(group.nodes, options),
  }));
  if (options.showCompleted && completed.length > 0) {
    groups.push({
      key: "completed",
      title: "Completed",
      sectionId: null,
      nodes: newestFirst(completed).map((task) => ({ task, depth: 0 })),
    });
  }
  return { ...view, groups };
}
