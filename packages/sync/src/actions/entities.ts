/** @file Helpers for any kind of entity: the live ones, and a place after the last. */

import { compareKeys, keyBetween, type Project } from "@waymark/core";

import { membersOf } from "../access.js";
import type { WorkspaceState } from "../state.js";

/** A key after the last of some ordered siblings. */
export function keyAfterLast(
  siblings: Iterable<{ readonly order: string }>,
): string {
  let last: string | null = null;
  for (const sibling of siblings) {
    if (last === null || compareKeys(sibling.order, last) > 0) {
      last = sibling.order;
    }
  }
  return keyBetween(last, null);
}

/** Live entities of a map. */
export function live<T extends { readonly deletedAt: string | null }>(
  map: ReadonlyMap<string, T>,
): T[] {
  return [...map.values()].filter((entity) => entity.deletedAt === null);
}

/**
 * Find a live project by name, ignoring case. Of several with the name, it is the one at
 * hand, else one nobody else sees, so that nothing is shared by accident.
 */
export function projectNamed(
  state: WorkspaceState,
  name: string,
  atHand: string | null,
): Project | undefined {
  const lower = name.toLowerCase();
  const named = live(state.project).filter(
    (project) =>
      project.archivedAt === null && project.name.toLowerCase() === lower,
  );
  return (
    named.find((project) => project.id === atHand) ??
    named.find((project) => membersOf(state, project.id).length === 0) ??
    named[0]
  );
}
