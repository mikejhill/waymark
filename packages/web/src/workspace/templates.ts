/** @file Templates and CSV files: take a list out of a project as rows, and put rows into one. */

import {
  CsvWriter,
  Dates,
  OrderKeys,
  TaskSorter,
  type CsvTask,
  type PlainDate,
  type Section,
  type Task,
  type Template,
} from "@waymark/core";
import { Lookup, type WorkspaceState } from "@waymark/sync";

import { People } from "./people.ts";

/** The templates there are, and projects as templates. */
export class TemplateLists {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The first day anything in a list is due, which a template counts from; today when nothing is. */
  static firstDay(rows: readonly CsvTask[], today: PlainDate): PlainDate {
    const days = rows.flatMap((row) => {
      if (row.kind === "section") {
        return [];
      }
      const { due, deadline, reminders } = row.fields;
      const own = reminders.map((item) =>
        item.kind === "at" ? item.due : null,
      );
      return [
        deadline,
        ...[due, ...own].map((at) =>
          at?.recurrence === null ? at.date : null,
        ),
      ];
    });
    const [first] = days.filter((day) => day !== null).sort();
    return first === undefined ? today : Dates.parse(first);
  }

  /** The user's templates and their teams', in order. */
  all(): Template[] {
    return Lookup.live(this.#state.template).sort((a, b) =>
      OrderKeys.compare(a.order, b.order),
    );
  }

  /** A project's unarchived sections, in order. */
  sectionsOf(projectId: string): Section[] {
    return Lookup.live(this.#state.section)
      .filter(
        (section) =>
          section.projectId === projectId && section.archivedAt === null,
      )
      .sort((a, b) => OrderKeys.compare(a.order, b.order));
  }

  /** A project's sections and open tasks as rows, folded ones included. */
  rowsOf(projectId: string): CsvTask[] {
    const open = Lookup.live(this.#state.task).filter(
      (task) => task.projectId === projectId && task.completedAt === null,
    );
    const ids = new Set(open.map(({ id }) => id));
    // A task whose parent is finished stands on its own.
    const placeOf = (task: Task): string =>
      task.parentId !== null && ids.has(task.parentId)
        ? task.parentId
        : `in ${task.sectionId ?? ""}`;
    const places = Map.groupBy(open, placeOf);
    const under = (place: string, depth: number): CsvTask[] =>
      TaskSorter.sort(places.get(place) ?? [], "manual").flatMap((task) => [
        {
          kind: "task",
          depth,
          description: task.description,
          fields: {
            ...task,
            reminders: task.reminders ?? [],
            assigneeName: new People(this.#state).assigneeName(task),
          },
        },
        ...under(task.id, depth + 1),
      ]);
    return [
      ...under("in ", 0),
      ...this.sectionsOf(projectId).flatMap(({ id, name }): CsvTask[] => [
        { kind: "section", name },
        ...under(`in ${id}`, 0),
      ]),
    ];
  }

  /** A project's open tasks as a CSV file. */
  csvOf(projectId: string): string {
    return CsvWriter.write(this.rowsOf(projectId));
  }
}
