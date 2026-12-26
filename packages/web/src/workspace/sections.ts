/** @file Putting a project's sections in another order. */

import {
  EntityActions,
  Lookup,
  Placing,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { Ordering } from "./ordering.ts";

/** Moves sections. */
export class SectionActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands putting a section right before or after another of its project. */
  place(id: string, otherId: string, after: boolean): Command[] {
    const { section } = this.#context.state;
    const projectId = section.get(id)?.projectId;
    if (id === otherId || section.get(otherId)?.projectId !== projectId) {
      return [];
    }
    const all = Ordering.inOrder(
      Lookup.live(section).filter((each) => each.projectId === projectId),
    );
    const others = all.filter((each) => each.id !== id);
    const at =
      others.findIndex((each) => each.id === otherId) + (after ? 1 : 0);
    if (all[at]?.id === id) {
      return [];
    }
    const { order, moved } = Placing.keyBefore(others, others[at]?.id ?? null);
    return [...moved, { item: { id }, order }].map((each) =>
      new EntityActions(this.#context).update({
        kind: "section",
        id: each.item.id,
        changes: { order: each.order },
      }),
    );
  }

  /** Commands moving a section one place among those of its project; none at the end. */
  move(id: string, step: -1 | 1): Command[] {
    const { section } = this.#context.state;
    const projectId = section.get(id)?.projectId;
    const all = Ordering.inOrder(
      Lookup.live(section).filter((each) => each.projectId === projectId),
    );
    const other = all[all.findIndex((each) => each.id === id) + step];
    return other === undefined ? [] : this.place(id, other.id, step === 1);
  }
}
