/** @file Notifications and reminder settings: what to show, and the commands that read, snooze, and set them. */

import {
  Dates,
  TaskLineParser,
  TimeOfDay,
  ReminderTimes,
  type NewsEvent,
  type Notification,
  type TimeZone,
} from "@waymark/core";
import {
  type ActionContext,
  AccountSettings,
  type Command,
  Planner,
  ReadingContexts,
  EntityActions,
  type WorkspaceState,
} from "@waymark/sync";

import { setSetting } from "./settings.ts";

const MS_PER_MINUTE = 60_000;

/** True when what a notification is about still exists and is not in the trash. */
function isCurrent(state: WorkspaceState, notification: Notification): boolean {
  const { taskId, projectId = null } = notification;
  return (
    (taskId === null || state.task.get(taskId)?.deletedAt === null) &&
    (projectId === null || state.project.get(projectId)?.deletedAt === null)
  );
}

/** Notifications to show: not snoozed, about something that is not in the trash, newest first. */
export function shownNotifications(state: WorkspaceState): Notification[] {
  return [...state.notification.values()]
    .filter(
      (notification) =>
        notification.deletedAt === null &&
        notification.snoozedUntil === null &&
        isCurrent(state, notification),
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
      new EntityActions(context).update({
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
    new EntityActions(context).update({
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
  const draft = TaskLineParser.parse(
    `!${phrase.trim()}`,
    new ReadingContexts(state).forLine(now),
  );
  const [reminder] = draft.reminders;
  if (reminder === undefined || draft.title !== "") {
    return null;
  }
  const until =
    reminder.kind === "before"
      ? now.getTime() + reminder.minutes * MS_PER_MINUTE
      : instantOf(
          reminder.due.date,
          reminder.due.time,
          new AccountSettings(state).timeZone(),
        );
  return until > now.getTime() ? new Date(until) : null;
}

/** The instant of a date and time in a zone. */
function instantOf(date: string, time: string | null, zone: TimeZone): number {
  return zone.instant(Dates.parse(date), TimeOfDay.parse(time ?? "00:00"));
}

/** When the daily plan arrives on the day of `now`, or 0 when it is off. */
function planInstant(state: WorkspaceState, now: Date): number {
  const time = new AccountSettings(state).dailyPlan();
  const zone = new AccountSettings(state).timeZone();
  return time === null
    ? 0
    : zone.instant(zone.local(now.getTime()).date, TimeOfDay.parse(time));
}

/** When the next reminder or daily plan goes off within `ms` from now, or null for none. */
export function nextReminder(
  state: WorkspaceState,
  now: Date,
  ms: number,
): Date | null {
  const span = { after: now.getTime(), until: now.getTime() + ms };
  const automatic = new AccountSettings(state).autoReminder();
  const zone = new AccountSettings(state).timeZone();
  const times = [...state.task.values()]
    .filter(
      (task) =>
        task.completedAt === null &&
        task.deletedAt === null &&
        new Planner(state).isMine(task),
    )
    .flatMap((task) =>
      new ReminderTimes(span, zone).of(task, automatic).slice(0, 1),
    );
  const others = [...state.notification.values()]
    .map(({ snoozedUntil }) =>
      snoozedUntil === null ? 0 : Date.parse(snoozedUntil),
    )
    .concat(planInstant(state, now))
    .filter((at) => at > span.after && at <= span.until);
  const all = [...times, ...others];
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

/** Commands choosing when the daily plan arrives: `HH:MM`, or an empty string for never. */
export function setDailyPlan(context: ActionContext, time: string): Command[] {
  return setSetting(context, "dailyPlan", time);
}

/** Commands choosing whether the user is told about a kind of news. */
export function setNewsWanted(
  context: ActionContext,
  event: NewsEvent,
  wanted: boolean,
): Command[] {
  const others = [...new AccountSettings(context.state).mutedNews()].filter(
    (muted) => muted !== event && muted !== "",
  );
  const muted = wanted ? others : [...others, event];
  return setSetting(context, "mutedNews", muted.join(","));
}

/** Commands choosing where reminders are emailed; an empty string turns email off. */
export function setEmail(context: ActionContext, address: string): Command[] {
  return setSetting(context, "email", address);
}

/** True for text that looks like one email address. */
export function isEmailAddress(text: string): boolean {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(text);
}
