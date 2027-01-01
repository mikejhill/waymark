/** @file What protects every route: headers, limits on size, and one way to report errors. */

import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";

import { API_PATH } from "../api/index.ts";
import { MAX_ARCHIVE_BYTES } from "../archive/index.ts";
import { MAX_SPOKEN_BYTES } from "../assist/index.ts";
import { MAX_FILE_BYTES } from "../files/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { Logger } from "../shared/logger.ts";
import { FILES_PATH, IMPORT_PATH, SPOKEN_PATH } from "./paths.ts";
import type { App, Variables } from "./request.ts";

/** What protection depends on where Waymark runs. */
interface Protection {
  /** Tell browsers to use nothing but HTTPS for this host. */
  readonly strictTransport: boolean;
  /** Let a page of the same host show Waymark inside it, as Home Assistant does. */
  readonly isFramed: boolean;
}

/** Puts the same protection around every route. */
export class Defenses {
  static readonly #clientHeader = "x-waymark-client";
  static readonly #smallBytes = 2 * 1024 * 1024;
  static readonly #formBytes = 64 * 1024;

  readonly #app: App;
  readonly #logger: Logger;

  constructor(app: App, logger: Logger) {
    this.#app = app;
    this.#logger = logger;
  }

  /** Add everything. */
  add(protection: Protection): void {
    this.#addHeaders(protection);
    this.#addLimits();
    this.#app.use("/api/*", async (context, next) => {
      // Browsers cannot send this header cross-site without a CORS preflight, which this server never allows.
      if (
        // A token is never sent by a browser on its own, so it needs no such proof.
        !context.req.path.startsWith(`${API_PATH}/`) &&
        context.req.method !== "GET" &&
        context.req.header(Defenses.#clientHeader) === undefined
      ) {
        throw new HttpError(
          403,
          "forbidden",
          `Send the ${Defenses.#clientHeader} header`,
        );
      }
      await next();
    });
    this.#app.onError((error, context) => this.#answer(error, context));
  }

  /** Add the headers that say what a page may do, and what may be kept of an answer. */
  #addHeaders({ strictTransport, isFramed }: Protection): void {
    this.#app.use(
      "*",
      secureHeaders({
        strictTransportSecurity: strictTransport,
        contentSecurityPolicy: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          styleSrc: ["'self'"],
          connectSrc: ["'self'"],
          // An attached PDF, which the page itself puts together to show it.
          frameSrc: ["'self'", "blob:"],
          frameAncestors: [isFramed ? "'self'" : "'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
        permissionsPolicy: {
          camera: [],
          geolocation: [],
          // Only for this page itself, to speak a task.
          microphone: ["self"],
          payment: [],
          usb: [],
        },
      }),
    );
    this.#app.use("/api/*", async (context, next) => {
      await next();
      // Answers are someone's own, so nothing on the way or on the disk keeps them.
      if (!context.res.headers.has("cache-control")) {
        context.header("cache-control", "no-store");
      }
    });
  }

  /** Limit how much a request may send. */
  #addLimits(): void {
    const onError = (): never => {
      throw new HttpError(
        413,
        "tooLarge",
        "This is more than the server takes at once",
      );
    };
    const small = bodyLimit({ maxSize: Defenses.#smallBytes, onError });
    const limits = new Map(
      [
        { path: FILES_PATH, maxSize: MAX_FILE_BYTES },
        // A form around the file takes some room of its own.
        {
          path: `${API_PATH}/files`,
          maxSize: MAX_FILE_BYTES + Defenses.#formBytes,
        },
        { path: SPOKEN_PATH, maxSize: MAX_SPOKEN_BYTES },
        { path: IMPORT_PATH, maxSize: MAX_ARCHIVE_BYTES },
      ].map(({ path, maxSize }) => [path, bodyLimit({ maxSize, onError })]),
    );
    this.#app.use(
      "/api/*",
      async (context: Context<{ Variables: Variables }, string>, next) =>
        (limits.get(context.req.path) ?? small)(context, next),
    );
  }

  /** Say what went wrong; what nobody expected goes to the log only. */
  #answer(error: Error, context: Context): Response {
    if (error instanceof HttpError) {
      if (error.retryAfter !== null) {
        context.header("retry-after", String(error.retryAfter));
      }
      return context.json(
        { error: { code: error.code, message: error.message } },
        error.status,
      );
    }
    this.#logger.log("error", "Unhandled error", {
      path: context.req.path,
      error: error.stack ?? error.message,
    });
    return context.json(
      {
        error: {
          code: "internal",
          message: "Something went wrong on the server",
        },
      },
      500,
    );
  }
}
