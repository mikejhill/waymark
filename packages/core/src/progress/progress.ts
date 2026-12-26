/** @file Goals and streaks: what someone finished by day and week, against what they set out to do. */

import { Dates, type PlainDate, type Weekday } from "../dates/index.ts";

/** How many tasks to finish, from a date on. Zero means no goal. */
export interface Goal {
  readonly from: string;
  readonly daily: number;
  readonly weekly: number;
}

/** A time when goals do not count; it has no end while it lasts. */
export interface Break {
  readonly from: string;
  readonly to: string | null;
}

/** What someone set out to do. */
export interface ProgressPlan {
  /** Oldest first. */
  readonly goals: readonly Goal[];
  readonly daysOff: readonly Weekday[];
  readonly breaks: readonly Break[];
}

/** How many tasks of a project were finished on a day; no project once it is gone. */
export interface DayTally {
  readonly day: string;
  readonly projectId: string | null;
  readonly count: number;
}

/** A day or a week, by its first date. */
export interface Period {
  readonly from: string;
  readonly count: number;
  readonly goal: number;
  /** True when missing the goal does not break a streak. */
  readonly rest: boolean;
}

/** Days or weeks in a row that met their goal. */
export interface Streak {
  readonly current: number;
  readonly best: number;
}

/** How it is going. Periods run from the oldest to the current one. */
export interface Progress {
  readonly days: readonly Period[];
  readonly weeks: readonly Period[];
  readonly dayStreak: Streak;
  readonly weekStreak: Streak;
}

/** Counts completed tasks against a person's goals. */
export class ProgressTracker {
  /** Weeks start on Monday, as everywhere in the app. */
  static readonly #weekStart: Weekday = 1;
  static readonly #weekDays = 7;

  /** Work out progress from what was finished up to today. */
  static measure(
    plan: ProgressPlan,
    tallies: readonly DayTally[],
    today: PlainDate,
  ): Progress {
    const counts = new Map<string, number>();
    for (const { day, count } of tallies) {
      counts.set(day, (counts.get(day) ?? 0) + count);
    }
    const last = Dates.format(today);
    const thisWeek = Dates.startOfWeek(today, ProgressTracker.#weekStart);
    const first = [...counts.keys()].reduce(
      (a, b) => (b < a ? b : a),
      Dates.format(thisWeek),
    );
    const start = Dates.startOfWeek(
      Dates.parse(first),
      ProgressTracker.#weekStart,
    );
    const days = ProgressTracker.#datesBetween(start, last, 1).map((date) =>
      ProgressTracker.#dayPeriod(plan, counts, date),
    );
    const weeks = ProgressTracker.#datesBetween(
      start,
      last,
      ProgressTracker.#weekDays,
    ).map((date) => ProgressTracker.#weekPeriod(plan, counts, date));
    return {
      days,
      weeks,
      dayStreak: ProgressTracker.#streakOf(days),
      weekStreak: ProgressTracker.#streakOf(weeks),
    };
  }

  /** The goal in force on a day; days before the first goal are held to it. */
  static #goalOn(plan: ProgressPlan, day: string): Goal | undefined {
    return plan.goals.findLast(({ from }) => from <= day) ?? plan.goals[0];
  }

  /** True on days during a break. */
  static #onBreak({ breaks }: ProgressPlan, day: string): boolean {
    return breaks.some(
      ({ from, to }) => from <= day && (to === null || day <= to),
    );
  }

  /** True on days off and during a break. */
  static #isRestDay(plan: ProgressPlan, date: PlainDate): boolean {
    return (
      plan.daysOff.includes(Dates.weekday(date)) ||
      ProgressTracker.#onBreak(plan, Dates.format(date))
    );
  }

  /** Runs of periods that met their goal. The last period is not over, so it cannot break one. */
  static #streakOf(periods: readonly Period[]): Streak {
    let current = 0;
    let best = 0;
    for (const [index, { count, goal, rest }] of periods.entries()) {
      const over = index < periods.length - 1;
      if (goal > 0 && count >= goal) {
        current += 1;
      } else if (over && !rest) {
        current = 0;
      }
      best = Math.max(best, current);
    }
    return { current, best };
  }

  /** The dates from one to another, some days apart. */
  static #datesBetween(from: PlainDate, to: string, step: number): PlainDate[] {
    const dates: PlainDate[] = [];
    for (
      let date = from;
      Dates.format(date) <= to;
      date = Dates.addDays(date, step)
    ) {
      dates.push(date);
    }
    return dates;
  }

  /** One day against its goal. */
  static #dayPeriod(
    plan: ProgressPlan,
    counts: ReadonlyMap<string, number>,
    date: PlainDate,
  ): Period {
    const from = Dates.format(date);
    return {
      from,
      count: counts.get(from) ?? 0,
      goal: ProgressTracker.#goalOn(plan, from)?.daily ?? 0,
      rest: ProgressTracker.#isRestDay(plan, date),
    };
  }

  /** One week against its goal. A break on any of its days makes it a week of rest. */
  static #weekPeriod(
    plan: ProgressPlan,
    counts: ReadonlyMap<string, number>,
    monday: PlainDate,
  ): Period {
    const days = Array.from({ length: ProgressTracker.#weekDays }, (_, index) =>
      Dates.format(Dates.addDays(monday, index)),
    );
    return {
      from: Dates.format(monday),
      count: days.reduce((sum, day) => sum + (counts.get(day) ?? 0), 0),
      // A goal set during the week counts for it.
      goal: ProgressTracker.#goalOn(plan, days.at(-1) ?? "")?.weekly ?? 0,
      rest: days.some((day) => ProgressTracker.#onBreak(plan, day)),
    };
  }
}
