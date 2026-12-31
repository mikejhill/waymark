/** @file Writes tasks that were spoken as the lines someone would have typed. */

import {
  TaskLineParser,
  TaskLineText,
  type DateWording,
  type Due,
  type LineContext,
  type LineFields,
  type Priority,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";

import type { Spoken, SpokenTask } from "../sync/index.ts";
import {
  ListMarkup,
  NewTasks,
  ReadingContexts,
  type ActionContext,
  type AddDefaults,
} from "../workspace/index.ts";

/** One task as it is typed. */
interface SpokenLine {
  readonly text: string;
  readonly description: string;
  readonly subTasks: readonly string[];
}

/** Writes tasks that were spoken as the lines someone would have typed. */
export class SpokenLines {
  static readonly #priorities: readonly Priority[] = [1, 2, 3];

  readonly #context: ActionContext;
  readonly #tidied: boolean;
  readonly #tasks: readonly SpokenTask[];

  constructor(context: ActionContext, { tasks, tidied }: Spoken) {
    this.#context = context;
    this.#tasks = tasks;
    this.#tidied = tidied;
  }

  /** The only task, with what it gets from where it is added; null when there are more or none. */
  single(defaults: AddDefaults): SpokenLine | null {
    const [task] = this.#tasks;
    if (task === undefined || this.#tasks.length > 1) {
      return null;
    }
    const reading = this.#reading();
    const line = this.#lineOf(task, reading);
    const said = TaskLineParser.parse(line, reading);
    const made = new NewTasks(this.#context).soFar(said, defaults, {});
    const more = made === null ? "" : this.#placeOf(made, said, reading);
    return {
      ...this.#restOf(task),
      text: [line, more].filter((words) => words !== "").join(" "),
    };
  }

  /** The words for what a task gets from where it is added, besides what was said. */
  #placeOf(made: Task, said: TaskDraft, reading: LineContext): string {
    return SpokenLines.#write(
      {
        ...(said.projectName === null ? this.#namesOf(made) : {}),
        labels: made.labels.filter((label) => !said.labels.includes(label)),
        due: said.due === null ? made.due : null,
      },
      reading,
    ).trim();
  }

  /** The project and section of a task; the Inbox goes without saying. */
  #namesOf({
    projectId,
    sectionId,
  }: Task): Pick<LineFields, "projectName" | "sectionName"> {
    const { state } = this.#context;
    const isInbox = projectId === WorkspaceStates.inboxOf(state)?.id;
    return {
      projectName: isInbox
        ? null
        : (state.project.get(projectId)?.name ?? null),
      sectionName: state.section.get(sectionId ?? "")?.name ?? null,
    };
  }

  /** All of them as the text of a list. */
  list(): string {
    const reading = this.#reading();
    return ListMarkup.write(
      this.#tasks.flatMap((task) => {
        const { description, subTasks } = this.#restOf(task);
        return [
          {
            kind: "task",
            depth: 0,
            text: this.#lineOf(task, reading),
            description,
          } as const,
          ...subTasks.map(
            (text) =>
              ({ kind: "task", depth: 1, text, description: "" }) as const,
          ),
        ];
      }),
    );
  }

  /** What a line is read with. */
  #reading(): LineContext {
    const { state, now } = this.#context;
    return new ReadingContexts(state).forLine(now, [], null);
  }

  /** What stands under the line. */
  #restOf({
    description,
    subTasks,
  }: SpokenTask): Pick<SpokenLine, "description" | "subTasks"> {
    const reading = NewTasks.subTaskContext(this.#context, "");
    return {
      description: description ?? "",
      subTasks: subTasks.map((text) => TaskLineText.escapeTitle(text, reading)),
    };
  }

  /** A task as its line. */
  #lineOf(task: SpokenTask, reading: LineContext): string {
    // Words nobody has read yet can still say when, and where to.
    if (!this.#tidied) {
      return task.title;
    }
    const when = SpokenLines.#read(task.when, "", reading);
    const end = SpokenLines.#read(task.deadline, "by ", reading);
    const fields = {
      // A day that cannot be read stays in the words, where it is seen.
      title: [task.title, when.unread, end.unread]
        .filter((words) => words !== "")
        .join(" "),
      priority: SpokenLines.#priorityOf(task.priority),
      projectName: task.project,
      labels: task.labels,
      due: when.due,
      deadline: end.due?.date ?? null,
    };
    // "tomorrow at 5" is easier to check than the date it stands for, if it is read the same.
    const asSaid = SpokenLines.#write(fields, reading, {
      due: () => task.when ?? "",
      date: () => task.deadline ?? "",
    });
    const all = { ...fields, durationMinutes: when.minutes };
    return SpokenLines.#says(asSaid, all, reading)
      ? asSaid
      : SpokenLines.#write(all, reading);
  }

  /** Whether a line is read as what it was written from. */
  static #says(
    line: string,
    fields: Pick<LineFields, "title" | "due" | "deadline" | "durationMinutes">,
    reading: LineContext,
  ): boolean {
    const { title, due, deadline, durationMinutes } = TaskLineParser.parse(
      line,
      reading,
    );
    return (
      title === fields.title &&
      deadline === fields.deadline &&
      durationMinutes === fields.durationMinutes &&
      JSON.stringify(due) === JSON.stringify(fields.due)
    );
  }

  /** Some fields as they are typed. */
  static #write(
    fields: Partial<LineFields>,
    reading: LineContext,
    wording?: DateWording,
  ): string {
    return TaskLineText.format(
      {
        title: "",
        priority: 4,
        projectName: null,
        sectionName: null,
        labels: [],
        due: null,
        deadline: null,
        durationMinutes: null,
        reminders: [],
        uncompletable: false,
        ...fields,
      },
      reading,
      wording,
    );
  }

  /** What a phrase about time means, or the phrase itself with a word before it when it means nothing. */
  static #read(
    phrase: string | null,
    lead: string,
    reading: LineContext,
  ): {
    readonly due: Due | null;
    readonly minutes: number | null;
    readonly unread: string;
  } {
    if (phrase === null || phrase.trim() === "") {
      return { due: null, minutes: null, unread: "" };
    }
    const { due, durationMinutes } = TaskLineParser.parse(phrase, reading);
    return due === null
      ? { due, minutes: null, unread: `${lead}${phrase}` }
      : { due, minutes: durationMinutes, unread: "" };
  }

  /** The priority that was said; 4 is none. */
  static #priorityOf(said: number | null): Priority {
    return SpokenLines.#priorities.find((each) => each === said) ?? 4;
  }
}
