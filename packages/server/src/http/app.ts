/** @file The HTTP API and static web app, built on Hono. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";
import { decodeCommand, type Command } from "@waymark/sync";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";

import type { AuthService, NewSession, SessionUser } from "../auth/index.js";
import { HttpError } from "../shared/errors.js";
import type { Logger } from "../shared/logger.js";
import type { WorkspaceService } from "../workspace/index.js";

/** What the app needs from the rest of the server. */
export interface AppDependencies {
  readonly auth: AuthService;
  readonly workspace: WorkspaceService;
  readonly logger: Logger;
  readonly webDir: string | null;
  readonly secureCookies: boolean;
  readonly version: string;
}

/** Request-scoped values set by middleware. */
interface Variables {
  user: SessionUser;
}

/** The Hono app type. */
type App = Hono<{ Variables: Variables }>;

const SESSION_COOKIE = "waymark_session";
const CLIENT_HEADER = "x-waymark-client";
const MAX_BATCH = 500;

/** Read a JSON body as unknown. */
async function jsonBody(context: Context): Promise<unknown> {
  try {
    const body: unknown = await context.req.json();
    return body;
  } catch {
    throw new HttpError(400, "badRequest", "Send a JSON body");
  }
}

/** Read `name` and `password` strings from a credentials body. */
function credentials(body: unknown): { name: string; password: string } {
  if (
    typeof body !== "object" ||
    body === null ||
    !("name" in body) ||
    !("password" in body)
  ) {
    throw new HttpError(400, "badRequest", "Send a name and a password");
  }
  const { name, password } = body;
  if (typeof name !== "string" || typeof password !== "string") {
    throw new HttpError(400, "badRequest", "Send a name and a password");
  }
  return { name, password };
}

/** Decode a command batch, failing on the first invalid command. */
function commandBatch(body: unknown): Command[] {
  if (
    typeof body !== "object" ||
    body === null ||
    !("commands" in body) ||
    !Array.isArray(body.commands)
  ) {
    throw new HttpError(400, "badRequest", "Send { commands: [...] }");
  }
  const raw: unknown[] = body.commands;
  if (raw.length > MAX_BATCH) {
    throw new HttpError(
      400,
      "badRequest",
      `Send at most ${String(MAX_BATCH)} commands at once`,
    );
  }
  return raw.map((item, index) => {
    const decoded = decodeCommand(item);
    if (!decoded.ok) {
      throw new HttpError(
        400,
        "badRequest",
        `Command ${String(index)} is invalid: ${decoded.error}`,
      );
    }
    return decoded.command;
  });
}

/** Read a non-negative integer query parameter. */
function revisionParam(value: string | undefined): number {
  const rev = Number(value ?? "0");
  if (!Number.isInteger(rev) || rev < 0) {
    throw new HttpError(400, "badRequest", "since must be a revision number");
  }
  return rev;
}

/** Add the API routes. */
function apiRoutes(app: App, deps: AppDependencies): void {
  const startSession = (context: Context, session: NewSession): Response => {
    setCookie(context, SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: deps.secureCookies,
      path: "/",
      expires: session.expiresAt,
    });
    return context.json({ user: session.user });
  };

  app.get("/api/health", (context) =>
    context.json({ status: "ok", version: deps.version }),
  );

  app.get("/api/session", (context) => {
    const user = deps.auth.authenticate(getCookie(context, SESSION_COOKIE));
    return context.json({ setupRequired: deps.auth.setupRequired(), user });
  });

  app.post("/api/setup", async (context) => {
    const { name, password } = credentials(await jsonBody(context));
    return startSession(context, await deps.auth.setup(name, password));
  });

  app.post("/api/sign-in", async (context) => {
    const { name, password } = credentials(await jsonBody(context));
    const client = context.req.header("x-forwarded-for") ?? "direct";
    return startSession(
      context,
      await deps.auth.signIn(name, password, client),
    );
  });

  app.post("/api/sign-out", (context) => {
    deps.auth.signOut(getCookie(context, SESSION_COOKIE));
    deleteCookie(context, SESSION_COOKIE, { path: "/" });
    return context.json({ signedOut: true });
  });

  app.use(
    "/api/sync/*",
    async (context: Context<{ Variables: Variables }>, next) => {
      const user = deps.auth.authenticate(getCookie(context, SESSION_COOKIE));
      if (user === null) {
        throw new HttpError(401, "unauthorized", "Sign in to continue");
      }
      context.set("user", user);
      await next();
    },
  );

  app.get("/api/sync/changes", (context) => {
    const since = revisionParam(context.req.query("since"));
    return context.json(
      deps.workspace.changesSince(context.get("user").id, since),
    );
  });

  app.post("/api/sync/commands", async (context) => {
    const commands = commandBatch(await jsonBody(context));
    const since = revisionParam(context.req.query("since"));
    const userId = context.get("user").id;
    const results = deps.workspace.apply(userId, commands);
    return context.json({
      results,
      ...deps.workspace.changesSince(userId, since),
    });
  });

  app.all("/api/*", () => {
    throw new HttpError(404, "notFound", "No such API route");
  });
}

/** Serve the built web app, falling back to index.html for client-side routes. */
function webRoutes(app: App, webDir: string): void {
  const root = path.relative(process.cwd(), webDir);
  app.use("/*", serveStatic({ root }));
  app.get("*", async (context) => {
    const html = await readFile(path.join(webDir, "index.html"), "utf8");
    return context.html(html);
  });
}

/** Build the application. */
export function createApp(deps: AppDependencies): App {
  const app: App = new Hono<{ Variables: Variables }>();

  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    }),
  );
  app.use("/api/*", bodyLimit({ maxSize: 2 * 1024 * 1024 }));
  app.use("/api/*", async (context, next) => {
    // Browsers cannot send this header cross-site without a CORS preflight, which this server never allows.
    if (
      context.req.method !== "GET" &&
      context.req.header(CLIENT_HEADER) === undefined
    ) {
      throw new HttpError(403, "forbidden", `Send the ${CLIENT_HEADER} header`);
    }
    await next();
  });

  app.onError((error, context) => {
    if (error instanceof HttpError) {
      return context.json(
        { error: { code: error.code, message: error.message } },
        error.status,
      );
    }
    deps.logger.log("error", "Unhandled error", {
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
  });

  apiRoutes(app, deps);
  if (deps.webDir !== null) {
    webRoutes(app, deps.webDir);
  }
  return app;
}
