/** @file The routes that a phone's own notifications work with. */

import type { Answer, PhoneReminders } from "../reminders/index.ts";
import { HttpError } from "../shared/errors.ts";
import { NOTIFICATIONS_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** The routes for notifications on a phone. */
export class NotificationRoutes {
  static readonly #defaultHours = 48;
  static readonly #maxHours = 14 * 24;

  readonly #app: App;
  readonly #reminders: PhoneReminders;

  constructor(app: App, reminders: PhoneReminders) {
    this.#app = app;
    this.#reminders = reminders;
  }

  /** Say what to notify of, and take the answers. */
  add(): void {
    this.#app.get(NOTIFICATIONS_PATH, (context) => {
      const hours = Requests.revisionParam(
        context.req.query("hours") ?? String(NotificationRoutes.#defaultHours),
      );
      return context.json(
        this.#reminders.list(
          context.get("user").id,
          Math.min(hours, NotificationRoutes.#maxHours),
        ),
      );
    });

    this.#app.post(`${NOTIFICATIONS_PATH}/:id/answer`, async (context) => {
      const answer = NotificationRoutes.#answerIn(
        await Requests.jsonBody(context),
      );
      this.#reminders.answer(
        context.get("user").id,
        context.req.param("id"),
        answer,
      );
      return context.json({ answered: true });
    });
  }

  /** The answer in a request. */
  static #answerIn(body: unknown): Answer {
    const action = Requests.stringField(body, "action");
    switch (action) {
      case "read":
        return { action };
      case "complete":
        return {
          action,
          completions: Requests.countField(body, "completions"),
        };
      case "snooze":
        return Requests.hasField(body, "until")
          ? { action, until: Requests.instantField(body, "until") }
          : {
              action,
              phrase: Requests.stringField(body, "phrase"),
              at: Requests.hasField(body, "at")
                ? Requests.instantField(body, "at")
                : null,
            };
      default:
        throw new HttpError(
          400,
          "badRequest",
          "Send read, complete, or snooze as the action",
        );
    }
  }
}
