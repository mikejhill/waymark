/** @file Resolve what a view shows: its title, its query, and its grouped tasks (P2). */

import {
  OrderKeys,
  TaskSorter,
  type BuiltinViewId,
  type Priority,
  type SortMode,
  type Task,
} from "@waymark/core";
import type { AddDefaults } from "@waymark/sync";

import type { QueryProblem } from "./filters.ts";
import { Urgency } from "./urgency.ts";

/** A part of Settings. */
export type SettingsSection = (typeof Views.settingsSections)[number][0];

/** Identifies what the main pane shows. */
export type ViewRef =
  | { readonly kind: "builtin"; readonly id: BuiltinViewId }
  | { readonly kind: "project"; readonly id: string }
  | { readonly kind: "team"; readonly id: string }
  | { readonly kind: "label"; readonly name: string }
  | { readonly kind: "saved"; readonly id: string }
  | { readonly kind: "query"; readonly query: string }
  | { readonly kind: "trash" }
  | { readonly kind: "completed" }
  /** Lists kept to start projects from. */
  | { readonly kind: "templates" }
  /** Reminders that went off, and what others did. */
  | { readonly kind: "notifications" }
  /** What the account is set to, one part at a time. */
  | { readonly kind: "settings"; readonly section: SettingsSection }
  /** How to use Waymark; a part of it is shown first, if one is named. */
  | { readonly kind: "help"; readonly part?: string }
  /** Every list of places, and which of them the sidebar shows. */
  | {
      readonly kind: "manage";
      /** Which list; the projects when there is none. */
      readonly part?: string;
      /** Whether the field for a new one is open. */
      readonly adding?: boolean;
    }
  /** What is new in each version. */
  | { readonly kind: "changes" }
  /** Goals and streaks, for people who turn them on. */
  | { readonly kind: "progress" }
  /** What happened, everywhere or in one project, team, or task. */
  | {
      readonly kind: "history";
      readonly of: "all" | "project" | "task";
      readonly id: string;
    };

/** A view of something other than open tasks, such as what was deleted, finished, or done. */
export type RecordRef = Extract<
  ViewRef,
  {
    kind:
      | "trash"
      | "completed"
      | "progress"
      | "history"
      | "templates"
      | "notifications"
      | "settings"
      | "help"
      | "manage"
      | "changes";
  }
>;

/** A task with the sub-tasks shown under it. */
export interface TaskNode {
  readonly task: Task;
  readonly depth: number;
  /** Whether sub-tasks come after it in the tree, or would if it were not folded. */
  readonly isParent?: boolean;
  /** Whether it is there only with the task it is under, and the view is not about it. */
  readonly isExtra?: boolean;
}

/** A titled group of tasks. */
export interface TaskGroup {
  readonly key: string;
  readonly title: string | null;
  /** The section a group stands for, so tasks can be added to it. */
  readonly sectionId: string | null;
  readonly nodes: readonly TaskNode[];
  /** What dropping a task into this group changes; absent where a drop means nothing. */
  readonly drop?: DropTarget;
  /** Whether it is folded until the reader opens it. */
  readonly foldedAtFirst?: boolean;
  /** The project a heading stands for, among others in the view. */
  readonly projectId?: string;
  /** Whether a list shows it also while it is empty, as a page of everything does. */
  readonly standing?: boolean;
  /** The key of the project's group that a section is under, where a view has several projects. */
  readonly within?: string;
  /** How many tasks are under the heading, also in what is under it. */
  readonly count?: number;
  /** Whether it is folded away and where that is kept; absent when it cannot be. */
  readonly fold?: {
    readonly place: {
      readonly kind: "section" | "project" | "named";
      readonly id: string;
      /** Whether what is kept is that it is open, for a group that is folded at first. */
      readonly opened?: boolean;
    };
    readonly folded: boolean;
  };
}

/** What a group stands for when a task is dragged into it. */
export type DropTarget =
  | {
      readonly kind: "section";
      readonly projectId: string;
      readonly sectionId: string | null;
    }
  | { readonly kind: "date"; readonly date: string | null }
  | { readonly kind: "focus" }
  | { readonly kind: "priority"; readonly priority: Priority }
  | { readonly kind: "project"; readonly projectId: string }
  | { readonly kind: "assignee"; readonly userId: string | null }
  | { readonly kind: "label"; readonly label: string | null };

/** Everything the main pane renders. */
export interface ResolvedView {
  readonly title: string;
  readonly query: string;
  readonly error: QueryProblem | null;
  readonly groups: readonly TaskGroup[];
  /** How it sorts its tasks, also when they are grouped another way; by date unless it says. */
  readonly order?: SortMode;
  /** Whether that order was turned around. */
  readonly reversed?: boolean;
  readonly count: number;
  readonly defaults: AddDefaults;
  readonly editableQuery: boolean;
}

