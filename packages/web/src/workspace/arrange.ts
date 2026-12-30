/** @file Apply a view's saved display options: grouping, sorting, and completed tasks. */

import {
  Dates,
  OrderKeys,
  TaskSorter,
  type Column,
  type DisplaySettings,
  type Grouping,
  type Layout,
  type PlainDate,
  type Sorting,
  type Task,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { DateFormats } from "./date-text.ts";
import { People } from "./people.ts";
import { Urgency } from "./urgency.ts";
import {
  Views,
  type DropTarget,
  type ResolvedView,
  type TaskGroup,
  type TaskNode,
  type ViewRef,
} from "./views.ts";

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

/** How each view is to be shown. */
export class Displays {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /**
   * The key display options are saved under, or null for views that cannot save them.
   * @returns For example `today`, `project/<id>`, or `label/<id>`.
   */
  keyOf(ref: ViewRef): string | null {
    if (Views.isRecord(ref)) {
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
        return this.#labelKey(ref.name);
      case "query":
        return null;
    }
  }

  /** The saved options for a view key, or the defaults. */
  of(key: string | null): DisplayOptions {
    const saved: DisplaySettings | undefined =
      key === null ? undefined : this.#state.display.get(key);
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

  /** The key of a label's view, or null when the label is gone. */
  #labelKey(name: string): string | null {
    const label = [...this.#state.label.values()].find(
      (candidate) => candidate.name === name && candidate.deletedAt === null,
    );
    return label === undefined ? null : `label/${label.id}`;
  }
}

/** Groups and sorts what a view holds. */
export class Arranger {
  readonly #context: GroupContext;

  constructor(context: GroupContext) {
    this.#context = context;
  }

  /** Every task a view shows, once each. */
  static tasksOf(view: ResolvedView): Task[] {
    const seen = new Map<string, Task>();
    for (const node of view.groups.flatMap((group) => group.nodes)) {
      seen.set(node.task.id, node.task);
    }
    return [...seen.values()];
  }

  /** The day group a task's due date falls in. */
  #dateSlot(task: Task): Slot {
    const todayIso = Dates.format(this.#context.today);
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
      title: DateFormats.textOf(this.#context.state).heading(
        Dates.parse(date),
        this.#context.today,
      ),
      rank: `1${date}`,
      drop: { kind: "date", date },
    };
  }

  /** The project group a task falls in, Inbox first. */
  #projectSlot(task: Task): Slot {
    const project = this.#context.state.project.get(task.projectId);
    return {
      key: task.projectId,
      projectId: task.projectId,
      title: project?.name ?? "Missing Project",
      rank: project?.isInbox === true ? "0" : `1${project?.order ?? "~"}`,
      drop: { kind: "project", projectId: task.projectId },
    };
  }

  /** The group of the person a task is for: the user first, tasks for anyone last. */
  #assigneeSlot(task: Task): Slot {
    const { state } = this.#context;

    const name = new People(state).assigneeName(task);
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

  /** Apply display options to a resolved view. */
  arrange(
    view: ResolvedView,
    options: DisplayOptions,
    completed: readonly Task[],
  ): ResolvedView {
    const grouped =
      options.grouping === "default"
        ? options.layout === "board"
          ? Arranger.#asColumns(view.groups)
          : view.groups
        : this.#regroup(Arranger.#treesOf(view), options.grouping);
    const groups: TaskGroup[] = grouped.map((group) => ({
      ...group,
      nodes: Arranger.#sortNodes(group.nodes, options),
    }));
    if (options.showCompleted && completed.length > 0) {
      groups.push({
        key: "completed",
        title: "Completed",
        sectionId: null,
        nodes: Views.newestFirst(completed).map((task) => ({ task, depth: 0 })),
      });
    }
    return { ...view, groups };
  }

  /** Whether nodes are a tree with sub-tasks under their task, and not a flat list of matches. */
  static #isTree(nodes: readonly TaskNode[]): boolean {
    return nodes.some(({ isParent }) => isParent === true);
  }

  /** What a view shows as pieces that stay together: a task with all that is under it, or in a flat list each task. */
  static #treesOf(view: ResolvedView): TaskNode[][] {
    const tasks = Arranger.tasksOf(view);
    const nodes = view.groups.some((group) => Arranger.#isTree(group.nodes))
      ? Views.asTree(tasks, "smart")
      : Views.flat(tasks);
    const trees: TaskNode[][] = [];
    for (const node of nodes) {
      if (node.depth === 0) {
        trees.push([node]);
      } else {
        trees.at(-1)?.push(node);
      }
    }
    return trees;
  }

  /** The group of a task's priority. */
  static #prioritySlot({ priority }: Task): Slot {
    return {
      key: `p${String(priority)}`,
      title: `Priority ${String(priority)}`,
      rank: String(priority),
      drop: { kind: "priority", priority },
    };
  }

  /** The groups of a task's labels, or the one for none. */
  static #labelSlots({ labels }: Task): Slot[] {
    return labels.length === 0
      ? [
          {
            key: "nolabel",
            title: "No Label",
            rank: "~",
            drop: { kind: "label", label: null },
          },
        ]
      : labels.map((name) => ({
          key: `@${name}`,
          title: `@${name}`,
          rank: name.toLowerCase(),
          drop: { kind: "label", label: name },
        }));
  }

  /** The groups a task falls in; a task with two labels is in both. */
  #slotsOf(
    task: Task,
    grouping: Exclude<Grouping, "default" | "none">,
  ): readonly Slot[] {
    switch (grouping) {
      case "date":
        return [this.#dateSlot(task)];
      case "priority":
        return [Arranger.#prioritySlot(task)];
      case "project":
        return [this.#projectSlot(task)];
      case "assignee":
        return [this.#assigneeSlot(task)];
      case "label":
        return Arranger.#labelSlots(task);
    }
  }

  /** Group tasks by one of the chosen groupings; a task with its sub-tasks goes where the most urgent of them would. */
  #regroup(
    trees: readonly (readonly TaskNode[])[],
    grouping: Exclude<Grouping, "default">,
  ): TaskGroup[] {
    if (grouping === "none") {
      return [
        {
          key: "all",
          title: null,
          sectionId: null,
          nodes: trees.flat(),
        },
      ];
    }
    const groups = new Map<string, { slot: Slot; nodes: TaskNode[] }>();
    for (const tree of trees) {
      const [top, ...under] = tree.map(({ task }) => task);
      for (const slot of top === undefined
        ? []
        : this.#slotsOf(Urgency.of(top, under), grouping)) {
        const entry = groups.get(slot.key) ?? { slot, nodes: [] };
        entry.nodes.push(...tree);
        groups.set(slot.key, entry);
      }
    }
    return [...groups.values()]
      .sort((a, b) => OrderKeys.compare(a.slot.rank, b.slot.rank))
      .map(({ slot, nodes }) => ({
        key: slot.key,
        title: slot.title,
        sectionId: null,
        nodes,
        ...(slot.projectId === undefined ? {} : { projectId: slot.projectId }),
        ...(slot.drop === undefined ? {} : { drop: slot.drop }),
      }));
  }

  /** Sort a group's nodes; sub-tasks stay under their task, sorted among themselves. */
  static #sortNodes(
    nodes: readonly TaskNode[],
    options: DisplayOptions,
  ): TaskNode[] {
    if (options.sorting === "default") {
      return [...nodes];
    }
    const tasks = nodes.map((node) => node.task);
    if (Arranger.#isTree(nodes)) {
      return Views.asTree(tasks, options.sorting, options.descending);
    }
    const sorted = TaskSorter.sort(tasks, options.sorting).map((task) => ({
      task,
      depth: 0,
    }));
    return options.descending ? sorted.reverse() : sorted;
  }

  /** Projects without their sections, for a board: a column for each, which takes tasks from the others. */
  static #asColumns(groups: readonly TaskGroup[]): TaskGroup[] {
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
}
