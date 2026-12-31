/** @file Watches the clock: turns reminders that come due, and the daily plan, into notifications. */

import { randomUUID } from "node:crypto";

import type { Notification } from "@waymark/core";
import type { Command } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import type { Deliver, WorkspaceService } from "../workspace/index.ts";
import { DueNotices } from "./due-notices.ts";

/** What `ReminderService` works with. */
export interface ReminderServiceDependencies {
  /** Where the time of the last check is kept. */
  readonly store: SqliteStore;
  /** The users' tasks and notifications. */
  readonly workspace: WorkspaceService;
  /** The time source. */
  readonly clock: Clock;
  /** Called after notifications are stored. */
  readonly deliver: Deliver;
}

/** Creates notifications for reminders as they come due. */
export class ReminderService {
  /** Reminders missed while the server was off are still shown if they are newer than this. */
  static readonly #catchUpMs = 24 * 60 * 60 * 1000;
  /** Notifications older than this are removed. */
  static readonly #retentionMs = 30 * 24 * 60 * 60 * 1000;
  /** How often the time of the last check is saved when nothing came due. */
  static readonly #saveEveryMs = 60 * 1000;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;
  readonly #deliver: Deliver;
  readonly #checked = new Map<string, number>();

  constructor({
    store,
    workspace,
    clock,
    deliver,
  }: ReminderServiceDependencies) {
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
    for (const userId of this.#store.users.ids()) {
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

  /** Notify one user of what came due up to now, without waiting for the next check. */
  checkFor(userId: string, now: number): void {
    this.#checkUser(userId, now);
  }

  /** Notify one user, and remember the time so a reminder is never looked at twice. */
  #checkUser(userId: string, now: number): number {
    const saved = this.#store.users.remindersCheckedAt(userId);
    const last =
      this.#checked.get(userId) ?? (saved === null ? null : Date.parse(saved));
    const commands = last === null ? [] : this.#commands(userId, last, now);
    if (commands.length > 0) {
      this.#workspace.apply(userId, commands);
    }
    // Only now: what could not be saved is looked at again.
    this.#checked.set(userId, now);
    const stale =
      saved === null || now - Date.parse(saved) >= ReminderService.#saveEveryMs;
    if (commands.length > 0 || stale) {
      this.#store.users.setRemindersCheckedAt(
        userId,
        new Date(now).toISOString(),
      );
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
    const after = Math.max(last, now - ReminderService.#catchUpMs);
    return new DueNotices(state, { after, until: now }).commands();
  }

  /** Remove notifications past the retention period; returns how many. */
  removeOld(): number {
    const cutoff = this.#clock.now().getTime() - ReminderService.#retentionMs;
    let count = 0;
    for (const userId of this.#store.users.ids()) {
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
