/** @file What is different between versions of an entity. */

import { type Entity } from "./state.ts";

/** Compares versions of an entity. */
export class EntityDiff {
  /** Fields that say when something changed, not what. */
  static readonly #bookkeeping = new Set([
    "id",
    "createdAt",
    "updatedAt",
    "deletedAt",
  ]);

  /** The fields an action changed that nobody changed again, with their old values. */
  static oldValues(
    before: Entity,
    after: Entity,
    current: Entity,
  ): ReadonlyMap<string, unknown> {
    const old = EntityDiff.#fieldsOf(before);
    const made = EntityDiff.#fieldsOf(after);
    const now = EntityDiff.#fieldsOf(current);
    const changed = [...new Set([...old.keys(), ...made.keys()])].filter(
      (name) =>
        !EntityDiff.#bookkeeping.has(name) &&
        !EntityDiff.#isSame(old.get(name), made.get(name)) &&
        EntityDiff.#isSame(now.get(name), made.get(name)),
    );
    return new Map(changed.map((name) => [name, old.get(name)]));
  }

  /** Whether nobody changed an entity since the action. */
  static isUnchanged(after: Entity, current: Entity): boolean {
    const now = EntityDiff.#fieldsOf(current);
    return [...EntityDiff.#fieldsOf(after)].every(
      ([name, value]) =>
        EntityDiff.#bookkeeping.has(name) ||
        EntityDiff.#isSame(value, now.get(name)),
    );
  }

  /** An entity's fields by name. */
  static #fieldsOf(entity: Entity): ReadonlyMap<string, unknown> {
    return new Map<string, unknown>(Object.entries(entity));
  }

  /** Whether two field values are the same. */
  static #isSame(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}
