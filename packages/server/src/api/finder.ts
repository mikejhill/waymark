/** @file Finds things by id, for whoever asked for them. */

import type { WorkspaceState } from "@waymark/sync";

import { HttpError } from "../shared/errors.ts";

/** The kinds of things the API handles one by one. */
export type Kind = "task" | "project" | "section" | "label" | "comment";

/** Finds what a request names. */
export class Finder {
  /** What a kind is called in messages. */
  static readonly #nouns: Readonly<Record<Kind, string>> = {
    task: "task",
    project: "project",
    section: "section",
    label: "label",
    comment: "comment",
  };

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** There is no live thing with this id that the user can see. */
  static missing(kind: Kind): HttpError {
    return new HttpError(404, "notFound", `No such ${Finder.#nouns[kind]}`);
  }

  /** A live entity, or an error the caller can act on. */
  find<K extends Kind>(
    kind: K,
    id: string,
  ): NonNullable<ReturnType<WorkspaceState[K]["get"]>> {
    const entity = this.#state[kind].get(id);
    if (entity?.deletedAt !== null) {
      throw Finder.missing(kind);
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the map for a kind holds entities of that kind, which the index type loses
    return entity as NonNullable<ReturnType<WorkspaceState[K]["get"]>>;
  }
}
