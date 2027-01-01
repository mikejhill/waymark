/** @file The routes for speaking tasks and finding them by meaning. */

import type { AssistService } from "../assist/index.ts";
import { ASSIST_PATH, SPOKEN_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** The routes for speaking tasks and finding them by meaning. */
export class AssistRoutes {
  readonly #app: App;
  readonly #assist: AssistService;

  constructor(app: App, assist: AssistService) {
    this.#app = app;
    this.#assist = assist;
  }

  /** Change the settings, hear tasks, and find them. */
  add(): void {
    this.#app.get(ASSIST_PATH, (context) =>
      context.json(this.#assist.settings(context.get("user").id)),
    );

    this.#app.post(ASSIST_PATH, async (context) => {
      const user = context.get("user");
      this.#assist.change(user, await Requests.jsonBody(context));
      return context.json(this.#assist.settings(user.id));
    });

    this.#app.post(`${ASSIST_PATH}/remove`, (context) => {
      this.#assist.remove(context.get("user").id);
      return context.json({ removed: true });
    });

    this.#app.post(`${ASSIST_PATH}/test`, async (context) => {
      await this.#assist.test(context.get("user").id);
      return context.json({ works: true });
    });

    this.#app.post(SPOKEN_PATH, async (context) => {
      const bytes = new Uint8Array(await context.req.arrayBuffer());
      const type = context.req.header("content-type") ?? "";
      const spoken = await this.#assist.hear(context.get("user").id, {
        bytes,
        type,
      });
      return context.json(spoken);
    });

    this.#app.post(`${ASSIST_PATH}/find`, async (context) => {
      const text = Requests.stringField(
        await Requests.jsonBody(context),
        "text",
      );
      const ids = await this.#assist.find(context.get("user").id, text);
      return context.json({ ids });
    });
  }
}
