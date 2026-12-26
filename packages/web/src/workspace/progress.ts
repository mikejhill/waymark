/** @file Turning progress on, changing goals, and how far each project is. */

import {
  Comparison,
  Dates,
  type DayTally,
  type Project,
  type Weekday,
} from "@waymark/core";
import {
  AccountSettings,
  Planner,
  ReadingContexts,
  type ActionContext,
  type Command,
  type ProgressSetting,
  type WorkspaceState,
} from "@waymark/sync";

import { SettingActions } from "./settings.ts";

/** Changes the goals and breaks. */
export class ProgressActions {
  /** Earlier goals and breaks to keep; more than anyone needs, and few enough to store. */
  static readonly #kept = 50;
  /** The goals progress starts with. */
  static readonly #firstDaily = 5;
  static readonly #firstWeekly = 25;

  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands turning progress on, with the goals it had before if it had any. */
  turnOn(): Command[] {
    if (new AccountSettings(this.#context.state).progress() !== null) {
      return this.#change(() => ({ on: true }));
    }
    const first: ProgressSetting = {
      on: true,
      goals: [
        {
          from: this.#today(),
          daily: ProgressActions.#firstDaily,
          weekly: ProgressActions.#firstWeekly,
        },
      ],
      daysOff: [6, 0],
      breaks: [],
    };
    return new SettingActions(this.#context).set(
      "progress",
      JSON.stringify(first),
    );
  }

  /** Commands turning progress off; goals are kept for next time. */
  turnOff(): Command[] {
    return this.#change(() => ({ on: false }));
  }

  /** Commands setting the goals from today on. */
  setGoals(daily: number, weekly: number): Command[] {
    return this.#change(({ goals }, today) => ({
      goals: [
        ...goals.filter(({ from }) => from < today),
        { from: today, daily, weekly },
      ].slice(-ProgressActions.#kept),
    }));
  }

  /** Commands choosing whether a weekday is a day off. */
  setDayOff(day: Weekday, off: boolean): Command[] {
    return this.#change(({ daysOff }) => ({
      daysOff: [
        ...daysOff.filter((other) => other !== day),
        ...(off ? [day] : []),
      ],
    }));
  }

  /** Commands starting a break today. */
  startBreak(): Command[] {
    return this.#change(({ breaks }, today) => ({
      breaks: [...breaks, { from: today, to: null }].slice(
        -ProgressActions.#kept,
      ),
    }));
  }

  /** Commands ending the break: today counts again. */
  endBreak(): Command[] {
    return this.#change(({ breaks }, today) => {
      const yesterday = Dates.format(Dates.addDays(Dates.parse(today), -1));
      return {
        breaks: breaks
          .map((pause) =>
            pause.to === null ? { ...pause, to: yesterday } : pause,
          )
          .filter(({ from, to }) => to === null || from <= to),
      };
    });
  }

  /** The context's date. */
  #today(): string {
    return Dates.format(
      new ReadingContexts(this.#context.state).localDate(this.#context.now),
    );
  }

  /** Commands changing part of the plan; none when progress was never turned on. */
  #change(
    edit: (setting: ProgressSetting, today: string) => Partial<ProgressSetting>,
  ): Command[] {
    const setting = new AccountSettings(this.#context.state).progress();
    return setting === null
      ? []
      : new SettingActions(this.#context).set(
          "progress",
          JSON.stringify({ ...setting, ...edit(setting, this.#today()) }),
        );
  }
}

/** How far one project is. */
export interface ProjectProgress {
  readonly project: Project;
  readonly done: number;
  readonly open: number;
  readonly overdue: number;
  /** Tasks the user finished in it since a date. */
  readonly recent: number;
}

/** Counts what was done in each project. */
export class ProgressCounts {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** How far each project in use is, the most recently active first. Projects without tasks are left out. */
  byProject(
    tallies: readonly DayTally[],
    since: string,
    now: Date,
  ): ProjectProgress[] {
    const today = Dates.format(new ReadingContexts(this.#state).localDate(now));
    const tasks = Map.groupBy(
      [...this.#state.task.values()].filter(
        ({ deletedAt, uncompletable }) => deletedAt === null && !uncompletable,
      ),
      ({ projectId }) => projectId,
    );
    return [...this.#state.project.values()]
      .filter(
        ({ id, deletedAt, archivedAt, isInbox }) =>
          deletedAt === null &&
          archivedAt === null &&
          !isInbox &&
          tasks.has(id),
      )
      .map((project) => {
        const all = tasks.get(project.id) ?? [];
        const open = all.filter((task) =>
          new Planner(this.#state).isActive(task),
        );
        return {
          project,
          done: all.length - open.length,
          open: open.length,
          overdue: open.filter(({ due }) => due !== null && due.date < today)
            .length,
          recent: tallies
            .filter(
              ({ projectId, day }) => projectId === project.id && day >= since,
            )
            .reduce((sum, { count }) => sum + count, 0),
        };
      })
      .sort((a, b) =>
        Comparison.first(
          b.recent - a.recent,
          a.project.name.localeCompare(b.project.name),
        ),
      );
  }
}
