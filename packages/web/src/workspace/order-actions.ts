/** @file Changes to the order of projects, labels, and filters. */

import type { Project } from "@waymark/core";
import {
  EntityActions,
  Lookup,
  Placing,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { Ordering, type Arranged, type ArrangedKind } from "./ordering.ts";

/** Changes the order of projects, labels, and filters. */
export class OrderActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /**
   * Commands putting a project, label, or filter right before or after another. A project goes
   * under the same parent as the other one. Nothing moves in or out of a team this way.
   */
  placeBeside(
    kind: ArrangedKind,
    id: string,
    otherId: string,
    after: boolean,
  ): Command[] {
    const { state } = this.#context;
    const item: Arranged | undefined = state[kind].get(id);
    const other: Arranged | undefined = state[kind].get(otherId);
    if (
      item === undefined ||
      other === undefined ||
      !new Ordering(state).mayStandBeside(item, other)
    ) {
      return [];
    }
    const slot = OrderActions.#slotFor(
      new Ordering(state).besides(kind, other),
      id,
      otherId,
      after,
    );
    return slot === null
      ? []
      : [
          ...slot.moved.map((each) =>
            this.#rearrange(kind, each.item.id, each.order),
          ),
          this.#rearrange(kind, id, slot.order, other),
        ];
  }

  /** Commands putting a project inside another, after those in it, or with null on its own at the end. */
  placeInside(project: Project, parentId: string | null): Command[] {
    if (project.parentId === parentId) {
      return [];
    }
    const siblings = Lookup.live(this.#context.state.project).filter(
      (other) =>
        other.parentId === parentId &&
        Ordering.isPersonal(other) &&
        !other.isInbox,
    );
    return [
      new EntityActions(this.#context).update({
        kind: "project",
        id: project.id,
        changes: { parentId, order: Lookup.keyAfterLast(siblings) },
      }),
    ];
  }

  /** Commands moving a project, label, or filter one place up or down among those beside it. */
  placeByOne(kind: ArrangedKind, id: string, step: -1 | 1): Command[] {
    const item: Arranged | undefined = this.#context.state[kind].get(id);
    if (item === undefined) {
      return [];
    }
    const siblings = new Ordering(this.#context.state).besides(kind, item);
    const other =
      siblings[siblings.findIndex((sibling) => sibling.id === id) + step];
    return other === undefined
      ? []
      : this.placeBeside(kind, id, other.id, step === 1);
  }

  /** A command changing the place of something people arrange. */
  #rearrange(
    kind: ArrangedKind,
    id: string,
    order: string,
    beside?: Arranged,
  ): Command {
    if (kind !== "project") {
      return new EntityActions(this.#context).update({
        kind,
        id,
        changes: { order },
      });
    }
    const place =
      beside !== undefined && "parentId" in beside
        ? {
            parentId: new Ordering(this.#context.state).listedUnder(beside),
            ...(Ordering.isPersonal(beside)
              ? {}
              : { folderId: beside.folderId ?? null }),
          }
        : {};
    return new EntityActions(this.#context).update({
      kind,
      id,
      changes: { ...place, order },
    });
  }

  /** Where an item goes among others: its order key and what makes room, or null where it is already. */
  static #slotFor(
    siblings: readonly Arranged[],
    id: string,
    otherId: string,
    after: boolean,
  ): ReturnType<typeof Placing.keyBefore<Arranged>> | null {
    const others = siblings.filter((sibling) => sibling.id !== id);
    const at =
      others.findIndex((sibling) => sibling.id === otherId) + (after ? 1 : 0);
    return siblings.findIndex((sibling) => sibling.id === id) === at
      ? null
      : Placing.keyBefore(others, others[at]?.id ?? null);
  }
}
