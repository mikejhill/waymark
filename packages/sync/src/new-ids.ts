/** @file New ids for what an import adds, so that it never touches what is there. */

import type { Label } from "@waymark/core";

import type { Archive } from "./archive.ts";
import type { WorkspaceState } from "./state.ts";
import { WorkspaceStates } from "./state.ts";

/** The kinds that get a new id. An id stands for one thing only among those of its kind. */
const RENEWED = [
  "team",
  "folder",
  "project",
  "section",
  "label",
  "view",
  "template",
  "task",
  "comment",
] as const;

/** A kind that gets a new id. */
type RenewedKind = (typeof RENEWED)[number];

/** Gives everything an import keeps a new id, and finds the new one for an old one. */
export class NewIds {
  readonly #state: WorkspaceState;
  readonly #archive: Archive;
  readonly #newId: () => string;
  /** The new id of everything that is kept, by kind. */
  readonly #ids = new Map<RenewedKind, Map<string, string>>(
    RENEWED.map((kind) => [kind, new Map()]),
  );
  /** The user's own Inbox, which the archive's becomes. */
  readonly inboxId: string;
  #skipped = 0;

  constructor(state: WorkspaceState, archive: Archive, newId: () => string) {
    this.#state = state;
    this.#archive = archive;
    this.#newId = newId;
    this.inboxId = WorkspaceStates.inboxOf(state)?.id ?? "";
    this.#assignIds();
  }

  /** How many things were left out because what they belong to is not in the archive. */
  get skipped(): number {
    return this.#skipped;
  }

  /** Set the new id of something. */
  #setId(kind: RenewedKind, old: string, id: string): void {
    this.#ids.get(kind)?.set(old, id);
  }

  /**
   * Give a new id to whatever is live and belongs to something that is kept. What belongs to
   * something in the trash stays behind with it; what belongs to nothing counts as skipped.
   */
  #assignIds(): void {
    const { entities } = this.#archive;
    const held = new Map(
      RENEWED.map((kind) => [
        kind,
        new Set(entities[kind].map(({ id }) => id)),
      ]),
    );
    const keep = <T extends { id: string; deletedAt: string | null }>(
      kind: RenewedKind,
      items: readonly T[],
      ownerOf: (item: T) => readonly [RenewedKind, string] | null = () => null,
    ): void => {
      for (const item of items.filter(({ deletedAt }) => deletedAt === null)) {
        const [owner, id] = ownerOf(item) ?? [];
        if (owner === undefined || this.id(owner, id) !== null) {
          this.#setId(kind, item.id, this.#newId());
        } else if (held.get(owner)?.has(id ?? "") !== true) {
          this.#skipped++;
        }
      }
    };
    keep("team", entities.team);
    keep("folder", entities.folder, ({ teamId }) => ["team", teamId]);
    keep("project", entities.project);
    for (const { id, isInbox } of entities.project) {
      if (isInbox) {
        this.#setId("project", id, this.inboxId);
      }
    }
    keep("section", entities.section, ({ projectId }) => [
      "project",
      projectId,
    ]);
    keep("label", entities.label);
    for (const label of entities.label) {
      const existing = this.#existingLabel(label);
      if (existing !== undefined) {
        this.#setId("label", label.id, existing.id);
      }
    }
    keep("view", entities.view);
    keep("template", entities.template);
    // A task whose project is not in the archive is kept, in the Inbox.
    keep("task", entities.task, ({ projectId }) =>
      held.get("project")?.has(projectId) === true
        ? ["project", projectId]
        : null,
    );
    keep("comment", entities.comment, ({ taskId, projectId }) =>
      taskId === null ? ["project", projectId ?? ""] : ["task", taskId],
    );
  }

  /** The user's own live label with the same name, which an imported one becomes. */
  #existingLabel(label: Label): Label | undefined {
    return NewIds.isPersonal(label) && label.deletedAt === null
      ? [...this.#state.label.values()].find(
          (other) =>
            NewIds.isPersonal(other) &&
            other.deletedAt === null &&
            other.name.toLowerCase() === label.name.toLowerCase(),
        )
      : undefined;
  }

  /** The new id for an old one of a kind, or null when that is not kept. */
  id(kind: RenewedKind, old: string | null | undefined): string | null {
    return this.#ids.get(kind)?.get(old ?? "") ?? null;
  }

  /** The kept items of a kind with their new ids; `fix` points their other ids at the new ones. */
  renewed<T extends { readonly id: string }>(
    kind: RenewedKind,
    items: readonly T[],
    fix: (item: T) => Partial<T> = () => ({}),
  ): T[] {
    return items.flatMap((item) => {
      const id = this.id(kind, item.id);
      return id === null ? [] : [{ ...item, ...fix(item), id }];
    });
  }

  /** The new id of what a key or address such as `project/x` names, or null when it is not kept. */
  renamed(name: string, old: string): string | null {
    const kind = NewIds.#kindNamed(name);
    return kind === null ? null : this.id(kind, old);
  }

  /** The kind a view's address or key names, such as `project` in `project/x`; null for none. */
  static #kindNamed(name: string): RenewedKind | null {
    return RENEWED.find((kind) => kind === name) ?? null;
  }

  /** True for what is in no team. */
  static isPersonal(entity: {
    readonly teamId?: string | null | undefined;
  }): boolean {
    return (entity.teamId ?? null) === null;
  }
}
