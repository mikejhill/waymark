/** @file The routes for the calendar feed. */

import type { AuthService } from "../auth/index.ts";
import type { FeedService } from "../feed/index.ts";
import { HttpError } from "../shared/errors.ts";
import { Noting } from "./noting.ts";
import { FEED_PATH } from "./paths.ts";
import type { App } from "./request.ts";

/** What `FeedRoutes` works with. */
export interface FeedRoutesDependencies {
  readonly app: App;
  readonly feed: FeedService;
  readonly auth: AuthService;
}

/** The routes for the calendar feed, and the one calendar apps read. */
export class FeedRoutes {
  readonly #app: App;
  readonly #feed: FeedService;
  readonly #auth: AuthService;

  constructor({ app, feed, auth }: FeedRoutesDependencies) {
    this.#app = app;
    this.#feed = feed;
    this.#auth = auth;
  }

  /** Add the routes that manage the calendar feed, and the one calendar apps read. */
  add(): void {
    this.#app.get(FEED_PATH, (context) =>
      context.json({ active: this.#feed.active(context.get("user").id) }),
    );

    this.#app.post(FEED_PATH, (context) =>
      context.json({
        path: `/feeds/${new Noting(this.#auth).noted(context, "feedMade", () =>
          this.#feed.create(context.get("user").id),
        )}.ics`,
      }),
    );

    this.#app.post(`${FEED_PATH}/remove`, (context) => {
      this.#feed.remove(context.get("user").id);
      return context.json({ active: false });
    });

    this.#app.get("/feeds/:file", (context) => {
      const calendar = this.#feed.read(
        context.req.param("file").replace(/\.ics$/, ""),
      );
      if (calendar === null) {
        throw new HttpError(404, "notFound", "No such feed");
      }
      return context.body(calendar, 200, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "private, no-cache",
      });
    });
  }
}
