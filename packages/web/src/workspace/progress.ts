/** @file Turning progress on, changing goals, and how far each project is. */

import {
  Dates,
  type DayTally,
  type Project,
  type Weekday,
} from "@waymark/core";
import {
  type ActionContext,
  type Command,
  Planner,
  ReadingContexts,
  type ProgressSetting,
  AccountSettings,
  type WorkspaceState,
} from "@waymark/sync";

import { setSetting } from "./settings.ts";

/** Earlier goals and breaks to keep; more than anyone needs, and few enough to store. */
const KEPT = 50;

/** The goals progress starts with. */
const FIRST_DAILY = 5;
const FIRST_WEEKLY = 25;

/** The context's date. */
function todayOf(context: ActionContext): string {
  return Dates.format(
    new ReadingContexts(context.state).localDate(context.now),
  );
}

/** Commands changing part of the plan; none when progress was never turned on. */
function change(
  context: ActionContext,
  edit: (setting: ProgressSetting, today: string) => Partial<ProgressSetting>,
): Command[] {
  const setting = new AccountSettings(context.state).progress();
  return setting === null
    ? []
    : setSetting(
        context,
        "progress",
        JSON.stringify({ ...setting, ...edit(setting, todayOf(context)) }),
      );
}

/** Commands turning progress on, with the goals it had before if it had any. */
export function turnOnProgress(context: ActionContext): Command[] {
  if (new AccountSettings(context.state).progress() !== null) {
    return change(context, () => ({ on: true }));
  }
  const first: ProgressSetting = {
    on: true,
    goals: [
      { from: todayOf(context), daily: FIRST_DAILY, weekly: FIRST_WEEKLY },
    ],
    daysOff: [6, 0],
    breaks: [],
  };
  return setSetting(context, "progress", JSON.stringify(first));
}

/** Commands turning progress off; goals are kept for next time. */
export function turnOffProgress(context: ActionContext): Command[] {
  return change(context, () => ({ on: false }));
}

/** Commands setting the goals from today on. */
export function setGoals(
  context: ActionContext,
  daily: number,
  weekly: number,
): Command[] {
  return change(context, ({ goals }, today) => ({
    goals: [
      ...goals.filter(({ from }) => from < today),
      { from: today, daily, weekly },
    ].slice(-KEPT),
  }));
}

/** Commands choosing whether a weekday is a day off. */
export function setDayOff(
  context: ActionContext,
  day: Weekday,
  off: boolean,
): Command[] {
  return change(context, ({ daysOff }) => ({
    daysOff: [
      ...daysOff.filter((other) => other !== day),
      ...(off ? [day] : []),
    ],
  }));
}

/** Commands starting a break today. */
export function startBreak(context: ActionContext): Command[] {
  return change(context, ({ breaks }, today) => ({
    breaks: [...breaks, { from: today, to: null }].slice(-KEPT),
  }));
}

/** Commands ending the break: today counts again. */
export function endBreak(context: ActionContext): Command[] {
  return change(context, ({ breaks }, today) => {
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

/** How far one project is. */
export interface ProjectProgress {
  readonly project: Project;
  readonly done: number;
  readonly open: number;
  readonly overdue: number;
  /** Tasks the user finished in it since a date. */
  readonly recent: number;
}

/** How far each project in use is, the most recently active first. Projects without tasks are left out. */
export function projectProgress(
  state: WorkspaceState,
  tallies: readonly DayTally[],
  since: string,
  now: Date,
): ProjectProgress[] {
  const today = Dates.format(new ReadingContexts(state).localDate(now));
  const tasks = Map.groupBy(
    [...state.task.values()].filter(
      ({ deletedAt, uncompletable }) => deletedAt === null && !uncompletable,
    ),
    ({ projectId }) => projectId,
  );
  return [...state.project.values()]
    .filter(
      ({ id, deletedAt, archivedAt, isInbox }) =>
        deletedAt === null && archivedAt === null && !isInbox && tasks.has(id),
    )
    .map((project) => {
      const all = tasks.get(project.id) ?? [];
      const open = all.filter((task) => new Planner(state).isActive(task));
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
    .sort(
      (a, b) =>
        b.recent - a.recent || a.project.name.localeCompare(b.project.name),
    );
}