/** What all views have in common. */
export class Views {
  /** The parts of Settings, in the order they are listed. */
  static readonly settingsSections = [
    ["general", "General"],
    ["appearance", "Appearance"],
    ["notifications", "Notifications"],
    ["security", "Security"],
    ["people", "People"],
    ["data", "Your Data"],
    ["integrations", "Integrations"],
  ] as const;
  static readonly #recordKinds: readonly RecordRef["kind"][] = [
    "trash",
    "completed",
    "progress",
    "history",
    "templates",
    "notifications",
    "settings",
    "help",
    "manage",
    "changes",
  ];
  /** What a task gets from a view that says nothing about new ones. */
  static readonly noDefaults: AddDefaults = {
    projectId: null,
    sectionId: null,
    due: null,
    labels: [],
  };
  /** History and progress list no tasks, so as views of tasks they are empty. */
  static readonly noTasks: ResolvedView = {
    title: "",
    query: "",
    error: null,
    groups: [],
    count: 0,
    defaults: Views.noDefaults,
    editableQuery: false,
  };
  /** What tasks outside every section are under, once a project has sections. */
  static readonly #loose = "No Section";

  /** True for views of something other than open tasks. */
  static isRecord(ref: ViewRef): ref is RecordRef {
    return Views.#recordKinds.some((kind) => kind === ref.kind);
  }

  /** Quote a name for a query when it contains anything but letters, digits, and dashes. */
  static quoteName(name: string): string {
    return /^[\p{L}\p{N}_-]+$/u.test(name) ? name : `"${name}"`;
  }

  /** The query that finds every word typed, in any order, wherever text is kept. */
  static searchQuery(typed: string): string {
    return `search: ${typed.trim().replaceAll(/[&|!(),"\\]/g, String.raw`\$&`)}`;
  }

  /** Order tasks as a tree: each parent followed by its sub-tasks, also when it is folded. The order is among siblings, each as urgent as the most urgent under it. */
  static asTree(
    tasks: readonly Task[],
    order: SortMode = "manual",
    descending = false,
  ): TaskNode[] {
    const ids = new Set(tasks.map((task) => task.id));
    const children = new Map<string | null, Task[]>();
    for (const task of tasks) {
      const parent =
        task.parentId !== null && ids.has(task.parentId) ? task.parentId : null;
      children.set(parent, [...(children.get(parent) ?? []), task]);
    }
    const urgent = (task: Task): Task =>
      Urgency.of(task, (children.get(task.id) ?? []).map(urgent));
    const nodes: TaskNode[] = [];
    const visit = (parent: string | null, depth: number): void => {
      const siblings = children.get(parent) ?? [];
      const own = new Map(siblings.map((task) => [task.id, task]));
      const sorted = TaskSorter.sort(
        // What is put in order by hand takes no urgency, and is most of what is shown.
        order === "manual" ? siblings : siblings.map(urgent),
        order,
      ).flatMap(({ id }) => own.get(id) ?? []);
      for (const task of descending ? sorted.reverse() : sorted) {
        nodes.push({ task, depth, isParent: children.has(task.id) });
        visit(task.id, depth + 1);
      }
    };
    visit(null, 0);
    return nodes;
  }

  /** Flat nodes, by date unless said otherwise. */
  static flat(tasks: readonly Task[], order: SortMode = "smart"): TaskNode[] {
    return TaskSorter.sort(tasks, order).map((task) => ({ task, depth: 0 }));
  }

  /** A query on one line, as its field shows it, so that an error's place is the same in both. */
  static oneLine(query: string): string {
    return query.replace(/[\r\n]/g, " ");
  }

  /** How many tasks a group lists, without the sub-tasks shown under one of them. */
  static topCount({ nodes }: TaskGroup): number {
    // By their parents and not by depth, as a sorted list shows sub-tasks without it.
    const listed = new Set(nodes.map(({ task }) => task.id));
    return nodes.filter(({ task }) => !listed.has(task.parentId ?? "")).length;
  }

  /** What a group stands under; null for a group that needs no heading. */
  static headingOf(
    group: TaskGroup,
    groups: readonly TaskGroup[],
  ): string | null {
    if (group.title !== null) {
      return group.title;
    }
    return groups.some(({ sectionId }) => sectionId !== null)
      ? Views.#loose
      : null;
  }

  /** How many tasks groups list, without the sub-tasks shown under one of them. */
  static countOf(groups: readonly TaskGroup[]): number {
    return groups.reduce((sum, group) => sum + Views.topCount(group), 0);
  }

  /** Tasks ordered by completion time, newest first. */
  static newestFirst(tasks: readonly Task[]): Task[] {
    return [...tasks].sort((a, b) =>
      OrderKeys.compare(b.completedAt ?? "", a.completedAt ?? ""),
    );
  }
}
