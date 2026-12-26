/** @file The routes for backups, which are for the owner. */

import type { BackupService } from "../backups/index.ts";
import { HttpError } from "../shared/errors.ts";
import { BACKUPS_PATH } from "./paths.ts";
import type { App } from "./request.ts";

/** The routes that list backups and make one, which are for the owner. */
export class BackupRoutes {
  readonly #app: App;
  readonly #backups: BackupService;

  constructor(app: App, backups: BackupService) {
    this.#app = app;
    this.#backups = backups;
  }

  /** Add the routes that list backups and make one, which are for the owner. */
  add(): void {
    this.#app.use(BACKUPS_PATH, async (context, next) => {
      if (!context.get("user").owner) {
        throw new HttpError(
          403,
          "forbidden",
          "Only the owner can see and make backups",
        );
      }
      await next();
    });

    this.#app.get(BACKUPS_PATH, async (context) =>
      context.json(await this.#backups.report()),
    );

    this.#app.post(BACKUPS_PATH, async (context) => {
      await this.#backups.make();
      return context.json(await this.#backups.report());
    });
  }
}
