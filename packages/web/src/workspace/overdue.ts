/** @file Catching up with what is late: giving it all another day, or going through it one by one. */

import { Dates, type PlainDate, type Task } from "@waymark/core";
import type { ActionContext, WorkspaceState } from "@waymark/sync";
import {
  FocusMarks,
  Planner,
  ReadingContexts,
  TaskActions,
} from "@waymark/sync";

import { Arranger } from "./arrange.ts";
import { BulkActions, type BulkResult } from "./bulk.ts";
import type { DateChange } from "./fields.ts";
import { People } from "./people.ts";
import type { ResolvedView } from "./views.ts";

/** Reads what is late. */
export class OverdueLists {
  /** After how many days a date has said little for long enough to ask whether it is needed. */
  static readonly #stale = 14;

  /** What a view shows that is late, but for the focus of the day: that is not to be put off. */
  static in(
    view: ResolvedView,
    state: WorkspaceState,
    today: PlainDate,
  ): Task[] {
    const iso = Dates.format(today);
    const marks = new FocusMarks(state, today);
    return Arranger.tasksOf(view).filter(
      (task) => Planner.dayOf(task) < iso && !marks.has(task),
    );
  }

  /** The late tasks someone may change, in the order to go through them: missed deadlines first. */
  static toReview(
    tasks: readonly Task[],
    state: WorkspaceState,
    today: PlainDate,
  ): Task[] {
    const people = new People(state);
    // Asked once a project, as a list may be long.
    const editable = new Set(
      [...new Set(tasks.map(({ projectId }) => projectId))].filter((id) =>
        people.mayEdit(id),
      ),
    );
    const mine = tasks.filter(
      (task) =>
        task.completedAt === null &&
        task.deletedAt === null &&
        editable.has(task.projectId),
    );
    const isMissed = (task: Task): boolean =>
      OverdueLists.isMissed(task, today);
    return [
      ...mine.filter(isMissed),
      ...mine.filter((task) => !isMissed(task)),
    ];
  }

  /** Whether a task's deadline has passed. */
  static isMissed({ deadline }: Task, today: PlainDate): boolean {
    return deadline !== null && deadline < Dates.format(today);
  }

  /** How late a day is: "12 days late", or null for one from yesterday on. */
  static lateness(iso: string, today: PlainDate): string | null {
    const days = Dates.daysBetween(Dates.parse(iso), today);
    return days > 1 ? `${String(days)} days late` : null;
  }

  /** What to think about before a late task gets another day; null when there is nothing. */
  static advice(task: Task, today: PlainDate): string | null {
    if (OverdueLists.isMissed(task, today)) {
      return "Its deadline has passed";
    }
    const days =
      task.due === null
        ? 0
        : Dates.daysBetween(Dates.parse(task.due.date), today);
    return days > OverdueLists.#stale
      ? `Planned ${String(days)} days ago; remove the date if it can wait`
      : null;
  }
}

/** Gives late tasks another day. */
export class OverdueActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /**
   * Give tasks another day, keeping each one's time and repeat. Those whose deadline has passed,
   * or whose deadline or repeat ends before that day, stay as they are: they need a look, and not
   * only a later date.
   */
  reschedule(tasks: readonly Task[], change: DateChange): BulkResult {
    const day =
      change.kind === "day"
        ? change.date
        : change.kind === "due"
          ? change.due.date
          : null;
    if (day === null) {
      return { ok: false, error: "Pick a day." };
    }
    const today = Dates.format(
      new ReadingContexts(this.#context.state).localDate(this.#context.now),
    );
    const moving = tasks.filter(
      (task) =>
        (task.deadline === null ||
          (task.deadline >= today && task.deadline >= day)) &&
        !BulkActions.endsBefore(task, day),
    );
    const left = tasks.length - moving.length;
    if (moving.length === 0) {
      return {
        ok: false,
        error: `${left === 1 ? "Its deadline or repeat ends" : "Their deadlines or repeats end"} first. Use One by One.`,
      };
    }
    const time = change.kind === "due" ? change.due.time : null;
    const commands = moving.flatMap((task) =>
      new TaskActions(this.#context).update(task, {
        due: {
          date: day,
          time: time ?? task.due?.time ?? null,
          recurrence: task.due?.recurrence ?? null,
          text: "",
        },
      }),
    );
    const kept =
      left === 0
        ? ""
        : `; left ${String(left)} whose deadline or repeat ends first`;
    return {
      ok: true,
      commands,
      label: `Rescheduled ${BulkActions.countOf(moving.length)}${kept}`,
    };
  }

  /** Give one task another day. What is typed keeps its time and repeat, unless it names others. */
  plan(task: Task, change: DateChange): BulkResult {
    const kept: DateChange =
      change.kind === "due"
        ? {
            kind: "due",
            due: {
              ...change.due,
              time: change.due.time ?? task.due?.time ?? null,
              recurrence: change.due.recurrence ?? task.due?.recurrence ?? null,
              text: "",
            },
          }
        : change;
    return new BulkActions(this.#context).setDue([task], kept);
  }
}
