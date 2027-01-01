/** @file The OpenAPI document, made from the table of operations so that it cannot fall behind. */

import { z } from "zod";

import { Operations, type Operation } from "./operations.ts";
import { ApiSchemas } from "./schemas.ts";

/** Part of the document. */
type Json = Readonly<Record<string, unknown>>;

/** Describes the API for tools that read OpenAPI. */
export class OpenApiWriter {
  static readonly #idParameter: Json = {
    name: "id",
    in: "path",
    required: true,
    schema: { type: "string" },
  };
  static readonly #idOnly: Json = {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
  };
  static readonly #errorSchema = z.object({
    error: z.object({ code: z.string(), message: z.string() }),
  });
  /** The shapes with a name of their own, so that a generated client has one type for each. */
  static readonly #named: readonly (readonly [z.ZodType, string])[] = [
    [ApiSchemas.taskOutput, "Task"],
    [ApiSchemas.projectOutput, "Project"],
    [ApiSchemas.sectionOutput, "Section"],
    [ApiSchemas.labelOutput, "Label"],
    [ApiSchemas.attachmentOutput, "Attachment"],
    [ApiSchemas.commentOutput, "Comment"],
    [ApiSchemas.userOutput, "User"],
    [OpenApiWriter.#errorSchema, "Error"],
  ];

  /** The document. */
  static write(version: string, basePath: string): Json {
    const paths = new Map<string, Record<string, Json>>();
    for (const operation of Operations.all) {
      const path = operation.path.replace(":id", "{id}");
      paths.set(path, {
        ...paths.get(path),
        [operation.method]: OpenApiWriter.#describe(operation),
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
          OpenApiWriter.#named.map(([shape, name]) => [
            name,
            OpenApiWriter.#schemaOf(shape, "output"),
          ]),
        ),
      },
      paths: Object.fromEntries(paths),
    };
  }

  /** The name of a schema that is written once and referred to. */
  static #nameOf(schema: unknown): string | undefined {
    return OpenApiWriter.#named.find(([shape]) => shape === schema)?.[1];
  }

  /** The number a schema for one fixed number allows, or null for any other schema. */
  static #fixedNumber(schema: Json): unknown {
    const values: unknown = schema["enum"];
    return schema["type"] === "number" && Array.isArray(values)
      ? (values[0] as unknown)
      : null;
  }

  /** Say the same in fewer words, and leave room for fields that later versions send. */
  static #simplify(
    schema: Record<string, unknown>,
    io: "input" | "output",
  ): void {
    if (io === "output") {
      delete schema["additionalProperties"];
    }
    // OpenAPI 3.0 says it with `format: binary` alone.
    delete schema["contentEncoding"];
    if (schema["format"] === "date-time") {
      delete schema["pattern"];
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- JSON Schema holds schemas here
    const choices = (schema["anyOf"] ?? []) as readonly Json[];
    const numbers = choices.map((one) => OpenApiWriter.#fixedNumber(one));
    if (numbers.length > 0 && !numbers.includes(null)) {
      delete schema["anyOf"];
      schema["type"] = "integer";
      schema["enum"] = numbers;
    }
  }

  /** A JSON Schema for a shape, as it is sent or as it comes back, written out in full. */
  static #schemaOf(shape: z.ZodType, io: "input" | "output"): Json {
    const schema = z.toJSONSchema(shape, {
      io,
      target: "openapi-3.0",
      override: ({ zodSchema, jsonSchema, path }) => {
        const name =
          path.length === 0 ? undefined : OpenApiWriter.#nameOf(zodSchema);
        if (name === undefined) {
          OpenApiWriter.#simplify(jsonSchema, io);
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
  static #resultOf(shape: z.ZodType): Json {
    const name = OpenApiWriter.#nameOf(shape);
    return name === undefined
      ? OpenApiWriter.#schemaOf(shape, "output")
      : { $ref: `#/components/schemas/${name}` };
  }

  /** What an operation answers with. */
  static #answerOf({ output }: Operation): Json {
    if (output === null) {
      return { description: "Done" };
    }
    return output instanceof z.ZodType
      ? {
          description: "The result",
          ...OpenApiWriter.#content(OpenApiWriter.#resultOf(output)),
        }
      : {
          description: "The file",
          content: {
            [output.mediaType]: {
              schema: { type: "string", format: "binary" },
            },
          },
        };
  }

  /** A body: JSON, or a form. */
  static #content(schema: Json, type = "application/json"): Json {
    return { content: { [type]: { schema } } };
  }

  /** The query string's fields as parameters. */
  static #queryParameters(input: z.ZodType): Json[] {
    const schema = OpenApiWriter.#schemaOf(input, "input");
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- JSON Schema holds schemas here
    const properties = (schema["properties"] ?? {}) as Record<string, Json>;
    return Object.entries(properties).map(
      ([name, { description, ...field }]) => ({
        name,
        in: "query",
        required: false,
        ...(description === undefined ? {} : { description }),
        schema: field,
      }),
    );
  }

  /** What an operation works on, the first part of its path: `tasks`. */
  static #groupOf(path: string): string {
    return path.split("/")[1] ?? "";
  }

  /** One operation. */
  static #describe(operation: Operation): Json {
    const { method, path, name, summary, scope, input, status } = operation;
    const parameters = [
      ...(path.includes(":id") ? [OpenApiWriter.#idParameter] : []),
      ...(method === "get" && input !== null
        ? OpenApiWriter.#queryParameters(input)
        : []),
    ];
    return {
      operationId: name,
      summary,
      ...(scope === null
        ? {}
        : {
            description: `Needs a token with the scope \`${scope}\`.`,
            "x-scope": scope,
          }),
      tags: [OpenApiWriter.#groupOf(path)],
      ...(parameters.length === 0 ? {} : { parameters }),
      ...(method === "get" || input === null
        ? {}
        : {
            requestBody: {
              required: !input.safeParse(undefined).success,
              ...OpenApiWriter.#content(
                OpenApiWriter.#schemaOf(input, "input"),
                operation.isForm ? "multipart/form-data" : undefined,
              ),
            },
          }),
      responses: {
        [String(status)]: OpenApiWriter.#answerOf(operation),
        ...(Operations.answersIdOnly(operation)
          ? {
              "202": {
                description:
                  "Done, by a token that may not read the result: only its id",
                ...OpenApiWriter.#content(OpenApiWriter.#idOnly),
              },
            }
          : {}),
        default: {
          description: "What went wrong, and what to do",
          ...OpenApiWriter.#content(
            OpenApiWriter.#resultOf(OpenApiWriter.#errorSchema),
          ),
        },
      },
    };
  }
}
