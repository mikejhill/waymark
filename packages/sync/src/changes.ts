/** @file Makes changes to entities. */

import type { Change, EntityKind, EntityMap } from "./state.ts";

/** Makes changes to entities. */
export class Changes {
  /** Build a change; the one place a kind and its entity type are tied together. */
  static of<K extends EntityKind>(
    kind: K,
    id: string,
    entity: EntityMap[K] | null,
  ): Change {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the signature pairs the kind with its entity, which the union cannot say
    return { kind, id, entity } as Change;
  }

  /** Set `deletedAt` on an entity, keeping its kind. */
  static withDeletedAt(
    change: Change,
    deletedAt: string | null,
    at: string,
  ): Change {
    if (change.entity === null) {
      return change;
    }
    return Changes.of(change.kind, change.id, {
      ...change.entity,
      deletedAt,
      updatedAt: at,
    });
  }
}
