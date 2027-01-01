/** @file Commands behind a task line: a new task, or an edit of one (P8). */

import { Dates } from "@waymark/core";
import type { Due, Task, TaskDraft } from "@waymark/core";

import type { Command, UpdateTarget } from "../commands.ts";
import { WorkspaceStates } from "../state.ts";
import type { ActionContext } from "./action-context.ts";
import { ReadingContexts } from "./context.ts";
import { Destinations } from "./destinations.ts";
import { Lookup } from "./entities.ts";
import { EntityActions } from "./entity-actions.ts";
import { LabelNames } from "./label-names.ts";
import { Assignees } from "./people.ts";
import { Placing, type Spot } from "./placing.ts";

/** Defaults for tasks added from a view. */
export interface AddDefaults {
  readonly projectId: string | null;
  readonly sectionId: string | null;
  readonly due: "today" | Due | null;
  readonly labels: readonly string[];
}

/** Where a new task goes, beyond what its line says. */
export interface Placement {
  readonly parentId?: string | null;
  readonly sectionId?: string | null;
  readonly description?: string;
  /** The task it comes right after, where that is in the same place; else it comes last. */
  readonly afterId?: string;
}

/** Fields of a task to change. */
type TaskChanges = Extract<UpdateTarget, { kind: "task" }>["changes"];

