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
    const page = async (context: Context): Promise<Response> =>
      context.html(await this.#page(pathOf?.(context) ?? ""));
    if (pathOf !== undefined) {
      // Before the files, one of which is the page as it was built.
      this.#app.get("/", page);
      this.#app.get("/index.html", page);
    }
    this.#app.use("/*", serveStatic({ root }));
    // A page from before an update can ask for files that are gone; the page is no answer.
    this.#app.get("/assets/*", () => {
      throw new HttpError(404, "notFound", "No such file");
    });
    this.#app.get("*", page);
  }

  /** The page, which finds its files under a path. */
  async #page(under: string): Promise<string> {
    const html = await readFile(path.join(this.#dir, "index.html"), "utf8");
    return html.replaceAll(/(?<=\s(?:src|href)=")\//g, `${under}/`);
  }
}
