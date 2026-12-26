/** @file The routes for who shares a project or team. */

import type { SharingService } from "../sharing/index.ts";
import { MEMBERS_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** The routes for sharing projects and teams. */
export class SharingRoutes {
  readonly #app: App;
  readonly #sharing: SharingService;

  constructor(app: App, sharing: SharingService) {
    this.#app = app;
    this.#sharing = sharing;
  }

  /** Add the routes that manage who shares a project. */
  add(): void {
    this.#app.post(`${MEMBERS_PATH}/add`, async (context) => {
      const body = await Requests.jsonBody(context);
      this.#sharing.add(
        context.get("user").id,
        Requests.stringField(body, "projectId"),
        Requests.stringField(body, "userId"),
        Requests.stringField(body, "role"),
      );
      return context.json({ shared: true });
    });

    this.#app.post(`${MEMBERS_PATH}/role`, async (context) => {
      const body = await Requests.jsonBody(context);
      this.#sharing.setRole(
        context.get("user").id,
        Requests.stringField(body, "projectId"),
        Requests.stringField(body, "userId"),
        Requests.stringField(body, "role"),
      );
      return context.json({ changed: true });
    });

    this.#app.post(`${MEMBERS_PATH}/remove`, async (context) => {
      const body = await Requests.jsonBody(context);
      this.#sharing.remove(
        context.get("user").id,
        Requests.stringField(body, "projectId"),
        Requests.stringField(body, "userId"),
      );
      return context.json({ removed: true });
    });
  }
}
