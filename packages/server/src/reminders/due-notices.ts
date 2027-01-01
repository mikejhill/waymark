/** @file What came due for someone: reminders, the plan for the day, and what was put off. */

import { createHash } from "node:crypto";

import {
  InlineText,
  Dates,
  ReminderTimes,
  TimeOfDay,
  type Notification,
} from "@waymark/core";
import {
  AccountSettings,
  Planner,
  type Command,
  type DailyPlan,
  type WorkspaceState,
} from "@waymark/sync";

/** A notification that is about to be added. */
interface Notice {
  readonly id: string;
  readonly taskId: string | null;
  readonly title: string;
  readonly instant: number;
}

/** Finds what came due in a span of time, and words it. */
export class DueNotices {
  readonly #state: WorkspaceState;
  readonly #span: { readonly after: number; readonly until: number };

  constructor(
    state: WorkspaceState,
    span: { readonly after: number; readonly until: number },
  ) {
    this.#state = state;
    this.#span = span;
  }

  /** Commands for everything that came due. */
  commands(): Command[] {
    return [...this.#due(), ...this.#plan(), ...this.#snoozed()];
  }

  /** Commands adding a notification for each reminder that came due in the span. */
  #due(): Command[] {
    const automatic = new AccountSettings(this.#state).autoReminder();
    const zone = new AccountSettings(this.#state).timeZone();
    return [...this.#state.task.values()]
      .filter(
        (task) =>
          new Planner(this.#state).isActive(task) &&
          new Planner(this.#state).isMine(task),
      )
      .flatMap((task) =>
        new ReminderTimes(this.#span, zone).of(task, automatic).map((instant) =>
          this.#notify({
            id: DueNotices.#stableId(task.id, instant),
            taskId: task.id,
            title: InlineText.plain(task.title),
            instant,
          }),
        ),
      );
  }

  /** The command adding today's plan, if its time fell in the span and anything is due. */
  #plan(): Command[] {
    const time = new AccountSettings(this.#state).dailyPlan();
    if (time === null) {
      return [];
    }
    const zone = new AccountSettings(this.#state).timeZone();
    const { date } = zone.local(this.#span.until);
    const instant = zone.instant(date, TimeOfDay.parse(time));
    const plan = new Planner(this.#state).plan(new Date(this.#span.until));
    const empty = plan.today.length + plan.overdue.length === 0;
    return empty || instant <= this.#span.after || instant > this.#span.until
      ? []
      : [
          this.#notify({
            id: DueNotices.#stableId("plan", Dates.format(date)),
            taskId: null,
            title: DueNotices.#planTitle(plan),
            instant,
          }),
        ];
  }

  /** Commands bringing back notifications whose snooze ended, if their task is still open. */
  #snoozed(): Command[] {
    return [...this.#state.notification.values()].flatMap((notification) => {
      const { id, snoozedUntil, deletedAt } = notification;
      const task =
        notification.taskId === null
          ? null
          : this.#state.task.get(notification.taskId);
      if (
        snoozedUntil === null ||
        deletedAt !== null ||
        Date.parse(snoozedUntil) > this.#span.until ||
        task === undefined ||
        (task !== null && !new Planner(this.#state).isActive(task))
      ) {
        return [];
      }
      return [
        {
          id: DueNotices.#stableId("snooze", id, snoozedUntil),
          type: "update",
          at: new Date(this.#span.until).toISOString(),
          target: {
            kind: "notification",
            id,
            changes: {
              at: snoozedUntil,
              title:
                task === null
                  ? notification.title
                  : InlineText.plain(task.title),
              readAt: null,
              snoozedUntil: null,
            },
          },
        } satisfies Command,
      ];
    });
  }

  /** An id that is the same for the same parts, so a repeated check never notifies twice. */
  static #stableId(...parts: readonly (string | number)[]): string {
    return createHash("sha256")
      .update(parts.join("\n"))
      .digest("base64url")
      .slice(0, 32);
  }

  /** "3 due today, 1 overdue", leaving out what there is none of. */
  static #planTitle(plan: DailyPlan): string {
    const parts = [
      [plan.today.length, "due today"],
      [plan.overdue.length, "overdue"],
    ] as const;
    return `Plan your day: ${parts
      .filter(([count]) => count > 0)
      .map(([count, what]) => `${String(count)} ${what}`)
      .join(", ")}`;
  }

  /** A command adding a notification that went off at an instant. */
  #notify({ id, taskId, title, instant }: Notice): Command {
    const createdAt = new Date(this.#span.until).toISOString();
    const value: Notification = {
      id,
      createdAt,
      updatedAt: createdAt,
      deletedAt: null,
      taskId,
      title,
      at: new Date(instant).toISOString(),
      readAt: null,
      snoozedUntil: null,
    };
    return {
      id: DueNotices.#stableId("remind", id),
      type: "put",
      target: { kind: "notification", value },
    };
  }
}
