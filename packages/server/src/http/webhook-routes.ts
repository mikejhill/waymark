/** @file The routes for webhooks. */

import type { AuthService } from "../auth/index.ts";
import type { WebhookService } from "../webhooks/index.ts";
import { Noting } from "./noting.ts";
import { WEBHOOKS_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** What `WebhookRoutes` works with. */
export interface WebhookRoutesDependencies {
  readonly app: App;
  readonly webhooks: WebhookService;
  readonly auth: AuthService;
}

/** The routes for webhooks. */
export class WebhookRoutes {
  readonly #app: App;
  readonly #webhooks: WebhookService;
  readonly #auth: AuthService;

  constructor({ app, webhooks, auth }: WebhookRoutesDependencies) {
    this.#app = app;
    this.#webhooks = webhooks;
    this.#auth = auth;
  }

  /** Add the routes that manage webhooks. */
  add(): void {
    this.#app.get(WEBHOOKS_PATH, (context) =>
      context.json({ webhooks: this.#webhooks.list(context.get("user").id) }),
    );

    this.#app.post(WEBHOOKS_PATH, async (context) => {
      const body = await Requests.jsonBody(context);
      const secret = new Noting(this.#auth).noted(context, "webhookMade", () =>
        this.#webhooks.create(
          context.get("user").id,
          Requests.stringField(body, "url"),
          Requests.listField(body, "topics"),
        ),
      );
      return context.json({ secret });
    });

    this.#app.post(`${WEBHOOKS_PATH}/remove`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      this.#webhooks.remove(context.get("user").id, id);
      return context.json({ removed: true });
    });

    this.#app.post(`${WEBHOOKS_PATH}/resume`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      this.#webhooks.resume(context.get("user").id, id);
      return context.json({ resumed: true });
    });

    this.#app.post(`${WEBHOOKS_PATH}/test`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      await this.#webhooks.test(context.get("user").id, id);
      return context.json({ sent: true });
    });
  }
}
