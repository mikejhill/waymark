/** @file The OpenAPI document, made from the table of operations so that it cannot fall behind. */

import { z } from "zod";

import { OPERATIONS, type Operation } from "./operations.js";

/** Part of the document. */
type Json = Readonly<Record<string, unknown>>;

const ID_PARAMETER: Json = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "string" },
};

const ERROR_SCHEMA = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** A JSON Schema for a shape, as it is sent or as it comes back. */
function schemaOf(shape: z.ZodType, io: "input" | "output"): Json {
  const schema = z.toJSONSchema(shape, { io, target: "openapi-3.0" });
  return { ...schema };
}

/** A JSON body. */
function content(schema: Json): Json {
  return { content: { "application/json": { schema } } };
}

/** The query string's fields as parameters. */
function queryParameters(input: z.ZodType): Json[] {
  const schema = schemaOf(input, "input");
  const fields = new Map(
    Object.entries((schema["properties"] ?? {}) as Record<string, unknown>),
  );
  return [...fields].map(([name, field]) => ({
    name,
    in: "query",
    required: false,
    schema: field,
  }));
}

/** One operation. */
function describe(operation: Operation): Json {
  const { method, path, name, summary, input, output, status } = operation;
  const parameters = [
    ...(path.includes(":id") ? [ID_PARAMETER] : []),
    ...(method === "get" && input !== null ? queryParameters(input) : []),
  ];
  return {
    operationId: name,
    summary,
    ...(parameters.length === 0 ? {} : { parameters }),
    ...(method === "get" || input === null
      ? {}
      : {
          requestBody: {
            required: true,
            ...content(schemaOf(input, "input")),
          },
        }),
    responses: {
      [String(status)]: {
        description: output === null ? "Done" : "The result",
        ...(output === null ? {} : content(schemaOf(output, "output"))),
      },
      default: {
        description: "What went wrong, and what to do",
        ...content(schemaOf(ERROR_SCHEMA, "output")),
      },
    },
  };
}

/** The document. */
export function openApi(version: string, basePath: string): Json {
  const paths = new Map<string, Record<string, Json>>();
  for (const operation of OPERATIONS) {
    const path = operation.path.replace(":id", "{id}");
    paths.set(path, {
      ...paths.get(path),
      [operation.method]: describe(operation),
    });
  }
  return {
    openapi: "3.0.3",
    info: {
      title: "Waymark API",
      version,
      license: { name: "MIT" },
      description:
        "Work with your tasks from scripts and other apps. Make a token in Waymark under Integrations.",
    },
    servers: [{ url: basePath }],
    security: [{ token: [] }],
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer" } },
    },
    paths: Object.fromEntries(paths),
  };
}
