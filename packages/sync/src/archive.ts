/** @file The open export format: everything in one workspace, and how it is added to another. */

import { z } from "zod";

import { Schemas } from "./schemas.ts";
import { type WorkspaceState } from "./state.ts";

/** The version of the format this code writes, and the newest it reads. */
export const ARCHIVE_VERSION = 1;

/** Everything in a workspace. */
export type Archive = z.output<typeof Archives.schema>;

/** Writes and reads whole workspaces as files. */
export class Archives {
  /** How many completions one import counts, which is a hundred a day for 27 years. */
  static readonly #maxCompletions = 1_000_000;
  /** Everything in a workspace, as one JSON document. */
  static readonly schema = z.object({
    format: z.literal("waymark"),
    version: z.literal(ARCHIVE_VERSION),
    exportedAt: z.iso.datetime(),
    /** Whose workspace it was. */
    user: z.object({ id: z.string().max(64), name: z.string().max(60) }),
    entities: z.object({
      team: Archives.#listOf(Schemas.team),
      folder: Archives.#listOf(Schemas.folder),
      project: Archives.#listOf(Schemas.project),
      member: Archives.#listOf(Schemas.member),
      section: Archives.#listOf(Schemas.section),
      label: Archives.#listOf(Schemas.label),
      view: Archives.#listOf(Schemas.view),
      template: Archives.#listOf(Schemas.template),
      task: Archives.#listOf(Schemas.task),
      display: Archives.#listOf(Schemas.display),
      setting: Archives.#listOf(Schemas.setting),
      comment: Archives.#listOf(Schemas.comment),
      notification: Archives.#listOf(Schemas.notification),
    }),
    /** How many tasks the user completed, by day and project. */
    completions: z
      .array(
        z.object({
          day: Schemas.isoDate,
          projectId: z.string().max(64).nullable(),
          count: z.number().int().min(1).max(10_000),
        }),
      )
      .refine(
        (tallies) =>
          tallies.reduce((sum, { count }) => sum + count, 0) <=
          Archives.#maxCompletions,
        { error: "more were completed than can be" },
      )
      .default([]),
    /** What happened, newest first, to read; importing leaves it out. */
    history: z.array(z.unknown()).default([]),
  });

  /** Every entity in a workspace by kind, the trash included. */
  static entitiesOf(state: WorkspaceState): Archive["entities"] {
    return {
      team: [...state.team.values()],
      folder: [...state.folder.values()],
      project: [...state.project.values()],
      member: [...state.member.values()],
      section: [...state.section.values()],
      label: [...state.label.values()],
      view: [...state.view.values()],
      template: [...state.template.values()],
      task: [...state.task.values()],
      display: [...state.display.values()],
      setting: [...state.setting.values()].flatMap((setting) => {
        const known = Schemas.setting.safeParse(setting);
        return known.success ? [known.data] : [];
      }),
      comment: [...state.comment.values()],
      notification: [...state.notification.values()],
    };
  }

  /** Entities of one kind, no two with the same id. */
  static #listOf<T extends z.core.$ZodType<{ readonly id: string }>>(
    schema: T,
  ): z.ZodDefault<z.ZodArray<T>> {
    return z
      .array(schema)
      .refine(
        (items) => new Set(items.map(({ id }) => id)).size === items.length,
        {
          error: "two have the same id",
        },
      )
      .default([]);
  }
}
