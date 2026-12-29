/** @file Where new tasks go: the lines that add to a list, and what a task gets from where the keys are (P1). */

import { Dates, type PlainDate, type Task } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import type { AddDefaults, WorkspaceState } from "@waymark/sync";

import type { DisplayOptions } from "./arrange.ts";
import { ViewContents } from "./view-contents.ts";
import {
  Views,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "./views.ts";

/** The project a new task goes to, and the section in it. */
export type AddPlace = Pick<AddDefaults, "sectionId"> & {
  readonly projectId: string;
};

/** The lines a view has for adding tasks. */
export interface AddLines {
  /** Whether it has one of its own, for a task that goes to none of its groups. */
  readonly own: boolean;
  /** Where the line at the end of a group adds, by the key of the group; the others have none. */
  readonly groups: ReadonlyMap<string, AddPlace>;
}

/** What the keys are at. */
export interface AddSpot {
  readonly task?: Task | undefined;
  readonly group?: TaskGroup | undefined;
}

/** Finds where new tasks go. */
export class AddPlaces {
  /** A view that takes no tasks. */
  static readonly none: AddLines = { own: false, groups: new Map() };

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The lines of a view: one at the end of every project and section that takes tasks, and its own unless one of those does the same. A table and a calendar have only their own. */
  linesOf(
    ref: ViewRef,
    view: ResolvedView,
    layout: DisplayOptions["layout"],
  ): AddLines {
    if (Views.isRecord(ref)) {
      return AddPlaces.none;
    }
    const own = new ViewContents(this.#state).canAdd(ref, view);
    if (layout !== "list" && layout !== "board") {
      return { own, groups: new Map() };
    }
    const groups = new Map(
      view.groups.flatMap((group) => {
        const place = this.#placeOf(group);
        return place === null ? [] : [[group.key, place] as const];
      }),
    );
    const inbox = WorkspaceStates.inboxOf(this.#state)?.id;
    // Only where the Inbox is always listed: a line that came and went would take what is typed along.
    const isTwice = view.groups.some(
      (group) => group.standing === true && group.projectId === inbox,
    );
    return {
      own: own && !isTwice,
      groups,
    };
  }

  /**
   * What a task gets when it is added from anywhere: the project, section, day, and label of what
   * the keys are at, and the rest from the page. Where neither says a project, it goes to the Inbox.
   */
  defaultsAt(
    ref: ViewRef,
    view: ResolvedView,
    { task, group }: AddSpot,
    today: PlainDate,
  ): AddDefaults {
    const page = new ViewContents(this.#state).canAdd(ref, view)
      ? view.defaults
      : Views.noDefaults;
    const place =
      task === undefined
        ? group === undefined
          ? null
          : this.#placeOf(group)
        : this.#placeOfTask(task);
    return {
      ...page,
      ...AddPlaces.#saidBy(group, page, Dates.format(today)),
      ...place,
    };
  }

  /** The day or label that a group stands for. */
  static #saidBy(
    group: TaskGroup | undefined,
    page: AddDefaults,
    today: string,
  ): Partial<AddDefaults> {
    const drop = group?.drop;
    if (drop?.kind === "date") {
      const { date } = drop;
      return {
        due:
          date === null
            ? null
            : date === today
              ? "today"
              : { date, time: null, recurrence: null, text: date },
      };
    }
    return drop?.kind === "label" && drop.label !== null
      ? { labels: [...new Set([...page.labels, drop.label])] }
      : {};
  }

  /** The project and section a group stands for, if tasks can be added there. */
  #placeOf({ sectionId, projectId }: TaskGroup): AddPlace | null {
    const inside =
      sectionId === null
        ? projectId
        : this.#state.section.get(sectionId)?.projectId;
    return inside === undefined ? null : this.#taken(inside, sectionId);
  }

  /** The project and section a task is in, if tasks can be added there. */
  #placeOfTask({ projectId, sectionId }: Task): AddPlace | null {
    const section = this.#state.section.get(sectionId ?? "");
    const isThere =
      section?.deletedAt === null && (section.archivedAt ?? null) === null;
    return this.#taken(projectId, isThere ? sectionId : null);
  }

  /** A place, unless its project takes no tasks. */
  #taken(projectId: string, sectionId: string | null): AddPlace | null {
    return new ViewContents(this.#state).areTakenBy(projectId)
      ? { projectId, sectionId }
      : null;
  }
}
