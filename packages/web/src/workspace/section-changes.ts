/** @file What the text of a list changes about sections. */

import type { Section } from "@waymark/core";
import { EntityActions } from "@waymark/sync";

import { LineOrder } from "./line-order.ts";
import type { ListPlan, SectionEntry } from "./list-plan.ts";

/** Adds, renames, and orders sections. */
export class SectionChanges {
  readonly #plan: ListPlan;

  constructor(plan: ListPlan) {
    this.#plan = plan;
  }

  /** Add, rename, and order the sections. */
  write(): void {
    const { state, now } = this.#plan.context;
    const { projectId } = this.#plan.target;
    const planned = this.#plan.sections.filter(
      ({ entry, id }) => entry !== undefined || !state.section.has(id),
    );
    const listed = new Set(planned.map(({ id }) => id));
    const keys = LineOrder.keysFor(
      planned.map(({ entry, id }) => ({
        number: entry?.number ?? null,
        order: state.section.get(id)?.order ?? null,
      })),
      LineOrder.lastOf(
        [...state.section.values()]
          .filter(
            (each) => each.projectId === projectId && !listed.has(each.id),
          )
          .map(({ order }) => order),
      ),
    );
    planned.forEach(({ line: { name }, entry, id }, index) => {
      const order = keys[index] ?? null;
      if (entry !== undefined) {
        this.#changeSection(entry, name, order);
        return;
      }
      const at = now.toISOString();
      const value: Section = {
        id,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        projectId,
        name,
        order: order ?? "",
        archivedAt: null,
        collapsed: false,
      };
      this.#plan.commands.push({
        id: this.#plan.context.newId(),
        type: "put",
        target: { kind: "section", value },
      });
      this.#plan.edits.push({ kind: "added", name, detail: "section" });
    });
  }

  /** Rename or move a section that is there. */
  #changeSection(
    { id, name: shown }: SectionEntry,
    name: string,
    order: string | null,
  ): void {
    const isRenamed = name !== shown;
    if (!isRenamed && order === null) {
      return;
    }
    this.#plan.commands.push(
      new EntityActions(this.#plan.context).update({
        kind: "section",
        id,
        changes: {
          ...(isRenamed ? { name } : {}),
          ...(order === null ? {} : { order }),
        },
      }),
    );
    if (isRenamed) {
      this.#plan.edits.push({
        kind: "changed",
        name: shown,
        detail: `section, now ${name}`,
      });
    }
    if (order !== null) {
      this.#plan.edits.push({ kind: "moved", name, detail: "section" });
    }
  }
}
