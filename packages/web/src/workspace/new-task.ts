/** @file A task while it is being added: what its line says, what was picked beside it, and its sub-tasks (P1). */

import {
  TaskLineParser,
  type LineContext,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import {
  Access,
  CommandRunner,
  ReadingContexts,
  TaskLineActions,
  type ActionContext,
  type AddDefaults,
  type Command,
} from "@waymark/sync";

/** Fields picked by hand. One that is not there follows the line, and then the view. */
export type Picks = {
  readonly [
    Field in
      | "projectId"
      | "sectionId"
      | "assigneeId"
      | "priority"
      | "labels"
      | "due"
      | "durationMinutes"
      | "deadline"
      | "reminders"
  ]?: Task[Field] | undefined;
};

/** Everything about a new task besides its line. */
export interface NewTaskExtra {
  readonly description: string;
  readonly picks: Picks;
  /** The lines of its sub-tasks, in order. */
  readonly subTasks: readonly string[];
  /** The section it is added in, unless it says another. */
  readonly sectionId?: string;
}

/** Makes a task from a line and what was picked beside it. */
export class NewTasks {
  /** A sub-task's defaults: it goes where its task is. */
  static readonly #nothingElse: AddDefaults = {
    projectId: null,
    sectionId: null,
    due: null,
    labels: [],
  };

  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Read the line of a sub-task, where a place is only text, as it goes where its task is. */
  static subTaskContext(
    { state, now }: Pick<ActionContext, "state" | "now">,
    projectId: string,
  ): LineContext {
    return {
      ...new ReadingContexts(state).forLine(now, [], projectId),
      projects: [],
      sections: new Map<string, readonly string[]>(),
    };
  }

  /** The changes some commands make to one task, to keep as picks. */
  static picksIn(commands: readonly Command[]): Picks {
    return commands.reduce<Picks>(
      (picks, command) =>
        command.type === "update" && command.target.kind === "task"
          ? { ...picks, ...command.target.changes }
          : picks,
      {},
    );
  }

  /** The task as it would be added now, for its fields to show. */
  soFar(draft: TaskDraft, defaults: AddDefaults, picks: Picks): Task | null {
    // Its place among others is not shown, and looking for it takes long in a long list.
    const state = { ...this.#context.state, task: new Map<string, Task>() };
    const extra = { description: "", picks };
    return new NewTasks({ ...this.#context, state }).#madeOf(
      draft,
      defaults,
      extra,
    ).task;
  }

  /** Commands adding a task with everything said about it, and its sub-tasks under it. */
  add(draft: TaskDraft, defaults: AddDefaults, extra: NewTaskExtra): Command[] {
    const { commands, task } = this.#madeOf(draft, defaults, extra);
    if (task === null) {
      return [];
    }
    const reading = NewTasks.subTaskContext(this.#context, task.projectId);
    const all = [...commands];
    let state = this.#context.state;
    let applied = 0;
    for (const line of extra.subTasks) {
      // Each is added after the ones before it, and finds the labels they made.
      state = all
        .slice(applied)
        .reduce(
          (now, command) => CommandRunner.applyTo(now, command).state,
          state,
        );
      applied = all.length;
      all.push(
        ...new TaskLineActions({ ...this.#context, state }).add(
          TaskLineParser.parse(line, reading),
          NewTasks.#nothingElse,
          { parentId: task.id },
        ),
      );
    }
    return all;
  }

  /** What a view gives, with what was picked in its place. */
  static #withPicks(defaults: AddDefaults, picks: Picks): AddDefaults {
    return {
      projectId: picks.projectId ?? defaults.projectId,
      sectionId:
        picks.sectionId === undefined ? defaults.sectionId : picks.sectionId,
      due: picks.due === undefined ? defaults.due : null,
      labels: picks.labels ?? defaults.labels,
    };
  }

  /** What a line says, with what was picked wherever it says nothing. */
  static #filledIn(draft: TaskDraft, picks: Picks): TaskDraft {
    return {
      ...draft,
      priority: draft.priority ?? picks.priority ?? null,
      due: draft.due ?? picks.due ?? null,
      durationMinutes: draft.durationMinutes ?? picks.durationMinutes ?? null,
      deadline: draft.deadline ?? picks.deadline ?? null,
      reminders: [...(picks.reminders ?? []), ...draft.reminders],
    };
  }

  /** Who was picked, where the line names nobody and they are in the task's project. */
  #pickedAssignee(
    task: Task,
    draft: TaskDraft,
    { assigneeId }: Picks,
  ): string | null {
    const { state } = this.#context;

    if (assigneeId === undefined || draft.assigneeName !== null) {
      return task.assigneeId ?? null;
    }
    const members = new Access(state).membersOf(task.projectId);
    return members.some(({ userId }) => userId === assigneeId)
      ? assigneeId
      : null;
  }

  /** The commands for the task itself, without its sub-tasks, and the task. */
  #madeOf(
    draft: TaskDraft,
    defaults: AddDefaults,
    { description, picks, sectionId }: Omit<NewTaskExtra, "subTasks">,
  ): { readonly commands: readonly Command[]; readonly task: Task | null } {
    const from =
      sectionId === undefined ? defaults : { ...defaults, sectionId };
    let task: Task | null = null;
    const commands = new TaskLineActions(this.#context)
      .add(NewTasks.#filledIn(draft, picks), NewTasks.#withPicks(from, picks), {
        description,
      })
      .map((command): Command => {
        if (command.type !== "put" || command.target.kind !== "task") {
          return command;
        }
        const { value } = command.target;
        task = {
          ...value,
          assigneeId: this.#pickedAssignee(value, draft, picks),
        };
        return { ...command, target: { kind: "task", value: task } };
      });
    return { commands, task };
  }
}
