/** @file The public API's routes: a token instead of a session, and the same errors as the rest. */

import { Hono, type Context } from "hono";

import { HttpError } from "../shared/errors.ts";
import type { Bearer, TokenService } from "../tokens/index.ts";
import type { ApiService } from "./api-service.ts";
import { FileAnswer } from "./file-api.ts";
import { OpenApiWriter } from "./openapi.ts";
import { Operations, type Operation } from "./operations.ts";

/** Where the API lives. The number changes only when existing programs would break. */
export const API_PATH = "/api/v1";

/** Values set for one request. */
interface Variables {
  bearer: Bearer;
}

/** Serves the operations of the API. */
export class PublicApi {
  /** The routes, to mount at `API_PATH`. */
  static create(
    api: ApiService,
    tokens: TokenService,
    version: string,
  ): Hono<{ Variables: Variables }> {
    const app = new Hono<{ Variables: Variables }>();
    app.get("/openapi.json", (context) =>
      context.json(OpenApiWriter.write(version, API_PATH)),
    );
    app.use("*", async (context, next) => {
      context.set(
        "bearer",
        tokens.authenticate(context.req.header("authorization")),
      );
      context.header("cache-control", "no-store");
      await next();
    });
    for (const operation of Operations.all) {
      app.on(operation.method, operation.path, async (context) => {
        const { userId, scopes } = context.get("bearer");
        const { scope } = operation;
        if (scope !== null && !scopes.has(scope)) {
          throw new HttpError(
            403,
            "forbidden",
            `This needs a token with the scope ${scope}, which this one does not have`,
          );
        }
        const result = await operation.run({
          api,
          userId,
          id: context.req.param("id") ?? "",
          input: await PublicApi.#inputOf(context, operation),
        });
        if (result instanceof FileAnswer) {
          const bytes = new Uint8Array(result.bytes);
          return context.body(bytes, 200, result.headers());
        }
        if (result === undefined || operation.status === 204) {
          return context.body(null, 204);
        }
        return Operations.answersIdOnly(operation, scopes)
          ? context.json("id" in result ? { id: result.id } : {}, 202)
          : context.json(result, operation.status);
      });
    }
    return app;
  }

  /** What an operation was sent: the query string of a `get`, or the JSON body of the rest. */
  static async #inputOf(
    context: Context,
    { method, input, isForm }: Operation,
  ): Promise<unknown> {
    if (input === null) {
      return null;
    }
    if (method === "get") {
      return context.req.query();
    }
    if (isForm) {
      return PublicApi.#formOf(context);
    }
    const text = await context.req.text();
    if (text === "" && input.safeParse(undefined).success) {
      return undefined;
    }
    try {
      const body: unknown = JSON.parse(text);
      return body;
    } catch {
      throw new HttpError(400, "badRequest", "Send a JSON body");
    }
  }

  /** The parts of a form; of several with one name, all of them. */
  static async #formOf(context: Context): Promise<unknown> {
    try {
      return await context.req.parseBody({ all: true });
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        throw error;
      }
      throw new HttpError(400, "badRequest", "Send a multipart/form-data body");
    }
  }
}
