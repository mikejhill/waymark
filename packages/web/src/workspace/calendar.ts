/** @file The calendar model: which days a page shows, where tasks sit on them, and moving tasks in time. */

import {
  Comparison,
  DatePattern,
  Dates,
  TaskSorter,
  TimeOfDay,
  type PlainDate,
  type Task,
  type Weekday,
} from "@waymark/core";
import {
  FocusMarks,
  Planner,
  TaskActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { Arranger } from "./arrange.ts";
import type { DateText } from "./date-text.ts";
import type { ResolvedView, ViewRef } from "./views.ts";

/** How much time one calendar page covers. */
export type CalendarSpan = "day" | "week" | "month";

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

/** Tasks beside the days: what Today is about wherever it is planned, overdue ones, then undated ones. */
export interface CalendarTray {
  /** What Today is to begin with. */
  readonly focus: readonly Task[];
  /** Planned for later, though the deadline is today; only Today says so. */
  readonly dueNow: readonly Task[];
  readonly overdue: readonly Task[];
  readonly undated: readonly Task[];
}

/** Lays tasks out on the days of a calendar. */
export class CalendarPages {
  /** Minutes in a day. */
  static readonly dayMinutes = 24 * 60;
  /** How long a timed task without a duration is drawn. */
  static readonly #defaultBlockMinutes = 30;
  /** Dragging moves and sizes tasks in steps of this many minutes. */
  static readonly snapMinutes = 15;

  /** The days a page shows; a month is shown as whole weeks. */
  static dates(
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
  static turn(span: CalendarSpan, anchor: PlainDate, step: -1 | 1): PlainDate {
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
  static title(span: CalendarSpan, anchor: PlainDate, text: DateText): string {
    if (span === "month") {
      return `${DatePattern.monthName(anchor, "short")} ${String(anchor.year)}`;
    }
    const dates = CalendarPages.dates(span, anchor, text.weekStart);
    const last = dates.at(-1) ?? anchor;
    const end = text.full(last);
    return span === "day" ? end : `${text.short(dates[0] ?? anchor)} – ${end}`;
  }

  /** The days of a page with a view's tasks on them. */
  static days(view: ResolvedView, dates: readonly PlainDate[]): CalendarDay[] {
    const byDate = new Map<string, Task[]>();
    for (const task of Arranger.tasksOf(view)) {
      // What has no date is there for its deadline.
      const date = task.due?.date ?? task.deadline ?? undefined;
      if (date !== undefined) {
        byDate.set(date, [...(byDate.get(date) ?? []), task]);
      }
    }
    return dates.map((date) => {
      const tasks = byDate.get(Dates.format(date)) ?? [];
      return {
        date,
        allDay: CalendarPages.#inOrder(
          tasks.filter((task) => (task.due?.time ?? null) === null),
          view,
        ),
        blocks: CalendarPages.#layOut(tasks),
      };
    });
  }

  /** Tasks in the order of the view, as its list has them. */
  static #inOrder(
    tasks: readonly Task[],
    { order = "smart", reversed = false }: ResolvedView,
  ): Task[] {
    const sorted = TaskSorter.sort(tasks, order);
    return reversed ? sorted.reverse() : sorted;
  }

  /** Tasks to plan from. Today and Upcoming hold only tasks with a day, so they offer every undated one. */
  static tray(
    view: ResolvedView,
    ref: ViewRef,
    state: WorkspaceState,
    today: PlainDate,
  ): CalendarTray {
    const todayIso = Dates.format(today);
    const open = Arranger.tasksOf(view).filter(
      (task) => task.completedAt === null,
    );
    const everywhere =
      ref.kind === "builtin" && (ref.id === "today" || ref.id === "upcoming");
    const pool = everywhere
      ? [...state.task.values()].filter(
          (task) =>
            new Planner(state).isActive(task) &&
            new Planner(state).isMine(task),
        )
      : open;
    const isToday = ref.kind === "builtin" && ref.id === "today";
    const marks = new FocusMarks(state, today);
    const isFocus = (task: Task): boolean => isToday && marks.has(task);
    const sorted = (
      tasks: readonly Task[],
      holds: (task: Task) => boolean,
    ): Task[] => CalendarPages.#inOrder(tasks.filter(holds), view);
    return {
      focus: sorted(open, isFocus),
      overdue: sorted(
        open,
        (task) => Planner.dayOf(task) < todayIso && !isFocus(task),
      ),
      dueNow: sorted(
        open,
        (task) =>
          isToday &&
          task.due !== null &&
          task.due.date > todayIso &&
          task.deadline === todayIso &&
          !isFocus(task),
      ),
      undated: sorted(
        pool,
        (task) => task.due === null && task.deadline === null && !isFocus(task),
      ),
    };
  }

  /** The nearest step to a position in a day, as minutes that still start on that day. */
  static snap(minutes: number): number {
    const snapped =
      Math.round(minutes / CalendarPages.snapMinutes) *
      CalendarPages.snapMinutes;
    return Math.min(
      Math.max(snapped, 0),
      CalendarPages.dayMinutes - CalendarPages.snapMinutes,
    );
  }

  /** Place timed tasks in lanes, so ones that overlap sit side by side. */
  static #layOut(tasks: readonly Task[]): CalendarBlock[] {
    const spans = tasks
      .flatMap((task) => {
        const time = task.due?.time ?? null;
        if (time === null) {
          return [];
        }
        const start = TimeOfDay.parse(time);
        const length = Math.max(
          task.durationMinutes ?? CalendarPages.#defaultBlockMinutes,
          CalendarPages.snapMinutes,
        );
        return [
          {
            task,
            start,
            end: Math.min(start + length, CalendarPages.dayMinutes),
          },
        ];
      })
      .sort((a, b) => Comparison.first(a.start - b.start, b.end - a.end));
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
}

/** Moves tasks about on a calendar. */
export class CalendarActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands putting a task on a day, at minutes from midnight or at no time, keeping its repeat and duration. */
  schedule(task: Task, date: string, minutes: number | null): Command[] {
    const time = minutes === null ? null : TimeOfDay.format(minutes);
    if (task.due?.date === date && task.due.time === time) {
      return [];
    }
    const recurrence = task.due?.recurrence ?? null;
    // Without a phrase, the task line writes the date and time out itself.
    return new TaskActions(this.#context).update(task, {
      due: { date, time, recurrence, text: "" },
    });
  }

  /** Commands changing how long a task takes, from where its block's end was dragged to. */
  resize(task: Task, minutes: number): Command[] {
    const durationMinutes = Math.max(
      Math.round(minutes / CalendarPages.snapMinutes) *
        CalendarPages.snapMinutes,
      CalendarPages.snapMinutes,
    );
    return task.durationMinutes === durationMinutes
      ? []
      : new TaskActions(this.#context).update(task, { durationMinutes });
  }
}