/** Makes the commands for what a task line says. */
export class TaskLineActions {
  /** What only makes sense together: a section, a parent, and a person belong to a project. */
  static readonly #place: readonly (keyof TaskChanges)[] = [
    "projectId",
    "sectionId",
    "parentId",
    "assigneeId",
  ];

  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands adding a task from a parsed line. */
  add(
    draft: TaskDraft,
    defaults: AddDefaults,
    placement: Placement = {},
  ): Command[] {
    const labels = new LabelNames(this.#context).ensure([
      ...draft.labels,
      ...defaults.labels,
    ]);
    const parentKey = placement.parentId ?? null;
    const parent =
      parentKey === null ? undefined : this.#context.state.task.get(parentKey);
    const where =
      parent === undefined
        ? this.#destination(draft, defaults, placement)
        : { projectId: parent.projectId, sectionId: parent.sectionId };
    const parentId = parent?.id ?? null;
    const { order, room } = this.#orderAt({ ...where, parentId }, placement);
    const task: Task = {
      ...new EntityActions(this.#context).base(),
      title: draft.title,
      description: placement.description ?? "",
      projectId: where.projectId,
      sectionId: where.sectionId,
      parentId,
      order,
      priority: draft.priority ?? 4,
      labels: labels.names,
      assigneeId: new Assignees(this.#context.state).find(
        where.projectId,
        draft.assigneeName,
      ),
      due: this.#dueFor(
        draft,
        TaskLineActions.#withoutDateForSubtask(defaults, parent),
      ),
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      reminders: draft.reminders,
      uncompletable: draft.uncompletable,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
    };
    return [
      ...labels.commands,
      ...room,
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "task", value: task },
      },
    ];
  }

  /**
   * Commands applying an edited task line to a task (P8). Given the line as it was shown, only
   * what was edited is written, so what changed elsewhere meanwhile stays.
   */
  editLine(
    task: Task,
    draft: TaskDraft,
    shown: TaskDraft | null = null,
  ): Command[] {
    const edited = this.#lineChanges(task, draft);
    const before =
      shown === null ? null : this.#lineChanges(task, shown).changes;
    const differs = (name: keyof TaskChanges): boolean =>
      before === null ||
      JSON.stringify(edited.changes[name]) !== JSON.stringify(before[name]);
    const moved = differs("projectId") || differs("sectionId");
    const changes = Object.fromEntries(
      Object.entries(edited.changes).filter(([name]) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the names are those of the changes above
        const field = name as keyof TaskChanges;
        return (
          differs(field) || (moved && TaskLineActions.#place.includes(field))
        );
      }),
    );
    return Object.keys(changes).length === 0
      ? []
      : [
          ...edited.commands,
          new EntityActions(this.#context).update({
            kind: "task",
            id: task.id,
            changes,
          }),
        ];
  }

  /** The order key of a new task at a spot, and what makes room for it. */
  #orderAt(
    spot: Spot,
    { afterId }: Placement,
  ): { readonly order: string; readonly room: readonly Command[] } {
    const placing = new Placing(this.#context);
    const open = placing.siblingsAt(spot, "");
    const at = open.findIndex(({ id }) => id === afterId);
    if (at !== -1) {
      const { order, moved } = Placing.keyBefore(
        open,
        open[at + 1]?.id ?? null,
      );
      return { order, room: placing.makeRoom(moved) };
    }
    const siblings = Lookup.live(this.#context.state.task).filter(
      (task) =>
        task.projectId === spot.projectId &&
        task.parentId === spot.parentId &&
        task.sectionId === spot.sectionId,
    );
    return { order: Lookup.keyAfterLast(siblings), room: [] };
  }

  /** The project and section a draft names, falling back to the defaults and then the Inbox. */
  #destination(
    draft: TaskDraft,
    defaults: AddDefaults,
    placement: Placement,
  ): { projectId: string; sectionId: string | null } {
    const projectId = new Destinations(this.#context.state).projectIdFor(
      draft.projectName,
      defaults.projectId,
    );
    if (draft.sectionName !== null) {
      return {
        projectId,
        sectionId:
          new Destinations(this.#context.state).sectionNamed(
            projectId,
            draft.sectionName,
            defaults.sectionId,
          )?.id ?? null,
      };
    }
    return {
      projectId,
      sectionId:
        projectId === defaults.projectId
          ? (placement.sectionId ?? defaults.sectionId)
          : null,
    };
  }

  /** The due date for a new task: the line's, or else the view's. */
  #dueFor(draft: TaskDraft, defaults: AddDefaults): Due | null {
    if (draft.due !== null || defaults.due === null) {
      return draft.due;
    }
    if (defaults.due !== "today") {
      return defaults.due;
    }
    return {
      date: Dates.format(
        new ReadingContexts(this.#context.state).localDate(this.#context.now),
      ),
      time: null,
      recurrence: null,
      text: "today",
    };
  }

  /** Sub-tasks do not inherit the view's date default. */
  static #withoutDateForSubtask(
    defaults: AddDefaults,
    parent: Task | undefined,
  ): AddDefaults {
    return parent === undefined ? defaults : { ...defaults, due: null };
  }

  /** What a whole task line says about a task, and commands for labels that are new. */
  #lineChanges(
    task: Task,
    draft: TaskDraft,
  ): { readonly changes: TaskChanges; readonly commands: readonly Command[] } {
    const labels = new LabelNames(this.#context).ensure(draft.labels);
    const named =
      draft.projectName === null
        ? WorkspaceStates.inboxOf(this.#context.state)
        : new Lookup(this.#context.state).projectNamed(
            draft.projectName,
            task.projectId,
          );
    const projectId = named?.id ?? task.projectId;
    const sectionId =
      draft.sectionName === null
        ? null
        : (new Destinations(this.#context.state).sectionNamed(
            projectId,
            draft.sectionName,
            task.sectionId,
          )?.id ?? null);
    return {
      commands: labels.commands,
      changes: {
        title: draft.title,
        priority: draft.priority ?? 4,
        projectId,
        sectionId,
        parentId: projectId === task.projectId ? task.parentId : null,
        labels: labels.names,
        assigneeId: new Assignees(this.#context.state).find(
          projectId,
          draft.assigneeName,
        ),
        due: draft.due,
        deadline: draft.deadline,
        durationMinutes: draft.durationMinutes,
        reminders: draft.reminders,
        uncompletable: draft.uncompletable,
      },
    };
  }
}
