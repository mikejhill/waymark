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
} from "@waymark/core";

import type { Spoken, SpokenTask } from "../sync/index.ts";
import {
  Destinations,
  LinePicks,
  ListEntries,
  ListMarkup,
  NewTasks,
  Views,
  type ActionContext,
  type AddDefaults,
  type PickedLine,
} from "../workspace/index.ts";
import { LineReaders } from "./CaptureLine.tsx";
import type { UnfinishedLine } from "./unfinished-line.ts";

/** What stands under the line of a task. */
type Under = Required<Pick<UnfinishedLine, "description" | "subTasks">>;

/** Writes tasks that were spoken as the lines someone would have typed. */
export class SpokenLines {
  static readonly #priorities: readonly Priority[] = [1, 2, 3];
  /** What a task can get from where it is added. */
  static readonly #given = ["projectId", "sectionId", "due", "labels"] as const;

  readonly #context: ActionContext;
  readonly #tidied: boolean;
  readonly #tasks: readonly SpokenTask[];

  constructor(context: ActionContext, { tasks, tidied }: Spoken) {
    this.#context = context;
    this.#tasks = tasks;
    this.#tidied = tidied;
  }

  /** The only task, with what it gets from where it is added; null when there are more or none. */
  single(defaults: AddDefaults): UnfinishedLine | null {
    const [task] = this.#tasks;
    if (task === undefined || this.#tasks.length > 1) {
      return null;
    }
    const text = this.#lineOf(task, defaults.projectId);
    const wanted = new NewTasks(this.#context).soFar(
      TaskLineParser.parse(text, this.#reading(null, 0)),
      defaults,
      {},
    );
    const { line, picks } = this.#placed(text, wanted);
    return {
      ...line,
      text: line.text.trimEnd(),
      picks,
      ...this.#under(task),
    };
  }

  /** A line that says where a task goes, on which day, and with which labels. What no words can say is picked beside it. */
  #placed(text: string, wanted: Task | null): PickedLine {
    const { state, now } = this.#context;
    const context = this.#reading(null, 0);
    const read = LineReaders.of(this.#context, context, Views.noDefaults);
    let picked: PickedLine = { line: { text, disabled: [] }, picks: {} };
    for (const field of wanted === null ? [] : SpokenLines.#given) {
      const is = read(picked.line, picked.picks).task?.[field];
      if (JSON.stringify(is) !== JSON.stringify(wanted?.[field])) {
        const wording = {
          state,
          now,
          context: LineReaders.contextWith(context, picked.picks, {
            state,
            now,
          }),
        };
        picked = new LinePicks(read, wording).pick(picked, {
          [field]: wanted?.[field],
        });
      }
    }
    return picked;
  }

  /** All of them as the text of a list that is added to a project. */
  list(projectId: string): string {
    return ListMarkup.write(
      this.#tasks.flatMap((task) => {
        const { description, subTasks } = this.#under(task);
        return [
          {
            kind: "task",
            depth: 0,
            text: this.#lineOf(task, projectId),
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

  /** What a line is read with, for a task or one under it, where it goes to a project unless it names another. */
  #reading(projectId: string | null, depth: number): LineContext {
    return ListEntries.rowContext(this.#context, projectId, depth);
  }

  /** What stands under the line. */
  #under({ description, subTasks }: SpokenTask): Under {
    const reading = this.#reading(null, 1);
    return {
      description: description ?? "",
      subTasks: subTasks.map((text) => TaskLineText.escapeTitle(text, reading)),
    };
  }

  /** A task as its line, to be added to a project unless it says another. */
  #lineOf(task: SpokenTask, projectId: string | null): string {
    // Words nobody has read yet can still say when, and where to.
    if (!this.#tidied) {
      return task.title;
    }
    // Its title is to stay a title beside the sections of the project it goes to.
    const reading = this.#reading(
      new Destinations(this.#context.state).projectIdFor(
        task.project,
        projectId,
      ),
      0,
    );
    const when = SpokenLines.#read(task.when, "", reading);
    const end = SpokenLines.#read(task.deadline, "by ", reading);
    // A deadline is a day: a time, or how it repeats, is only words.
    const isDay = end.due?.time === null && end.due.recurrence === null;
    const fields = {
      // What cannot be read stays in the words, where it is seen.
      title: [
        task.title,
        when.unread,
        isDay || end.due === null ? end.unread : `by ${task.deadline ?? ""}`,
      ]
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

  /** What a phrase about time means, and the words of it that mean nothing; all of them, with a word before, when it says no time or something else too. */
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
    const { due, durationMinutes, title, tokens } = TaskLineParser.parse(
      phrase,
      reading,
    );
    return due !== null &&
      tokens.every(({ kind }) => kind === "due" || kind === "duration")
      ? { due, minutes: durationMinutes, unread: title }
      : { due: null, minutes: null, unread: `${lead}${phrase}` };
  }

  /** The priority that was said; 4 is none. */
  static #priorityOf(said: number | null): Priority {
    return SpokenLines.#priorities.find((each) => each === said) ?? 4;
  }
}
