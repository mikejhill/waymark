/** @file The routes for push notifications on a device. */

import type { PushService, PushSubscription } from "../push/index.ts";
import { HttpError } from "../shared/errors.ts";
import { PUSH_PATH } from "./paths.ts";
import { Requests, type App, type AppContext } from "./request.ts";

/** The routes for push notifications on a device. */
export class PushRoutes {
  readonly #app: App;
  readonly #push: PushService;

  constructor(app: App, push: PushService) {
    this.#app = app;
    this.#push = push;
  }

  /** Add the routes that manage push notifications for a device. */
  add(): void {
    /** The browser subscription in a request. */
    const subscriptionIn = async (
      context: AppContext,
    ): Promise<PushSubscription> => {
      const body = await Requests.jsonBody(context);
      return {
        endpoint: Requests.stringField(body, "endpoint"),
        p256dh: Requests.stringField(body, "p256dh"),
        auth: Requests.stringField(body, "auth"),
      };
    };

    this.#app.get(PUSH_PATH, (context) =>
      context.json({ publicKey: this.#push.publicKey() }),
    );

    this.#app.post(`${PUSH_PATH}/subscribe`, async (context) => {
      const subscription = await subscriptionIn(context);
      this.#push.subscribe(context.get("signedIn").session, subscription);
      return context.json({ subscribed: true });
    });

    this.#app.post(`${PUSH_PATH}/renew`, async (context) => {
      const subscription = await subscriptionIn(context);
      const subscribed = this.#push.renew(
        context.get("signedIn").session,
        subscription,
      );
      return context.json({ subscribed });
    });

    this.#app.post(`${PUSH_PATH}/unsubscribe`, async (context) => {
      const endpoint = Requests.stringField(
        await Requests.jsonBody(context),
        "endpoint",
      );
      this.#push.unsubscribe(context.get("user").id, endpoint);
      return context.json({ subscribed: false });
    });

    this.#app.post(`${PUSH_PATH}/test`, async (context) => {
      const [failure] = await this.#push.send(context.get("user").id, {
        title: "Notifications Work",
        body: "Reminders will look like this.",
        taskId: null,
        tag: "test",
      });
      if (failure !== undefined) {
        throw new HttpError(502, "unavailable", failure);
      }
      return context.json({ sent: true });
    });
  }
}
