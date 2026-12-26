/** @file Watches the clock: turns reminders that come due, and the daily plan, into notifications. */

import { createHash, randomUUID } from "node:crypto";

import {
  Dates,
  TimeOfDay,
  ReminderTimes,
  type Notification,
} from "@waymark/core";
import {
  AccountSettings,
  Planner,
  type Command,
  type DailyPlan,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import type { Deliver, WorkspaceService } from "../workspace/index.ts";

/** Reminders missed while the server was off are still shown if they are newer than this. */
const CATCH_UP_MS = 24 * 60 * 60 * 1000;

/** Notifications older than this are removed. */
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** How often the time of the last check is saved when nothing came due. */
const SAVE_EVERY_MS = 60 * 1000;

/** An id that is the same for the same parts, so a repeated check never notifies twice. */
function stableId(...parts: readonly (string | number)[]): string {
  return createHash("sha256")
    .update(parts.join("\n"))
    .digest("base64url")
    .slice(0, 32);
}

/** "3 due today, 1 overdue", leaving out what there is none of. */
function planTitle(plan: DailyPlan): string {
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
function notify(
  id: string,
  taskId: string | null,
  title: string,
  instant: number,
  now: number,
): Command {
  const createdAt = new Date(now).toISOString();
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
    id: stableId("remind", id),
    type: "put",
    target: { kind: "notification", value },
  };
}

/** Creates notifications for reminders as they come due. */
export class ReminderService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;
  readonly #deliver: Deliver;
  readonly #checked = new Map<string, number>();

  /**
   * Create the service.
   * @param store - Where the time of the last check is kept.
   * @param workspace - The users' tasks and notifications.
   * @param clock - The time source.
   * @param deliver - Called after notifications are stored.
   */
  constructor(
    store: SqliteStore,
    workspace: WorkspaceService,
    clock: Clock,
    deliver: Deliver,
  ) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
    this.#deliver = deliver;
  }

  /**
   * Notify every user of what came due since the last check; returns how many.
   * @throws AggregateError after everyone was checked, when it failed for some.
   */
  check(): number {
    const now = this.#clock.now().getTime();
    let total = 0;
    const errors: unknown[] = [];
    for (const userId of this.#store.userIds()) {
      try {
        total += this.#checkUser(userId, now);
      } catch (error: unknown) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `Could not check reminders: ${errors.map(String).join("; ")}`,
      );
    }
    return total;
  }

  /** Notify one user, and remember the time so a reminder is never looked at twice. */
  #checkUser(userId: string, now: number): number {
    const saved = this.#store.remindersCheckedAt(userId);
    const last =
      this.#checked.get(userId) ?? (saved === null ? null : Date.parse(saved));
    this.#checked.set(userId, now);
    const commands = last === null ? [] : this.#commands(userId, last, now);
    if (commands.length > 0) {
      this.#workspace.apply(userId, commands);
    }
    const stale = saved === null || now - Date.parse(saved) >= SAVE_EVERY_MS;
    if (commands.length > 0 || stale) {
      this.#store.setRemindersCheckedAt(userId, new Date(now).toISOString());
    }
    if (commands.length > 0) {
      this.#deliver(userId, this.#changed(userId, commands));
    }
    return commands.length;
  }

  /** The notifications that applied commands added or brought back. */
  #changed(userId: string, commands: readonly Command[]): Notification[] {
    const { notification } = this.#workspace.state(userId);
    return commands.flatMap((command) => {
      const id =
        command.type === "put"
          ? command.target.value.id
          : command.type === "update"
            ? command.target.id
            : "";
      const found = notification.get(id);
      return found === undefined ? [] : [found];
    });
  }

  /** Commands for everything that came due after `last`, up to `now`. */
  #commands(userId: string, last: number, now: number): Command[] {
    const state = this.#workspace.state(userId);
    const after = Math.max(last, now - CATCH_UP_MS);
    return [
      ...this.#due(state, after, now),
      ...this.#plan(state, after, now),
      ...this.#snoozed(state, now),
    ];
  }

  /** Commands adding a notification for each reminder that came due in the span. */
  #due(state: WorkspaceState, after: number, until: number): Command[] {
    const automatic = new AccountSettings(state).autoReminder();
    const zone = new AccountSettings(state).timeZone();
    return [...state.task.values()]
      .filter(
        (task) =>
          new Planner(state).isActive(task) && new Planner(state).isMine(task),
      )
      .flatMap((task) =>
        new ReminderTimes({ after, until }, zone)
          .of(task, automatic)
          .map((instant) =>
            notify(
              stableId(task.id, instant),
              task.id,
              task.title,
              instant,
              until,
            ),
          ),
      );
  }

  /** The command adding today's plan, if its time fell in the span and anything is due. */
  #plan(state: WorkspaceState, after: number, until: number): Command[] {
    const time = new AccountSettings(state).dailyPlan();
    if (time === null) {
      return [];
    }
    const zone = new AccountSettings(state).timeZone();
    const { date } = zone.local(until);
    const instant = zone.instant(date, TimeOfDay.parse(time));
    const plan = new Planner(state).plan(new Date(until));
    const empty = plan.today.length + plan.overdue.length === 0;
    return empty || instant <= after || instant > until
      ? []
      : [
          notify(
            stableId("plan", Dates.format(date)),
            null,
            planTitle(plan),
            instant,
            until,
          ),
        ];
  }

  /** Commands bringing back notifications whose snooze ended, if their task is still open. */
  #snoozed(state: WorkspaceState, now: number): Command[] {
    return [...state.notification.values()].flatMap((notification) => {
      const { id, snoozedUntil, deletedAt } = notification;
      const task =
        notification.taskId === null
          ? null
          : state.task.get(notification.taskId);
      if (
        snoozedUntil === null ||
        deletedAt !== null ||
        Date.parse(snoozedUntil) > now ||
        task === undefined ||
        (task !== null && !new Planner(state).isActive(task))
      ) {
        return [];
      }
      return [
        {
          id: stableId("snooze", id, snoozedUntil),
          type: "update",
          at: new Date(now).toISOString(),
          target: {
            kind: "notification",
            id,
            changes: {
              at: snoozedUntil,
              title: task?.title ?? notification.title,
              readAt: null,
              snoozedUntil: null,
            },
          },
        } satisfies Command,
      ];
    });
  }

  /** Remove notifications past the retention period; returns how many. */
  removeOld(): number {
    const cutoff = this.#clock.now().getTime() - RETENTION_MS;
    let count = 0;
    for (const userId of this.#store.userIds()) {
      const commands = [...this.#workspace.state(userId).notification.values()]
        .filter(
          (notification) =>
            notification.snoozedUntil === null &&
            Date.parse(notification.at) < cutoff,
        )
        .map((notification): Command => ({
          id: randomUUID(),
          type: "purge",
          kind: "notification",
          entityId: notification.id,
        }));
      count += this.#workspace.apply(userId, commands).length;
    }
    return count;
  }
}
