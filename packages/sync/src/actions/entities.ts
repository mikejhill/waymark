/** @file Helpers for any kind of entity: the live ones, and a place after the last. */

import { OrderKeys, type Project } from "@waymark/core";

import { Access } from "../access.ts";
import type { WorkspaceState } from "../state.ts";

/** Finds things in a workspace by name and place. */
export class Lookup {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** A key after the last of some ordered siblings. */
  static keyAfterLast(siblings: Iterable<{ readonly order: string }>): string {
    let last: string | null = null;
    for (const sibling of siblings) {
      if (last === null || OrderKeys.compare(sibling.order, last) > 0) {
        last = sibling.order;
      }
    }
    return OrderKeys.between(last, null);
  }

  /** Live entities of a map. */
  static live<T extends { readonly deletedAt: string | null }>(
    map: ReadonlyMap<string, T>,
  ): T[] {
    return [...map.values()].filter((entity) => entity.deletedAt === null);
  }

  /**
   * Find a live project by name, ignoring case. Of several with the name, it is the one at
   * hand, else one nobody else sees, so that nothing is shared by accident.
   */
  projectNamed(name: string, atHand: string | null): Project | undefined {
    const lower = name.toLowerCase();
    const named = Lookup.live(this.#state.project).filter(
      (project) =>
        project.archivedAt === null && project.name.toLowerCase() === lower,
    );
    return (
      named.find((project) => project.id === atHand) ??
      named.find(
        (project) => new Access(this.#state).membersOf(project.id).length === 0,
      ) ??
      named[0]
    );
  }
}
