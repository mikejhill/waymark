/** @file The routes for what happened, and for progress. */

import {
  ActivityText,
  type ActivityEvent,
  type HistoryMark,
} from "@waymark/core";

import type { HistoryService } from "../history/index.ts";
import { HttpError } from "../shared/errors.ts";
import { HISTORY_PATH, PROGRESS_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** The routes for what happened, and for progress. */
export class HistoryRoutes {
  readonly #app: App;
  readonly #history: HistoryService;

  constructor(app: App, history: HistoryService) {
    this.#app = app;
    this.#history = history;
  }

  /** Add the route that reads the history. */
  add(): void {
    this.#app.get(HISTORY_PATH, (context) => {
      const query = (name: string): string | undefined =>
        context.req.query(name);
      return context.json(
        this.#history.read(context.get("user").id, {
          projectId: query("project") ?? null,
          taskId: query("task") ?? null,
          actorId: query("actor") ?? null,
          event: HistoryRoutes.#eventParam(query("event")),
          before: HistoryRoutes.#markParam(query("before"), query("at")),
        }),
      );
    });
  }

  /** Add the route that counts completed tasks. */
  addProgress(): void {
    this.#app.get(PROGRESS_PATH, (context) =>
      context.json({ days: this.#history.completions(context.get("user").id) }),
    );
  }

  /** Where the page before ended, or null for the first one. */
  static #markParam(
    seq: string | undefined,
    at: string | undefined,
  ): HistoryMark | null {
    if (seq === undefined) {
      return null;
    }
    if (at === undefined || Number.isNaN(Date.parse(at))) {
      throw new HttpError(400, "badRequest", "Send at with before");
    }
    return { seq: Requests.revisionParam(seq), at };
  }

  /** Read an event name, or null when none is asked for. */
  static #eventParam(value: string | undefined): ActivityEvent | null {
    if (value === undefined) {
      return null;
    }
    if (!ActivityText.isEvent(value)) {
      throw new HttpError(400, "badRequest", "No such event");
    }
    return value;
  }
}
