/** @file Notifications and reminder settings: what to show, and the commands that read, snooze, and set them. */

import { ReminderTimes, TimeOfDay, type Notification } from "@waymark/core";
import {
  AccountSettings,
  Planner,
  Snoozing,
  type WorkspaceState,
} from "@waymark/sync";

/** The notifications there are, and the reminders to come. */
export class NotificationLists {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Notifications to show: not snoozed, about something that is not in the trash, newest first. */
  shown(): Notification[] {
    return [...this.#state.notification.values()]
      .filter(
        (notification) =>
          notification.deletedAt === null &&
          notification.snoozedUntil === null &&
          this.#isCurrent(notification),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }

  /** The shown notifications nobody has read yet, newest first. */
  unread(): Notification[] {
    return this.shown().filter((notification) => notification.readAt === null);
  }

  /**
   * When a snooze phrase ends: `10m` and `2h` count from now, and `tomorrow 9am` is a date and
   * time, all in the same words as a reminder in the task line.
   * @returns The moment, or null when the phrase is not a time to come.
   */
  snoozeUntil(now: Date, phrase: string): Date | null {
    return new Snoozing(this.#state).until(now, phrase);
  }

  /** When the next reminder or daily plan goes off within `ms` from now, or null for none. */
  nextReminder(now: Date, ms: number): Date | null {
    const span = { after: now.getTime(), until: now.getTime() + ms };
    const automatic = new AccountSettings(this.#state).autoReminder();
    const zone = new AccountSettings(this.#state).timeZone();
    const times = [...this.#state.task.values()]
      .filter(
        (task) =>
          task.completedAt === null &&
          task.deletedAt === null &&
          new Planner(this.#state).isMine(task),
      )
      .flatMap((task) =>
        new ReminderTimes(span, zone).of(task, automatic).slice(0, 1),
      );
    const others = [...this.#state.notification.values()]
      .map(({ snoozedUntil }) =>
        snoozedUntil === null ? 0 : Date.parse(snoozedUntil),
      )
      .concat(this.#planInstant(now))
      .filter((at) => at > span.after && at <= span.until);
    const all = [...times, ...others];
    return all.length === 0 ? null : new Date(Math.min(...all));
  }

  /** True when what a notification is about still exists and is not in the trash. */
  #isCurrent(notification: Notification): boolean {
    const { taskId, projectId = null } = notification;
    return (
      (taskId === null || this.#state.task.get(taskId)?.deletedAt === null) &&
      (projectId === null ||
        this.#state.project.get(projectId)?.deletedAt === null)
    );
  }

  /** When the daily plan arrives on the day of `now`, or 0 when it is off. */
  #planInstant(now: Date): number {
    const time = new AccountSettings(this.#state).dailyPlan();
    const zone = new AccountSettings(this.#state).timeZone();
    return time === null
      ? 0
      : zone.instant(zone.local(now.getTime()).date, TimeOfDay.parse(time));
  }
}
