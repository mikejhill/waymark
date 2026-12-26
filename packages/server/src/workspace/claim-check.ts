/** @file What a command may name that someone else has. */

import {
  CommandError,
  type Change,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

import type { SqliteStore } from "../store/index.ts";
import type { Attachments } from "./attachments.ts";

/** Refuses commands that reach for what belongs to someone else. */
export class ClaimCheck {
  /** Kinds only one person has, whose ids are names such as `theme` and not unique. */
  static readonly #personalKinds: ReadonlySet<EntityKind> = new Set([
    "member",
    "display",
    "setting",
    "notification",
  ]);

  readonly #store: SqliteStore;
  readonly #attachments: Attachments;

  constructor(store: SqliteStore, attachments: Attachments) {
    this.#store = store;
    this.#attachments = attachments;
  }

  /**
   * Refuse ids that would reach what belongs to someone else: devices make ids, so a command
   * can name anything.
   * @throws CommandError when a new entity has a used id, or a comment points at a stranger's file.
   */
  check(
    userId: string,
    before: WorkspaceState,
    changes: readonly Change[],
  ): void {
    for (const { kind, id, entity } of changes) {
      if (entity === null || ClaimCheck.#personalKinds.has(kind)) {
        continue;
      }
      if (
        !before[kind].has(id) &&
        this.#store.entities.idTaken(userId, kind, id)
      ) {
        throw new CommandError("invalid", "That id is already used");
      }
      if (kind === "comment" && "attachments" in entity) {
        this.#checkFiles(userId, entity.attachments);
      }
    }
  }

  /** Refuse files the user neither stored nor sees in a comment already. */
  #checkFiles(userId: string, files: readonly { readonly id: string }[]): void {
    for (const { id } of files) {
      if (
        this.#store.files.find(id)?.userId !== userId &&
        !this.#attachments.idsOf(userId).has(id)
      ) {
        throw new CommandError(
          "invalid",
          "An attached file is not on the server; attach it again",
        );
      }
    }
  }

  /** Whether only one person has things of a kind, so that nobody else hears of them. */
  static isPersonal(kind: EntityKind): boolean {
    return ClaimCheck.#personalKinds.has(kind);
  }
}
