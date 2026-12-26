/** @file The parts of other apps' files that are read. */

import { z } from "zod";

/** The parts of other apps' files that are read. */
export class DocumentSchemas {
  static readonly #text = z
    .string()
    .nullish()
    .transform((value) => value ?? "");
  static readonly #flag = z
    .boolean()
    .nullish()
    .transform((value) => value ?? false);
  static readonly #place = z.number().catch(0);
  /** The parts of a board's export that are kept. */
  static readonly board = z.object({
    name: DocumentSchemas.#text,
    desc: DocumentSchemas.#text,
    lists: z.array(
      z.object({
        id: z.string(),
        name: DocumentSchemas.#text,
        closed: DocumentSchemas.#flag,
        pos: DocumentSchemas.#place,
      }),
    ),
    cards: z.array(
      z.object({
        id: z.string(),
        idList: DocumentSchemas.#text,
        name: DocumentSchemas.#text,
        desc: DocumentSchemas.#text,
        closed: DocumentSchemas.#flag,
        pos: DocumentSchemas.#place,
        due: DocumentSchemas.#text,
        dueComplete: DocumentSchemas.#flag,
        labels: z
          .array(
            z.object({
              name: DocumentSchemas.#text,
              color: DocumentSchemas.#text,
            }),
          )
          .default([]),
        attachments: z
          .array(
            z.object({
              name: DocumentSchemas.#text,
              url: DocumentSchemas.#text,
            }),
          )
          .default([]),
      }),
    ),
    checklists: z
      .array(
        z.object({
          id: z.string(),
          idCard: DocumentSchemas.#text,
          name: DocumentSchemas.#text,
          pos: DocumentSchemas.#place,
          checkItems: z
            .array(
              z.object({
                id: z.string(),
                name: DocumentSchemas.#text,
                state: DocumentSchemas.#text,
                pos: DocumentSchemas.#place,
                due: DocumentSchemas.#text,
              }),
            )
            .default([]),
        }),
      )
      .default([]),
    actions: z
      .array(
        z.object({
          type: DocumentSchemas.#text,
          date: DocumentSchemas.#text,
          data: z.object({
            text: z.string().catch(""),
            card: z.object({ id: z.string() }).optional().catch(undefined),
          }),
          memberCreator: z
            .object({ fullName: DocumentSchemas.#text })
            .optional()
            .catch(undefined),
        }),
      )
      .catch([]),
  });
  /** The parts of a Google Tasks export that are kept. */
  static readonly google = z.object({
    kind: z.literal("tasks#taskLists"),
    items: z.array(
      z.object({
        title: DocumentSchemas.#text,
        items: z
          .array(
            z.object({
              id: z.string(),
              title: DocumentSchemas.#text,
              notes: DocumentSchemas.#text,
              status: DocumentSchemas.#text,
              completed: DocumentSchemas.#text,
              due: DocumentSchemas.#text,
              parent: DocumentSchemas.#text,
            }),
          )
          .default([]),
      }),
    ),
  });
}
