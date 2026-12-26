/**
 * @file What a list's text changes in the list (P8). A line with a number is what had that number;
 * a line without one is new; what no line has the number of goes to the Trash. The order, the
 * sections, and what is inside what are as written.
 */

import type { ActionContext, Command } from "@waymark/sync";

import { ListDeletions } from "./list-deletions.ts";
import type { ListEntry } from "./list-entries.ts";
import { ListMarkup, type LineProblem } from "./list-lines.ts";
import { ListPlan, type ListEdit, type ListTarget } from "./list-plan.ts";
import { ListPlanner } from "./list-planner.ts";
import { SectionChanges } from "./section-changes.ts";
import { TaskChanges } from "./task-changes.ts";

/** What saving a text does. */
export interface ListChange {
  readonly commands: readonly Command[];
  readonly edits: readonly ListEdit[];
  /** While there are any, the text is not for saving. */
  readonly problems: readonly LineProblem[];
}

/** Makes a list be what its text says. */
export class ListChanges {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** What saving a list's text does. The entries are what was in it when it was opened: none for lines to add. */
  apply(
    target: ListTarget,
    entries: readonly ListEntry[],
    text: string,
  ): ListChange {
    const plan = new ListPlan(this.#context, target, entries);
    const { lines, problems } = ListMarkup.read(text);
    const written = new Set(lines.map(({ number }) => number));
    for (const { id, number } of entries) {
      if (!written.has(number)) {
        plan.gone.add(id);
      }
    }
    const planner = new ListPlanner(plan);
    for (const line of lines) {
      if (line.kind === "section") {
        planner.readSection(line);
      } else {
        planner.readTask(line);
      }
    }
    plan.problems.push(...problems);
    new SectionChanges(plan).write();
    new TaskChanges(plan).write();
    new ListDeletions(plan).write();
    const broken = plan.problems.sort((a, b) => a.at - b.at);
    return {
      commands: broken.length === 0 ? plan.commands : [],
      edits: plan.edits,
      problems: broken,
    };
  }
}
