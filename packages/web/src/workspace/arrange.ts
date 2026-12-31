/** @file Apply a view's saved display options: grouping, sorting, and completed tasks. */

import {
  Dates,
  OrderKeys,
  type Column,
  type DisplaySettings,
  type Grouping,
  type Layout,
  type PlainDate,
  type SortMode,
  type Sorting,
  type Task,
} from "@waymark/core";
import { Planner, type WorkspaceState } from "@waymark/sync";

import { DateFormats } from "./date-text.ts";
import { People } from "./people.ts";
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

  /** Every task a view is about, once each. */
  static tasksOf(view: ResolvedView): Task[] {
    const seen = new Map<string, Task>();
    for (const { task, isExtra } of view.groups.flatMap(({ nodes }) => nodes)) {
      if (isExtra !== true) {
        seen.set(task.id, task);
      }
    }
    return [...seen.values()];
  }

  /** The day group a task falls in, by its date, or else by its deadline. */
  #dateSlot(task: Task, order: SortMode): Slot {
    const todayIso = Dates.format(this.#context.today);
    // Today is about the day a task needs a look, and other views about the day it is planned for.
    const first = Planner.dayOf(task);
    const date =
      order === "urgent" && first !== Planner.never
        ? first
        : (task.due?.date ?? task.deadline);
    if (date === null) {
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
        : this.#regrouped(view, options.grouping);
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
    return options.sorting === "default"
      ? { ...view, groups, order: Arranger.#orderIn(view, options.grouping) }
      : {
          ...view,
          groups,
          order: options.sorting,
          reversed: options.descending,
        };
  }

  /** The order a view has in a grouping: within a day the time comes first, except where what is urgent does. */
  static #orderIn(view: ResolvedView, grouping: Grouping): SortMode {
    return grouping === "date" && !["urgent", "day"].includes(view.order ?? "")
      ? "smart"
      : (view.order ?? "smart");
  }

  /** Whether nodes are a tree with sub-tasks under their task, and not a flat list of matches. */
  static #isTree(nodes: readonly TaskNode[]): boolean {
    return nodes.some(({ isParent }) => isParent === true);
  }

  /** Tasks in an order: as a tree, or flat. */
  static #laidOut(
    tasks: readonly Task[],
    isTree: boolean,
    order: SortMode,
    descending = false,
  ): TaskNode[] {
    if (isTree) {
      return Views.asTree(tasks, order, descending);
    }
    const nodes = Views.flat(tasks, order);
    return descending ? nodes.reverse() : nodes;
  }

  /** What a view shows as pieces that stay together: a task with all that is under it, or in a flat list each task. */
  static #treesOf(view: ResolvedView, order: SortMode): TaskNode[][] {
    const trees: TaskNode[][] = [];
    for (const node of Arranger.#laidOut(
      Arranger.tasksOf(view),
      view.groups.some(({ nodes }) => Arranger.#isTree(nodes)),
      order,
    )) {
      if (node.depth === 0) {
        trees.push([]);
      }
      trees.at(-1)?.push(node);
    }
    return trees;
  }

  /** A view's tasks in one of the chosen groupings, after the focus of the day, which stays first. */
  #regrouped(
    view: ResolvedView,
    grouping: Exclude<Grouping, "default">,
  ): TaskGroup[] {
    const focus = view.groups.filter(({ drop }) => drop?.kind === "focus");
    const rest = view.groups.filter((group) => !focus.includes(group));
    const order = Arranger.#orderIn(view, grouping);
    const isFolded = view.groups.some(
      ({ key, foldedAtFirst }) => key === "overdue" && foldedAtFirst === true,
    );
    const groups = this.#regroup(
      Arranger.#treesOf({ ...view, groups: rest }, order),
      grouping,
      order,
    ).map((group) =>
      isFolded && group.key === "overdue"
        ? { ...group, foldedAtFirst: true }
        : group,
    );
    return [
      ...focus,
      ...(focus.length === 0
        ? groups
        : groups.map((group) => ({ ...group, title: group.title ?? "Other" }))),
    ];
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
    order: SortMode,
  ): readonly Slot[] {
    switch (grouping) {
      case "date":
        return [this.#dateSlot(task, order)];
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

  /** The groups a task with its sub-tasks falls in: by day or priority that of the most urgent of them, and else those of the task at the top. */
  #slotsOfTree(
    tree: readonly TaskNode[],
    grouping: Exclude<Grouping, "default" | "none">,
    order: SortMode,
  ): readonly Slot[] {
    const byUrgency = grouping === "date" || grouping === "priority";
    const slots = (byUrgency ? tree : tree.slice(0, 1)).flatMap(({ task }) =>
      this.#slotsOf(task, grouping, order),
    );
    return byUrgency
      ? slots.sort((a, b) => OrderKeys.compare(a.rank, b.rank)).slice(0, 1)
      : slots;
  }

  /** Group tasks by one of the chosen groupings; a task with its sub-tasks goes where the most urgent of them would. */
  #regroup(
    trees: readonly (readonly TaskNode[])[],
    grouping: Exclude<Grouping, "default">,
    order: SortMode,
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
      for (const slot of this.#slotsOfTree(tree, grouping, order)) {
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
    return options.sorting === "default"
      ? [...nodes]
      : Arranger.#laidOut(
          nodes.map(({ task }) => task),
          Arranger.#isTree(nodes),
          options.sorting,
          options.descending,
        );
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
