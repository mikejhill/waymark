/** @file Notifications and reminder settings: what to show, and the commands that read, snooze, and set them. */

import {
  parseIsoDate,
  parseTaskLine,
  parseTime,
  reminderTimes,
  type Notification,
  type TimeZone,
} from "@waymark/core";
import {
  autoReminderOf,
  timeZoneOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { setSetting, updateCommand, type ActionContext } from "./actions.js";
import { lineContextFor } from "./context.js";

const MS_PER_MINUTE = 60_000;

/** Notifications to show: not snoozed, about a task that is not in the trash, newest first. */
export function shownNotifications(state: WorkspaceState): Notification[] {
  return [...state.notification.values()]
    .filter(
      (notification) =>
        notification.deletedAt === null &&
        notification.snoozedUntil === null &&
        state.task.get(notification.taskId)?.deletedAt === null,
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** The shown notifications nobody has read yet, newest first. */
export function unreadNotifications(state: WorkspaceState): Notification[] {
  return shownNotifications(state).filter(
    (notification) => notification.readAt === null,
  );
}

/** Commands marking notifications as read; read ones are left alone. */
export function markRead(
  context: ActionContext,
  notifications: readonly Notification[],
): Command[] {
  return notifications
    .filter((notification) => notification.readAt === null)
    .map((notification) =>
      updateCommand(context, {
        kind: "notification",
        id: notification.id,
        changes: { readAt: context.now.toISOString() },
      }),
    );
}

/** Commands hiding a notification until a moment, when it comes back unread. */
export function snooze(
  context: ActionContext,
  notification: Notification,
  until: Date,
): Command[] {
  return [
    updateCommand(context, {
      kind: "notification",
      id: notification.id,
      changes: { snoozedUntil: until.toISOString() },
    }),
  ];
}

/**
 * When a snooze phrase ends: `10m` and `2h` count from now, and `tomorrow 9am` is a date and
 * time, all in the same words as a reminder in the task line.
 * @returns The moment, or null when the phrase is not a time to come.
 */
export function snoozeUntil(
  state: WorkspaceState,
  now: Date,
  phrase: string,
): Date | null {
  const draft = parseTaskLine(`!${phrase.trim()}`, lineContextFor(state, now));
  const [reminder] = draft.reminders;
  if (reminder === undefined || draft.title !== "") {
    return null;
  }
  const until =
    reminder.kind === "before"
      ? now.getTime() + reminder.minutes * MS_PER_MINUTE
      : instantOf(reminder.due.date, reminder.due.time, timeZoneOf(state));
  return until > now.getTime() ? new Date(until) : null;
}

/** The instant of a date and time in a zone. */
function instantOf(date: string, time: string | null, zone: TimeZone): number {
  return zone.instant(parseIsoDate(date), parseTime(time ?? "00:00"));
}

/** When the next reminder goes off within `ms` from now, or null for none. */
export function nextReminder(
  state: WorkspaceState,
  now: Date,
  ms: number,
): Date | null {
  const span = { after: now.getTime(), until: now.getTime() + ms };
  const automatic = autoReminderOf(state);
  const zone = timeZoneOf(state);
  const times = [...state.task.values()]
    .filter((task) => task.completedAt === null && task.deletedAt === null)
    .flatMap((task) => reminderTimes(task, automatic, span, zone).slice(0, 1));
  const snoozed = [...state.notification.values()].flatMap(
    ({ snoozedUntil }) => {
      const at = snoozedUntil === null ? 0 : Date.parse(snoozedUntil);
      return at > span.after && at <= span.until ? [at] : [];
    },
  );
  const all = [...times, ...snoozed];
  return all.length === 0 ? null : new Date(Math.min(...all));
}

/** Commands choosing the automatic reminder: minutes before the due time, or `off`. */
export function setAutoReminder(
  context: ActionContext,
  value: string,
): Command[] {
  return setSetting(context, "autoReminder", value);
}

/** Commands setting the account's time zone, which decides when reminders go off. */
export function setTimeZone(context: ActionContext, name: string): Command[] {
  return setSetting(context, "timeZone", name);
}
