/** @file The groups of a view. */

import {
  Dates,
  OrderKeys,
  type BuiltinView,
  type PlainDate,
  type Project,
  type Section,
  type Task,
} from "@waymark/core";
import {
  FocusMarks,
  Planner,
  ReadingContexts,
  WorkspaceStates,
  type WorkspaceState,
} from "@waymark/sync";

import { DateFormats, type DateText } from "./date-text.ts";
import { Ordering } from "./ordering.ts";
import { Teams } from "./teams.ts";
import { Views, type TaskGroup } from "./views.ts";

/** Puts a view's tasks into groups. */
export class ViewGroups {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Group a project's tasks by section, the unsectioned ones first. */
  static bySection(
    projectId: string,
    sections: readonly Section[],
    tasks: readonly Task[],
  ): TaskGroup[] {
    const kept = Map.groupBy(tasks, ({ sectionId }) => sectionId);
    return [
      {
        key: "none",
        title: null,
        sectionId: null,
        nodes: Views.asTree(kept.get(null) ?? []),
        drop: { kind: "section", projectId, sectionId: null },
      },
      ...sections.map((section) => ({
        key: section.id,
        title: section.name,
        sectionId: section.id,
        nodes: Views.asTree(kept.get(section.id) ?? []),
        drop: { kind: "section", projectId, sectionId: section.id } as const,
      })),
    ];
  }

  /** Every section that is not put away, in order, by the project it is in. */
  sectionsByProject(): ReadonlyMap<string, readonly Section[]> {
    const shown = [...this.#state.section.values()]
      .filter(({ deletedAt, archivedAt }) => (deletedAt ?? archivedAt) === null)
      .sort((a, b) => OrderKeys.compare(a.order, b.order));
    return Map.groupBy(shown, ({ projectId }) => projectId);
  }

  /** Tasks under the name of the project each is in, and there under its sections, also where they are empty, for tasks to be added there. */
  byProject(projects: readonly Project[], tasks: readonly Task[]): TaskGroup[] {
    const kept = new Map<string, Task[]>();
    for (const task of tasks) {
      const list = kept.get(task.projectId) ?? [];
      list.push(task);
      kept.set(task.projectId, list);
    }
    const sections = this.sectionsByProject();
    return projects.flatMap(({ id, name }) => {
      const own = sections.get(id) ?? [];
      const all = kept.get(id) ?? [];
      const [loose, ...inside] = ViewGroups.bySection(id, own, all);
      // What is in a section that was put away shows here too, so that everything is everything.
      const shown = new Set<string | null>(own.map((section) => section.id));
      const nodes = Views.asTree(
        all.filter(({ sectionId }) => !shown.has(sectionId)),
      );
      return loose === undefined
        ? []
        : [
            {
              ...loose,
              key: id,
              title: name,
              projectId: id,
              standing: true,
              nodes,
            },
            ...inside.map((section) => ({ ...section, within: id })),
          ];
    });
  }

  /** A built-in view's groups. */
  builtin(
    grouping: BuiltinView["grouping"],
    tasks: readonly Task[],
    now: Date,
  ): TaskGroup[] {
    const today = new ReadingContexts(this.#state).localDate(now);
    switch (grouping) {
      case "day":
        return ViewGroups.#byDay(tasks, today, DateFormats.textOf(this.#state));
      case "overdueToday":
        return this.#todayGroups(tasks, today);
      case "project":
        return this.byProject(this.#projectsInOrder(), tasks);
      case "none":
        return [];
    }
  }

  /** The day a task stands on: what has no date is there for its deadline. */
  static #dayOf({ due, deadline }: Task): string {
    return due?.date ?? deadline ?? "";
  }

  /** Group dated tasks by day, overdue first. */
  static #byDay(
    tasks: readonly Task[],
    today: PlainDate,
    dates: DateText,
  ): TaskGroup[] {
    const todayIso = Dates.format(today);
    const groups = new Map<string, Task[]>();
    for (const task of tasks) {
      const date = ViewGroups.#dayOf(task);
      const key = date < todayIso ? "overdue" : date;
      groups.set(key, [...(groups.get(key) ?? []), task]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) =>
        a === "overdue" ? -1 : b === "overdue" ? 1 : OrderKeys.compare(a, b),
      )
      .map(([key, list]) => ({
        key,
        title:
          key === "overdue"
            ? "Overdue"
            : dates.heading(Dates.parse(key), today),
        sectionId: null,
        nodes: Views.flat(list).sort((a, b) =>
          OrderKeys.compare(
            ViewGroups.#dayOf(a.task),
            ViewGroups.#dayOf(b.task),
          ),
        ),
        ...(key === "overdue"
          ? { foldedAtFirst: true }
          : { drop: { kind: "date", date: key } as const }),
      }));
  }

  /** Today's tasks: what was chosen to focus on, then what is late, then the rest; in each the most urgent first. */
  #todayGroups(tasks: readonly Task[], today: PlainDate): TaskGroup[] {
    const todayIso = Dates.format(today);
    const marks = new FocusMarks(this.#state, today);
    const parts = Map.groupBy(tasks, (task) =>
      marks.has(task)
        ? "focus"
        : Planner.dayOf(task) < todayIso
          ? "overdue"
          : "today",
    );
    const { focus = [], overdue = [] } = Object.fromEntries(parts);
    const groups: TaskGroup[] = [];
    if (focus.length > 0) {
      groups.push({
        key: "focus",
        title: "Focus",
        sectionId: null,
        nodes: Views.flat(focus, "urgent"),
        drop: { kind: "focus" },
      });
    }
    if (overdue.length > 0) {
      groups.push({
        key: "overdue",
        title: "Overdue",
        sectionId: null,
        nodes: Views.flat(overdue, "urgent"),
      });
    }
    groups.push({
      key: "today",
      title:
        groups.length > 0
          ? DateFormats.textOf(this.#state).heading(today, today)
          : null,
      sectionId: null,
      nodes: Views.flat(parts.get("today") ?? [], "urgent"),
      drop: { kind: "date", date: todayIso },
    });
    return groups;
  }

  /** Every project that is not put away, the Inbox first, then the user's own, then those in teams. */
  #projectsInOrder(): Project[] {
    const own = new Ordering(this.#state)
      .projectTree()
      .map(({ project }) => project);
    const inbox = WorkspaceStates.inboxOf(this.#state);
    return [
      ...(inbox === undefined ? [] : [inbox]),
      ...own,
      ...new Teams(this.#state)
        .all()
        .flatMap((team) => new Teams(this.#state).projectsOf(team.id)),
    ];
  }
}
