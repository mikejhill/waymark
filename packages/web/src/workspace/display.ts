/** @file How dates and tasks are described to people. */

import {
  daysBetween,
  formatTaskLine,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  weekday,
  type Due,
  type LineContext,
  type PlainDate,
  type Task,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { assigneeName } from "./people.js";

/** How urgent a date looks: colors carry meaning only (P6). */
export type DateTone = "overdue" | "today" | "soon" | "later";

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** A short label for a date relative to today: Today, Tomorrow, Friday, Jan 27, Jan 27 2028. */
export function dateLabel(date: PlainDate, today: PlainDate): string {
  const days = daysBetween(today, date);
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Tomorrow";
  }
  if (days === -1) {
    return "Yesterday";
  }
  if (days > 1 && days < 7) {
    return WEEKDAY_NAMES[weekday(date)] ?? "";
  }
  const month = MONTH_NAMES[date.month - 1] ?? "";
  return date.year === today.year
    ? `${month} ${String(date.day)}`
    : `${month} ${String(date.day)} ${String(date.year)}`;
}

/** The tone of a date relative to today. */
export function dateTone(date: PlainDate, today: PlainDate): DateTone {
  const days = daysBetween(today, date);
  if (days < 0) {
    return "overdue";
  }
  if (days === 0) {
    return "today";
  }
  return days < 7 ? "soon" : "later";
}

/** The due label shown on a task row, with its time and a repeat marker. */
export function dueLabel(
  due: Due,
  today: PlainDate,
): { text: string; tone: DateTone; recurring: boolean } {
  const date = parseIsoDate(due.date);
  const time =
    due.time === null ? "" : ` ${formatTimeShort(parseTime(due.time))}`;
  return {
    text: `${dateLabel(date, today)}${time}`,
    tone: dateTone(date, today),
    recurring: due.recurrence !== null,
  };
}

/** The full task line for a task, for editing as text (P8). */
export function taskLineOf(
  task: Task,
  state: WorkspaceState,
  context: LineContext,
): string {
  const project = state.project.get(task.projectId);
  const section =
    task.sectionId === null ? undefined : state.section.get(task.sectionId);
  return formatTaskLine(
    {
      title: task.title,
      priority: task.priority,
      projectName:
        project === undefined || project.isInbox ? null : project.name,
      sectionName: section?.name ?? null,
      labels: task.labels,
      assigneeName: assigneeName(state, task),
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders ?? [],
      uncompletable: task.uncompletable,
    },
    context,
  );
}

/** A month's short name: "Dec". */
export function monthName(date: PlainDate): string {
  return MONTH_NAMES[date.month - 1] ?? "";
}

/** A day and month: "17 Dec". */
export function shortDate(date: PlainDate): string {
  return `${String(date.day)} ${monthName(date)}`;
}

/** A short weekday and date: "Thu 17 Dec". */
export function weekdayDate(date: PlainDate): string {
  return `${(WEEKDAY_NAMES[weekday(date)] ?? "").slice(0, 3)} ${shortDate(date)}`;
}

/** A day heading for Upcoming: "Today · Thursday 17 Dec", or "Monday 21 Dec". */
export function dayHeading(date: PlainDate, today: PlainDate): string {
  const full = `${WEEKDAY_NAMES[weekday(date)] ?? ""} ${shortDate(date)}`;
  const days = daysBetween(today, date);
  return days === 0 || days === 1
    ? `${dateLabel(date, today)} · ${full}`
    : full;
}
