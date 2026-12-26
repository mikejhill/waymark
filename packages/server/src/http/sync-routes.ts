/** @file The routes devices keep their copy of a workspace up to date with. */

import type { WorkspaceService } from "../workspace/index.ts";
import { CommandBatches } from "./command-batches.ts";
import { Requests, type App } from "./request.ts";

/** The routes that give changes and take commands. */
export class SyncRoutes {
  readonly #app: App;
  readonly #workspace: WorkspaceService;

  constructor(app: App, workspace: WorkspaceService) {
    this.#app = app;
    this.#workspace = workspace;
  }

  /** Take in changes, and hand out those of others. */
  add(): void {
    this.#app.get("/api/sync/changes", (context) => {
      const since = Requests.revisionParam(context.req.query("since"));
      return context.json(
        this.#workspace.changesSince(
          context.get("user").id,
          since,
          context.req.query("epoch"),
        ),
      );
    });

    this.#app.post("/api/sync/commands", async (context) => {
      const commands = CommandBatches.read(await Requests.jsonBody(context));
      const since = Requests.revisionParam(context.req.query("since"));
      const userId = context.get("user").id;
      const epoch = context.req.query("epoch");
      // A device that last saw the server before a backup was restored starts over first. It
      // keeps what got no result, and sends it again on top of what is here now.
      const results =
        epoch === this.#workspace.epoch() ||
        (epoch === undefined && since === 0)
          ? CommandBatches.applyAll(this.#workspace, userId, commands)
          : [];
      return context.json({
        results,
        ...this.#workspace.changesSince(userId, since, epoch),
      });
    });
  }
}
