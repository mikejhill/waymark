/** @file The routes that serve the web app itself. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";

import { HttpError } from "../shared/errors.ts";
import type { App } from "./request.ts";

/** The routes for the pages and files of the web app. */
export class WebRoutes {
  readonly #app: App;
  readonly #dir: string;

  constructor(app: App, dir: string) {
    this.#app = app;
    this.#dir = dir;
  }

  /** Add the routes: every address that is not a file is for the app in the page. */
  add(): void {
    const root = path.relative(process.cwd(), this.#dir);
    this.#app.use("/*", serveStatic({ root }));
    // A page from before an update can ask for files that are gone; the page is no answer.
    this.#app.get("/assets/*", () => {
      throw new HttpError(404, "notFound", "No such file");
    });
    this.#app.get("*", async (context) => {
      const html = await readFile(path.join(this.#dir, "index.html"), "utf8");
      return context.html(html);
    });
  }
}
