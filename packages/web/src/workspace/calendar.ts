/** @file The calendar model: which days a page shows, where tasks sit on them, and moving tasks in time. */

import {
  Dates,
  TimeOfDay,
  TaskSorter,
  type PlainDate,
  type Task,
  type Weekday,
  DatePattern,
} from "@waymark/core";
import {
  type ActionContext,
  type Command,
  Planner,
  TaskActions,
  type WorkspaceState,
} from "@waymark/sync";

import { tasksOf } from "./arrange.ts";
import type { DateText } from "./date-text.ts";
import type { ResolvedView, ViewRef } from "./views.ts";

/** How much time one calendar page covers. */
export type CalendarSpan = "day" | "week" | "month";

/** Minutes in a day. */
export const DAY_MINUTES = 24 * 60;

/** How long a timed task without a duration is drawn. */
const DEFAULT_BLOCK_MINUTES = 30;

/** Dragging moves and sizes tasks in steps of this many minutes. */
const SNAP_MINUTES = 15;

/** A timed task on a day, beside the ones it overlaps. */
export interface CalendarBlock {
  readonly task: Task;
  /** Minutes from midnight. */
  readonly start: number;
  readonly end: number;
  /** Which of `lanes` side-by-side columns it takes. */
  readonly lane: number;
  readonly lanes: number;
}

/** One day on the calendar. */
export interface CalendarDay {
  readonly date: PlainDate;
  /** Tasks due that day without a time. */
  readonly allDay: readonly Task[];
  readonly blocks: readonly CalendarBlock[];
}

/** Tasks waiting for a day: overdue ones first, then undated ones. */
export interface CalendarTray {
  readonly overdue: readonly Task[];
  readonly undated: readonly Task[];
}

/** The days a page shows; a month is shown as whole weeks. */
export function calendarDates(
  span: CalendarSpan,
  anchor: PlainDate,
  weekStart: Weekday,
): PlainDate[] {
  if (span === "day") {
    return [anchor];
  }
  const first =
    span === "week"
      ? Dates.startOfWeek(anchor, weekStart)
      : Dates.startOfWeek({ ...anchor, day: 1 }, weekStart);
  const nextMonth = Dates.addMonths({ ...anchor, day: 1 }, 1);
  const dates = Array.from({ length: span === "week" ? 7 : 42 }, (_, index) =>
    Dates.addDays(first, index),
  );
  // Drop trailing weeks that hold nothing of the month.
  return dates.filter(
    (_, index) =>
      span === "week" ||
      Dates.compare(dates[index - (index % 7)] ?? first, nextMonth) < 0,
  );
}

/** The anchor one page earlier or later. */
export function turnPage(
  span: CalendarSpan,
  anchor: PlainDate,
  step: -1 | 1,
): PlainDate {
  switch (span) {
    case "day":
      return Dates.addDays(anchor, step);
    case "week":
      return Dates.addDays(anchor, 7 * step);
    case "month":
      return Dates.addMonths({ ...anchor, day: 1 }, step);
  }
}

/** What a page is called: "Dec 17, 2026", "Dec 13 – Dec 19, 2026", or "Dec 2026". */
export function pageTitle(
  span: CalendarSpan,
  anchor: PlainDate,
  text: DateText,
): string {
  if (span === "month") {
    return `${DatePattern.monthName(anchor, "short")} ${String(anchor.year)}`;
  }
  const dates = calendarDates(span, anchor, text.weekStart);
  const last = dates.at(-1) ?? anchor;
  const end = text.full(last);
  return span === "day" ? end : `${text.short(dates[0] ?? anchor)} – ${end}`;
}

/** Place timed tasks in lanes, so ones that overlap sit side by side. */
function layOut(tasks: readonly Task[]): CalendarBlock[] {
  const spans = tasks
    .flatMap((task) => {
      const time = task.due?.time ?? null;
      if (time === null) {
        return [];
      }
      const start = TimeOfDay.parse(time);
      const length = Math.max(
        task.durationMinutes ?? DEFAULT_BLOCK_MINUTES,
        SNAP_MINUTES,
      );
      return [{ task, start, end: Math.min(start + length, DAY_MINUTES) }];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const blocks: CalendarBlock[] = [];
  let cluster: Omit<CalendarBlock, "lanes">[] = [];
  let laneEnds: number[] = [];
  const close = (): void => {
    const lanes = laneEnds.length;
    blocks.push(...cluster.map((block) => ({ ...block, lanes })));
    cluster = [];
    laneEnds = [];
  };
  for (const span of spans) {
    if (laneEnds.every((end) => end <= span.start)) {
      close();
    }
    const free = laneEnds.findIndex((end) => end <= span.start);
    const lane = free === -1 ? laneEnds.length : free;
    laneEnds[lane] = span.end;
    cluster.push({ ...span, lane });
  }
  close();
  return blocks;
}

/** The days of a page with a view's tasks on them. */
export function calendarDays(
  view: ResolvedView,
  dates: readonly PlainDate[],
): CalendarDay[] {
  const byDate = new Map<string, Task[]>();
  for (const task of tasksOf(view)) {
    const date = task.due?.date;
    if (date !== undefined) {
      byDate.set(date, [...(byDate.get(date) ?? []), task]);
    }
  }
  return dates.map((date) => {
    const tasks = byDate.get(Dates.format(date)) ?? [];
    return {
      date,
      allDay: TaskSorter.sort(
        tasks.filter((task) => task.due?.time === null),
        "smart",
      ),
      blocks: layOut(tasks),
    };
  });
}

/** Tasks to plan from. Today and Upcoming hold only dated tasks, so they offer every undated one. */
export function calendarTray(
  view: ResolvedView,
  ref: ViewRef,
  state: WorkspaceState,
  today: PlainDate,
): CalendarTray {
  const todayIso = Dates.format(today);
  const open = tasksOf(view).filter((task) => task.completedAt === null);
  const everywhere =
    ref.kind === "builtin" && (ref.id === "today" || ref.id === "upcoming");
  const pool = everywhere
    ? [...state.task.values()].filter(
        (task) =>
          new Planner(state).isActive(task) && new Planner(state).isMine(task),
      )
    : open;
  return {
    overdue: TaskSorter.sort(
      open.filter((task) => task.due !== null && task.due.date < todayIso),
      "smart",
    ),
    undated: TaskSorter.sort(
      pool.filter((task) => task.due === null),
      "smart",
    ),
  };
}

/** The nearest step to a position in a day, as minutes that still start on that day. */
export function snapMinutes(minutes: number): number {
  const snapped = Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.min(Math.max(snapped, 0), DAY_MINUTES - SNAP_MINUTES);
}

/**
 * Commands putting a task on a day at a time, keeping its repeat and duration.
 * @param minutes - Minutes from midnight, or null for no time.
 */
export function schedule(
  context: ActionContext,
  task: Task,
  date: string,
  minutes: number | null,
): Command[] {
  const time = minutes === null ? null : TimeOfDay.format(minutes);
  if (task.due?.date === date && task.due.time === time) {
    return [];
  }
  const recurrence = task.due?.recurrence ?? null;
  // Without a phrase, the task line writes the date and time out itself.
  return new TaskActions(context).update(task, {
    due: { date, time, recurrence, text: "" },
  });
}

/** Commands changing how long a task takes, from where its block's end was dragged to. */
export function resize(
  context: ActionContext,
  task: Task,
  minutes: number,
): Command[] {
  const durationMinutes = Math.max(
    Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES,
    SNAP_MINUTES,
  );
  return task.durationMinutes === durationMinutes
    ? []
    : new TaskActions(context).update(task, { durationMinutes });
}
