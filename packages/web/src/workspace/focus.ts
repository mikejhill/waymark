/** @file Choosing what to focus on today, and what Waymark would choose (P6). */

import { Dates, TaskSorter, type Task } from "@waymark/core";
import {
  FocusMarks,
  Planner,
  ReadingContexts,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { SettingActions } from "./settings.ts";

/** Reads the focus of the day. */
export class FocusLists {
  /** How many tasks are suggested: few enough to do. */
  static readonly #most = 3;

  readonly #state: WorkspaceState;
  readonly #now: Date;

  constructor(state: WorkspaceState, now: Date) {
    this.#state = state;
    this.#now = now;
  }

  /**
   * What to focus on until something is chosen or turned down: deadlines missed or today first,
   * then the first priorities among what is for today or late. None is suggested for the sake of it.
   */
  suggested(): Task[] {
    const today = new ReadingContexts(this.#state).localDate(this.#now);
    if (new FocusMarks(this.#state, today).isSettled()) {
      return [];
    }
    const iso = Dates.format(today);
    const plan = new Planner(this.#state).plan(this.#now);
    const tasks = TaskSorter.sort(
      [...plan.overdue, ...plan.today],
      "urgent",
    ).filter((task) => !task.uncompletable);
    const isPressing = ({ deadline }: Task): boolean =>
      deadline !== null && deadline <= iso;
    return [
      ...tasks.filter(isPressing),
      ...tasks.filter((task) => task.priority === 1 && !isPressing(task)),
    ].slice(0, FocusLists.#most);
  }
}

/** Changes the focus of the day. */
export class FocusActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Whether every one of some tasks is in the focus. */
  holds(tasks: readonly Task[]): boolean {
    const marks = this.#marks();
    return tasks.every((task) => marks.has(task));
  }

  /** Whether there is room in the focus for more tasks. */
  mayAdd(tasks: readonly Task[]): boolean {
    return FocusMarks.fits(this.#marks().valueWith(tasks, true));
  }

  /** Commands putting tasks in the focus, or taking them out; without tasks, today is left without one. */
  set(tasks: readonly Task[], focused: boolean): Command[] {
    return new SettingActions(this.#context).set(
      "focus",
      this.#marks().valueWith(tasks, focused),
    );
  }

  /** The marks of today. */
  #marks(): FocusMarks {
    const { state, now } = this.#context;
    return new FocusMarks(state, new ReadingContexts(state).localDate(now));
  }
}
