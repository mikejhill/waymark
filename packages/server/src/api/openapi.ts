/** @file The OpenAPI document, made from the table of operations so that it cannot fall behind. */

import { z } from "zod";

import { OPERATIONS, type Operation } from "./operations.js";
import {
  commentOutput,
  labelOutput,
  projectOutput,
  sectionOutput,
  taskOutput,
  userOutput,
} from "./schemas.js";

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

/** The shapes with a name of their own, so that a generated client has one type for each. */
const NAMED: ReadonlyMap<unknown, string> = new Map<unknown, string>([
  [taskOutput, "Task"],
  [projectOutput, "Project"],
  [sectionOutput, "Section"],
  [labelOutput, "Label"],
  [commentOutput, "Comment"],
  [userOutput, "User"],
  [ERROR_SCHEMA, "Error"],
]);

/** The number a schema for one fixed number allows, or null for any other schema. */
function fixedNumber(schema: Json): unknown {
  const values: unknown = schema["enum"];
  return schema["type"] === "number" && Array.isArray(values)
    ? (values[0] as unknown)
    : null;
}

/** Say the same in fewer words, and leave room for fields that later versions send. */
function simplify(
  schema: Record<string, unknown>,
  io: "input" | "output",
): void {
  if (io === "output") {
    delete schema["additionalProperties"];
  }
  if (schema["format"] === "date-time") {
    delete schema["pattern"];
  }
  const choices = (schema["anyOf"] ?? []) as readonly Json[];
  const numbers = choices.map(fixedNumber);
  if (numbers.length > 0 && !numbers.includes(null)) {
    delete schema["anyOf"];
    schema["type"] = "integer";
    schema["enum"] = numbers;
  }
}

/** A JSON Schema for a shape, as it is sent or as it comes back, written out in full. */
function schemaOf(shape: z.ZodType, io: "input" | "output"): Json {
  const schema = z.toJSONSchema(shape, {
    io,
    target: "openapi-3.0",
    override: ({ zodSchema, jsonSchema, path }) => {
      const name = path.length === 0 ? undefined : NAMED.get(zodSchema);
      if (name === undefined) {
        simplify(jsonSchema, io);
        return;
      }
      for (const key of Object.keys(jsonSchema)) {
        Reflect.deleteProperty(jsonSchema, key);
      }
      jsonSchema.$ref = `#/components/schemas/${name}`;
    },
  });
  return { ...schema };
}

/** The schema of what comes back: a reference when it has a name. */
function resultOf(shape: z.ZodType): Json {
  const name = NAMED.get(shape);
  return name === undefined
    ? schemaOf(shape, "output")
    : { $ref: `#/components/schemas/${name}` };
}

/** A JSON body. */
function content(schema: Json): Json {
  return { content: { "application/json": { schema } } };
}

/** The query string's fields as parameters. */
function queryParameters(input: z.ZodType): Json[] {
  const schema = schemaOf(input, "input");
  const fields = new Map(
    Object.entries((schema["properties"] ?? {}) as Record<string, Json>),
  );
  return [...fields].map(([name, { description, ...field }]) => ({
    name,
    in: "query",
    required: false,
    ...(description === undefined ? {} : { description }),
    schema: field,
  }));
}

/** What an operation works on, the first part of its path: `tasks`. */
function groupOf(path: string): string {
  return path.split("/")[1] ?? "";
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
    tags: [groupOf(path)],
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
        ...(output === null ? {} : content(resultOf(output))),
      },
      default: {
        description: "What went wrong, and what to do",
        ...content(resultOf(ERROR_SCHEMA)),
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
      schemas: Object.fromEntries(
        [...NAMED].map(([shape, name]) => [
          name,
          schemaOf(shape as z.ZodType, "output"),
        ]),
      ),
    },
    paths: Object.fromEntries(paths),
  };
}
