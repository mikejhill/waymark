/** @file Watches the clock: turns reminders that come due into notifications. */

import { createHash, randomUUID } from "node:crypto";

import { reminderTimes, type Notification, type Task } from "@waymark/core";
import {
  autoReminderOf,
  timeZoneOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.js";
import type { SqliteStore } from "../store/index.js";
import type { WorkspaceService } from "../workspace/index.js";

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

/** True when a task can still remind: open, not in the trash, and in a project in use. */
function canRemind(state: WorkspaceState, task: Task): boolean {
  const project = state.project.get(task.projectId);
  return (
    task.completedAt === null &&
    task.deletedAt === null &&
    project?.deletedAt === null &&
    project.archivedAt === null
  );
}

/** Told about a user's notifications as they appear, to deliver them outside the app. */
export type Deliver = (
  userId: string,
  notifications: readonly Notification[],
) => void;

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

  /** Notify every user of what came due since the last check; returns how many. */
  check(): number {
    const now = this.#clock.now().getTime();
    return this.#store
      .userIds()
      .map((userId) => this.#checkUser(userId, now))
      .reduce((total, count) => total + count, 0);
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
    return [...this.#due(state, after, now), ...this.#snoozed(state, now)];
  }

  /** Commands adding a notification for each reminder that came due in the span. */
  #due(state: WorkspaceState, after: number, until: number): Command[] {
    const automatic = autoReminderOf(state);
    const zone = timeZoneOf(state);
    const createdAt = new Date(until).toISOString();
    return [...state.task.values()]
      .filter((task) => canRemind(state, task))
      .flatMap((task) =>
        reminderTimes(task, automatic, { after, until }, zone).map(
          (instant): Command => {
            const value: Notification = {
              id: stableId(task.id, instant),
              createdAt,
              updatedAt: createdAt,
              deletedAt: null,
              taskId: task.id,
              title: task.title,
              at: new Date(instant).toISOString(),
              readAt: null,
              snoozedUntil: null,
            };
            return {
              id: stableId("remind", value.id),
              type: "put",
              target: { kind: "notification", value },
            };
          },
        ),
      );
  }

  /** Commands bringing back notifications whose snooze ended, if their task is still open. */
  #snoozed(state: WorkspaceState, now: number): Command[] {
    return [...state.notification.values()].flatMap((notification) => {
      const { id, snoozedUntil, deletedAt } = notification;
      const task = state.task.get(notification.taskId);
      if (
        snoozedUntil === null ||
        deletedAt !== null ||
        Date.parse(snoozedUntil) > now ||
        task === undefined ||
        !canRemind(state, task)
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
              title: task.title,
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
