/** @file Reads stored entities, also those from earlier versions. */

import {
  ENTITY_KINDS,
  Schemas,
  type Change,
  type EntityKind,
} from "@waymark/sync";
import { z } from "zod";

import type { EntityRow } from "../store/index.ts";

/** Reads stored entities. */
export class EntityRows {
  static readonly #schemas = {
    team: Schemas.team,
    folder: Schemas.folder,
    task: Schemas.task,
    project: Schemas.project,
    member: Schemas.member,
    section: Schemas.section,
    label: Schemas.label,
    view: Schemas.view,
    template: Schemas.template,
    display: Schemas.display,
    setting: Schemas.setting,
    comment: Schemas.comment,
    notification: Schemas.notification,
  } as const;

  /** Decode a stored row into a change, validating the stored JSON against its schema. */
  static decode(row: EntityRow): Change | null {
    if (!EntityRows.#isKind(row.kind)) {
      return null;
    }
    if (row.data === null) {
      return { kind: row.kind, id: row.id, entity: null };
    }
    const value = EntityRows.#parse(row.data);
    const schema = EntityRows.#schemas[row.kind];
    const parsed = schema.safeParse(value);
    const result = parsed.success
      ? parsed
      : schema.safeParse(EntityRows.#mended(value));
    if (!result.success) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each schema decodes its own kind
    return { kind: row.kind, id: row.id, entity: result.data } as Change;
  }

  /** True when the text names an entity kind. */
  static #isKind(value: string): value is EntityKind {
    return (ENTITY_KINDS as readonly string[]).includes(value);
  }

  /** Parse stored JSON; a damaged row reads as nothing, so it cannot take the account with it. */
  static #parse(data: string): unknown {
    try {
      return JSON.parse(data) as unknown;
    } catch {
      return null;
    }
  }

  /**
   * An entity kept by an earlier version, without what later ones refuse: dates that do not
   * exist, reminders at such dates, and attachments whose id is not a file's.
   */
  static #mended(value: unknown): unknown {
    if (typeof value !== "object" || value === null) {
      return value;
    }
    const entity = new Map<string, unknown>(Object.entries(value));
    const { deadline, due, reminders } = Schemas.task.shape;
    for (const [field, schema] of Object.entries({ deadline, due })) {
      if (entity.has(field) && !schema.safeParse(entity.get(field)).success) {
        entity.set(field, null);
      }
    }
    const lists = {
      attachments: z.array(Schemas.attachment),
      reminders,
    };
    for (const [field, schema] of Object.entries(lists)) {
      const items = entity.get(field);
      if (Array.isArray(items)) {
        entity.set(
          field,
          items.filter((item) => schema.safeParse([item]).success),
        );
      }
    }
    return Object.fromEntries(entity);
  }
}
