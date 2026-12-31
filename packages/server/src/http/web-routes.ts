/** @file The routes that serve the web app itself. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";
import type { Context } from "hono";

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

  /**
   * Add the routes: every address that is not a file is for the app in the page.
   * @param pathOf - The path Waymark is under, for the page to find its files; none, if left out.
   */
  add(pathOf?: (context: Context) => string): void {
    const root = path.relative(process.cwd(), this.#dir);
    if (pathOf !== undefined) {
      const page = async (context: Context): Promise<Response> =>
        context.html(
          (await this.#page()).replaceAll(
            /(?<=\s(?:src|href)=")\//g,
            `${pathOf(context)}/`,
          ),
        );
      this.#app.get("/", page);
      this.#app.get("/index.html", page);
    }
    this.#app.use("/*", serveStatic({ root }));
    // A page from before an update can ask for files that are gone; the page is no answer.
    this.#app.get("/assets/*", () => {
      throw new HttpError(404, "notFound", "No such file");
    });
    this.#app.get("*", async (context) => context.html(await this.#page()));
  }

  /** The page as it was built. */
  async #page(): Promise<string> {
    return readFile(path.join(this.#dir, "index.html"), "utf8");
  }
}
