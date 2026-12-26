/** @file The routes for the addresses that turn email into tasks. */

import type { InboundService } from "../inbound/index.ts";
import { HttpError } from "../shared/errors.ts";
import { INBOUND_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** The routes for the addresses that turn email into tasks. */
export class InboundRoutes {
  readonly #app: App;
  readonly #inbound: InboundService;

  constructor(app: App, inbound: InboundService) {
    this.#app = app;
    this.#inbound = inbound;
  }

  /** Add the routes that manage the addresses that turn email into tasks. */
  add(): void {
    this.#app.get(INBOUND_PATH, (context) =>
      context.json({
        configured: this.#inbound.configured,
        addresses: this.#inbound.list(context.get("user").id),
      }),
    );

    this.#app.post(INBOUND_PATH, async (context) => {
      const projectId = Requests.stringField(
        await Requests.jsonBody(context),
        "projectId",
      );
      this.#inbound.create(context.get("user").id, projectId);
      return context.json({ created: true });
    });

    this.#app.post(`${INBOUND_PATH}/remove`, async (context) => {
      const address = Requests.stringField(
        await Requests.jsonBody(context),
        "address",
      );
      this.#inbound.remove(context.get("user").id, address);
      return context.json({ removed: true });
    });

    this.#app.post(`${INBOUND_PATH}/check`, async (context) => {
      try {
        await this.#inbound.check();
      } catch (error: unknown) {
        if (error instanceof HttpError) {
          throw error;
        }
        throw new HttpError(
          502,
          "unavailable",
          "The mailbox could not be read; the server log says why",
        );
      }
      return context.json({ checked: true });
    });
  }
}
