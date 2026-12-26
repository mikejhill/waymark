/** @file Labels by name, made when there is none. */

import { type Label } from "@waymark/core";

import { type Command } from "../commands.ts";
import type { ActionContext } from "./action-context.ts";
import { Lookup } from "./entities.ts";
import { EntityActions } from "./entity-actions.ts";

/** Makes labels by name. */
export class LabelNames {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands creating the labels a task uses that do not exist yet, and the labels' canonical names. */
  ensure(names: readonly string[]): { commands: Command[]; names: string[] } {
    const existing = Lookup.live(this.#context.state.label);
    const commands: Command[] = [];
    const canonical: string[] = [];
    const created: Label[] = [];
    for (const name of names) {
      const lower = name.toLowerCase();
      const found = [...existing, ...created].find(
        (label) => label.name.toLowerCase() === lower,
      );
      if (found !== undefined) {
        if (!canonical.includes(found.name)) {
          canonical.push(found.name);
        }
        continue;
      }
      const label: Label = {
        ...new EntityActions(this.#context).base(),
        name,
        color: "slate",
        order: Lookup.keyAfterLast([...existing, ...created]),
        favorite: false,
      };
      created.push(label);
      canonical.push(name);
      commands.push({
        id: this.#context.newId(),
        type: "put",
        target: { kind: "label", value: label },
      });
    }
    return { commands, names: canonical };
  }

  /** Commands creating a label. */
  add(name: string): Command[] {
    return this.ensure([name]).commands;
  }
}
