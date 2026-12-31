/** @file What can be done with a notification. */

import type { Notification } from "@waymark/core";

import {
  DateFormats,
  NotificationChanges,
  NotificationLists,
  type ViewRef,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";

/** Does what can be done with a notification. */
export class NotificationWork {
  readonly #controller: Controller;

  constructor(controller: Controller) {
    this.#controller = controller;
  }

  /** A key that changes when a notification comes back from a snooze. */
  static keyOf(notification: Notification): string {
    return `${notification.id}:${notification.at}`;
  }

  /** Snooze a notification for a phrase such as `10m` or `tomorrow 9am`. */
  snooze(notification: Notification, phrase: string): void {
    const context = this.#controller.context();
    const until = new NotificationLists(context.state).snoozeUntil(
      context.now,
      phrase,
    );
    if (until === null) {
      this.#controller.notify(
        `"${phrase}" is not a time in the future. Try 10m or 9am.`,
      );
      return;
    }
    this.#controller.run(
      new NotificationChanges(context).snooze(notification, until),
      `Snoozed until ${DateFormats.textOf(context.state).moment(until)}`,
    );
  }

  /** Mark one notification as read, without a toast. */
  read(notification: Notification): void {
    this.#controller.run(
      new NotificationChanges(this.#controller.context()).markRead([
        notification,
      ]),
      null,
    );
  }

  /** Go to what a notification is about: its task, or else its project, team, or Today. */
  open(notification: Notification): void {
    this.read(notification);
    const { taskId } = notification;
    if (taskId !== null) {
      this.#controller.openTask(taskId);
    } else {
      this.#controller.navigate(NotificationWork.#viewOf(notification));
    }
  }

  /** The view a notification without a task is about; Today for the daily plan. */
  static #viewOf(notification: Notification): ViewRef {
    const { projectId = null, teamId = null } = notification;
    if (teamId !== null) {
      return { kind: "team", id: teamId };
    }
    return projectId === null
      ? { kind: "builtin", id: "today" }
      : { kind: "project", id: projectId };
  }
}
