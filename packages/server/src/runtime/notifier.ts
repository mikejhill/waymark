/** @file Sends what users should hear about to their devices and by email. */

import { NewsText, type Notification } from "@waymark/core";

import type { SendAlert } from "../auth/index.ts";
import type { MailService } from "../mail/index.ts";
import type { PushService } from "../push/index.ts";
import type { Logger } from "../shared/logger.ts";
import type { SqliteStore } from "../store/index.ts";

/** What sends the messages. */
export interface NotifierDependencies {
  readonly push: PushService;
  readonly mail: MailService;
  readonly store: SqliteStore;
  readonly logger: Logger;
}

/** Sends notifications and security alerts; what fails is logged, not tried again. */
export class Notifier {
  readonly #push: PushService;
  readonly #mail: MailService;
  readonly #store: SqliteStore;
  readonly #logger: Logger;

  constructor({ push, mail, store, logger }: NotifierDependencies) {
    this.#push = push;
    this.#mail = mail;
    this.#store = store;
    this.#logger = logger;
  }

  /** Send notifications to a user's devices, and by email to those who want that. */
  deliver(userId: string, notifications: readonly Notification[]): void {
    for (const notification of notifications) {
      void this.#toDevices(userId, notification);
      void this.#mail.deliver(userId, notification);
    }
  }

  /** Tell a user that something happened to their account. */
  alert(...[userId, { title, body }, devices]: Parameters<SendAlert>): void {
    this.#push
      .send(userId, { title, body, taskId: null, tag: title }, devices)
      .then((failures) => {
        for (const error of failures) {
          this.alertFailed(error);
        }
      })
      .catch((error: unknown) => {
        this.alertFailed(error);
      });
    this.#mail
      .alert(userId, title, body, this.#store.resets.address(userId))
      .catch((error: unknown) => {
        this.alertFailed(error);
      });
  }

  /** Log what went wrong with an alert or a recovery email. */
  alertFailed(error: unknown): void {
    this.#logger.failed("Could not send an alert", error);
  }

  /** Push one notification to a user's devices. */
  async #toDevices(userId: string, notification: Notification): Promise<void> {
    const { id, title, taskId } = notification;
    const body =
      NewsText.of(notification) ?? (taskId === null ? "" : "Reminder");
    const failures = await this.#push.send(userId, {
      title,
      body,
      taskId,
      tag: id,
    });
    for (const error of failures) {
      this.#logger.failed("Could not push a notification", error);
    }
  }
}
