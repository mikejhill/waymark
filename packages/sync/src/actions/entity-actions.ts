/** @file Commands that work the same for many kinds of things. */

import { type SavedView } from "@waymark/core";

import { type Command, type UpdateTarget } from "../commands.ts";
import { type EntityKind } from "../state.ts";
import type { ActionContext } from "./action-context.ts";
import { Lookup } from "./entities.ts";

/** Makes the commands that work the same for many kinds of things. */
export class EntityActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Fields every new entity starts with. */
  base(): {
    id: string;
    createdAt: string;
    updatedAt: string;
    deletedAt: null;
  } {
    const at = this.#context.now.toISOString();
    return {
      id: this.#context.newId(),
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
  }

  /** An `update` command. */
  update(target: UpdateTarget): Command {
    return {
      id: this.#context.newId(),
      type: "update",
      at: this.#context.now.toISOString(),
      target,
    };
  }

  /** Commands moving an entity to the trash. */
  trash(kind: Exclude<EntityKind, "member">, entityId: string): Command[] {
    return [
      {
        id: this.#context.newId(),
        type: "delete",
        at: this.#context.now.toISOString(),
        kind,
        entityId,
      },
    ];
  }

  /** Commands bringing an entity back from the trash. */
  restore(kind: Exclude<EntityKind, "member">, entityId: string): Command[] {
    return [
      {
        id: this.#context.newId(),
        type: "restore",
        at: this.#context.now.toISOString(),
        kind,
        entityId,
      },
    ];
  }

  /** Commands saving a query as a view. */
  addView(name: string, query: string): Command[] {
    const view: SavedView = {
      ...this.base(),
      name,
      query,
      color: "slate",
      order: Lookup.keyAfterLast(Lookup.live(this.#context.state.view)),
      favorite: false,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "view", value: view },
      },
    ];
  }

  /** Commands renaming a project, section, view, team, or folder. */
  rename(
    kind: "project" | "section" | "view" | "team" | "folder" | "template",
    id: string,
    name: string,
  ): Command[] {
    return [this.update({ kind, id, changes: { name } })];
  }

  /** Commands marking a project, label, or saved view as a favorite, or not. */
  toggleFavorite(kind: "project" | "label" | "view", id: string): Command[] {
    const favorite = this.#context.state[kind].get(id)?.favorite ?? false;
    return [this.update({ kind, id, changes: { favorite: !favorite } })];
  }
}
