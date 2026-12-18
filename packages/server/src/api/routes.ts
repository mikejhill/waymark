/** @file The public API's routes: a token instead of a session, and the same errors as the rest. */

import { Hono, type Context } from "hono";

import { HttpError } from "../shared/errors.js";
import type { Bearer, TokenService } from "../tokens/index.js";
import type { ApiService } from "./api-service.js";
import { openApi } from "./openapi.js";
import { OPERATIONS, type Operation } from "./operations.js";

/** Where the API lives. The number changes only when existing programs would break. */
export const API_PATH = "/api/v1";

/** Values set for one request. */
interface Variables {
  bearer: Bearer;
}

/** What an operation was sent: the query string of a `get`, or the JSON body of the rest. */
async function inputOf(
  context: Context,
  { method, input }: Operation,
): Promise<unknown> {
  if (input === null) {
    return null;
  }
  if (method === "get") {
    return context.req.query();
  }
  try {
    const body: unknown = await context.req.json();
    return body;
  } catch {
    throw new HttpError(400, "badRequest", "Send a JSON body");
  }
}

/** The routes, to mount at `API_PATH`. */
export function publicApi(
  api: ApiService,
  tokens: TokenService,
  version: string,
): Hono<{ Variables: Variables }> {
  const app = new Hono<{ Variables: Variables }>();
  app.get("/openapi.json", (context) =>
    context.json(openApi(version, API_PATH)),
  );
  app.use("*", async (context, next) => {
    context.set(
      "bearer",
      tokens.authenticate(context.req.header("authorization")),
    );
    context.header("cache-control", "no-store");
    await next();
  });
  for (const operation of OPERATIONS) {
    app.on(operation.method, operation.path, async (context) => {
      const { userId, canWrite } = context.get("bearer");
      if (operation.method !== "get" && !canWrite) {
        throw new HttpError(403, "forbidden", "This token can only read");
      }
      const result = await operation.run({
        api,
        userId,
        id: context.req.param("id") ?? "",
        input: await inputOf(context, operation),
      });
      return operation.status === 204
        ? context.body(null, 204)
        : context.json(result as object, operation.status);
    });
  }
  return app;
}
